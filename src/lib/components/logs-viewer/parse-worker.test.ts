import { describe, expect, it } from 'vitest';
import { AnsiParser } from './parse-worker';

const ESC = '\x1b';

/**
 * Drive a parser in download mode (the path that actually parses ANSI control
 * sequences) chunk-by-chunk and return the last emitted screen (an array of
 * rows). Each `enqueueData` kicks off an async, setTimeout(0)-paced queue, so
 * we await a few macrotasks between/after feeds to let it drain.
 */
async function feedDownloadChunks(chunks: string[]): Promise<string[]> {
  const parser = new AnsiParser();
  parser.setIsDownloading(true);

  let last: string[] = [];
  parser.onMessage = (msg) => {
    if (Array.isArray(msg?.result)) {
      last = msg.result;
    }
  };

  for (const chunk of chunks) {
    parser.enqueueData(chunk);
    await drain();
  }
  await drain();
  return last;
}

async function drain() {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

describe('AnsiParser reset', () => {
  it.each([
    { chunks: ['tail'], rows: ['tail'] },
    { chunks: ['first\n', 'ta', 'il'], rows: ['first', 'tail'] },
    { chunks: ['first\r', '\nlast\r\n'], rows: ['first', 'last'] },
    { chunks: ['\n', '  '], rows: ['', '  '] },
    { chunks: [''], rows: [] }
  ])(
    'flushes the pending line exactly once before EOF for $chunks',
    async ({ chunks, rows }) => {
      const parser = new AnsiParser();
      const messages: any[] = [];
      parser.onMessage = (message) => messages.push(message);
      for (const chunk of chunks) parser.enqueueData(chunk, false, 1);
      parser.enqueueEnd({ streamEnd: true, generation: 1 });
      await drain();
      expect(messages.pop()).toEqual({ streamEnd: true, generation: 1 });
      expect(messages.flatMap(({ result }) => result)).toEqual(rows);
      if (rows.length) {
        expect(messages.at(-1)).toMatchObject({
          generation: 1,
          append: true,
          lines: rows.length
        });
      }
    }
  );

  it('does not turn incomplete download control sequences into log lines', async () => {
    const parser = new AnsiParser();
    parser.setIsDownloading(true);
    const messages: any[] = [];
    parser.onMessage = (message) => messages.push(message);
    parser.enqueueData(`file 50%${ESC}[1;`, true, 1);
    parser.enqueueEnd({ streamEnd: true, generation: 1 });
    await drain();
    expect(messages).toEqual([
      expect.objectContaining({ result: ['file 50%'], append: false }),
      { streamEnd: true, generation: 1 }
    ]);
  });

  it('emits snapshot end after queued rows and before the next generation', async () => {
    const parser = new AnsiParser();
    const messages: any[] = [];
    parser.onMessage = (message) => messages.push(message);
    parser.enqueueData('', true, 1);
    parser.enqueueData('snapshot\n', false, 1);
    parser.enqueueEnd({ streamEnd: true, generation: 1 });
    parser.enqueueData('next\n', true, 2);
    await drain();
    expect(messages).toEqual([
      expect.objectContaining({ result: ['snapshot'], generation: 1 }),
      { streamEnd: true, generation: 1 },
      expect.objectContaining({ result: ['next'], generation: 2 })
    ]);
  });

  it('starts over where the reset was queued, not when it arrived', async () => {
    // Output still waiting to be parsed stays on its own side of a reset:
    // neither its lines nor its unfinished last line carry into what follows.
    const parser = new AnsiParser();
    const messages: any[] = [];
    parser.onMessage = (msg) => messages.push(msg);

    parser.enqueueData('old-1\n', false, 1);
    parser.enqueueData('old-2\nold-par', false, 1);
    parser.enqueueData('new-1\nnew-2\n', true, 2);
    await drain();

    const last = messages[messages.length - 1];
    expect(messages.map((message) => message.generation)).toEqual([1, 1, 2]);
    expect(last.reset).toBe(true);
    expect(last.result).toEqual(['new-1', 'new-2']);
  });
});

describe('AnsiParser download-mode chunk boundaries', () => {
  it('parses a control sequence split across two chunks the same as unsplit', async () => {
    // `\x1b[1;1H` homes the cursor; then "XY" overwrites the first two cells.
    const whole = `ABCDE${ESC}[1;1HXY`;
    const expected = await feedDownloadChunks([whole]);

    // Split right in the middle of the control sequence: "...\x1b[1;1" | "HXY".
    const split = await feedDownloadChunks([`ABCDE${ESC}[1;1`, `HXY`]);

    expect(expected[0]).toBe('XYCDE');
    expect(split).toEqual(expected);
  });

  it('does not leak raw ESC bytes into the screen when split mid-sequence', async () => {
    const screen = await feedDownloadChunks([`ABCDE${ESC}[1;1`, `HXY`]);
    const joined = screen.join('\n');
    expect(joined).not.toContain(ESC);
    expect(joined).not.toContain('[1;1');
  });

  it('handles a clear-screen (\\x1b[2J) split across chunks', async () => {
    // Without carry-over, "OLD\x1b[2" + "JNEW" would render literally because
    // neither chunk contains a complete `\x1b[2J`.
    const screen = await feedDownloadChunks([`OLD${ESC}[2`, `JNEW`]);
    expect(screen.join('\n')).toBe('NEW');
  });

  it('handles a sequence split at every possible byte boundary', async () => {
    const whole = `ABCDE${ESC}[1;1HXY`;
    const expected = await feedDownloadChunks([whole]);

    for (let i = 1; i < whole.length; i++) {
      const split = await feedDownloadChunks([
        whole.slice(0, i),
        whole.slice(i)
      ]);
      expect(split, `split at index ${i}`).toEqual(expected);
    }
  });
});
