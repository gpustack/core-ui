import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  fetchChunkedDataPostFormData,
  readStreamData
} from '../fetch-chunk-data';

const encoder = new TextEncoder();
const delta = (content: string) => ({ choices: [{ delta: { content } }] });
const usage = { choices: [], usage: { completion_tokens: 5 } };

async function replay(chunks: Uint8Array[]) {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    }
  });
  const received: unknown[] = [];
  await readStreamData(
    stream.getReader(),
    new TextDecoder('utf-8', { fatal: true }),
    (event) => received.push(event)
  );
  return received;
}

describe('readStreamData', () => {
  it('preserves the next delta and usage event after a heartbeat in its own read', async () => {
    const expected = [delta('第一段 '), delta('第二段'), usage];
    const heartbeat = ': keep-alive\n\n';
    const body =
      expected.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('') +
      'data: [DONE]\n\n';
    expect(await replay([encoder.encode(heartbeat + body)])).toEqual(expected);
    expect(
      await replay([encoder.encode(heartbeat), encoder.encode(body)])
    ).toEqual(expected);
  });

  for (const eol of ['\n', '\r\n', '\r']) {
    it(`survives every byte split with ${JSON.stringify(eol)} line endings`, async () => {
      const expected = [delta('中 文 🙂'), usage];
      const bytes = encoder.encode(
        [
          ': first heartbeat',
          '',
          'id: 1',
          'event: message',
          'data: {"choices":',
          ': another heartbeat',
          'data: [{"delta":{"content":"中 文 🙂"}}]}',
          '',
          `data:${JSON.stringify(usage)}`,
          '',
          'data: [DONE]',
          '',
          ''
        ].join(eol)
      );
      for (let i = 1; i < bytes.length; i++) {
        expect(
          await replay([bytes.subarray(0, i), bytes.subarray(i)]),
          `split at byte ${i}`
        ).toEqual(expected);
      }
      expect(
        await replay(Array.from(bytes, (byte) => Uint8Array.of(byte)))
      ).toEqual(expected);
    });
  }

  it('isolates malformed events and delivers stream errors once, in order', async () => {
    const error = { message: 'upstream failed' };
    const text = JSON.stringify(error);
    expect(
      await replay([
        encoder.encode('data: {broken}\n\nerr'),
        encoder.encode(`or:${text}\n\nevent: error\ndata: ${text}\n\n`),
        encoder.encode(`data: ${JSON.stringify(usage)}\n\n`)
      ])
    ).toEqual([{ error }, { error }, usage]);
  });

  it('handles plain JSON error bodies spanning reads with blank lines', async () => {
    expect(
      await replay([
        encoder.encode('{\n\n  "message": "upstream '),
        encoder.encode('unavailable"\n}')
      ])
    ).toEqual([{ error: { message: 'upstream unavailable' } }]);
  });

  it('retains spaces in JSON string errors across reads', async () => {
    expect(
      await replay([
        encoder.encode('"upstream '),
        encoder.encode('unavailable"')
      ])
    ).toEqual([{ error: 'upstream unavailable' }]);
  });

  it('delivers a complete SSE event before EOF only after the blank line', async () => {
    const event = delta('first token');
    const received: unknown[] = [];
    let reads = 0;
    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (reads++ === 0) {
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(event)}\r\n`)
            );
          } else if (reads === 2) {
            expect(received).toEqual([]);
            controller.enqueue(encoder.encode('\r\n'));
          } else {
            expect(received).toEqual([event]);
            controller.close();
          }
        }
      },
      { highWaterMark: 0 }
    );
    await readStreamData(stream.getReader(), new TextDecoder(), (data) =>
      received.push(data)
    );
    expect(received).toEqual([event]);
  });

  it('preserves a complete last JSON event at EOF and discards an incomplete one', async () => {
    expect(
      await replay([encoder.encode(`data: ${JSON.stringify(usage)}`)])
    ).toEqual([usage]);
    expect(await replay([encoder.encode('data: {"choices":')])).toEqual([]);
  });

  it('preserves plain-text error events instead of silently dropping them', async () => {
    expect(
      await replay([
        encoder.encode('data: {broken}\n\n'),
        encoder.encode('event: error\ndata: upstream timeout\n\n'),
        encoder.encode('error: Internal Server Error\n\n'),
        encoder.encode(`data: ${JSON.stringify(usage)}\n\n`)
      ])
    ).toEqual([
      { error: 'upstream timeout' },
      { error: 'Internal Server Error' },
      usage
    ]);
  });

  it('cancels pending throttled flushes on abort without invoking the callback', async () => {
    const first = delta('first');
    const second = delta('second');
    const received: unknown[] = [];
    let reads = 0;
    const abortError = Object.assign(new Error('Stream aborted'), {
      name: 'AbortError'
    });

    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (reads === 0) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(first)}\n\n`)
            );
          } else if (reads === 1) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(second)}\n\n`)
            );
          } else {
            controller.error(abortError);
          }
        }
      },
      { highWaterMark: 0 }
    );

    await expect(
      readStreamData(
        stream.getReader(),
        new TextDecoder('utf-8', { fatal: true }),
        (event) => received.push(event),
        50
      )
    ).rejects.toThrow(abortError);

    expect(received).toEqual([first]);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(received).toEqual([first]);
  });

  it('handles leading UTF-8 BOM, empty streams, and heartbeat-only streams', async () => {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf]);
    const event = delta('hello');
    const sseWithBom = new Uint8Array([
      ...bom,
      ...encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
    ]);

    expect(await replay([sseWithBom])).toEqual([event]);
    expect(await replay([])).toEqual([]);
    expect(await replay([encoder.encode(': keep-alive\n\n')])).toEqual([]);
  });

  it('supports typed generic callbacks', async () => {
    type ChunkEvent = { choices: Array<{ delta: { content: string } }> };
    const event = delta('typed');
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify(event)}\n\n`)
        );
        controller.close();
      }
    });
    const contents: string[] = [];
    await readStreamData<ChunkEvent>(
      stream.getReader(),
      new TextDecoder('utf-8', { fatal: true }),
      (chunk) => {
        const content = chunk.choices[0]?.delta.content;
        if (content) contents.push(content);
      }
    );
    expect(contents).toEqual(['typed']);
  });

  it('flushes parsed pending events once on non-abort transport errors and rethrows original error', async () => {
    const first = delta('A');
    const second = delta('B');
    const received: unknown[] = [];
    let reads = 0;
    const networkError = new TypeError('network error');

    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (reads === 0) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(first)}\n\n`)
            );
          } else if (reads === 1) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(second)}\n\n`)
            );
          } else {
            controller.error(networkError);
          }
        }
      },
      { highWaterMark: 0 }
    );

    await expect(
      readStreamData(
        stream.getReader(),
        new TextDecoder('utf-8', { fatal: true }),
        (event) => received.push(event),
        200
      )
    ).rejects.toBe(networkError);

    expect(received).toEqual([first, second]);
    await new Promise((resolve) => setTimeout(resolve, 230));
    expect(received).toEqual([first, second]);
  });

  it('skips flushing pending events when aborted with a custom string reason via AbortSignal', async () => {
    const first = delta('first');
    const second = delta('second');
    const received: unknown[] = [];
    const abortController = new AbortController();
    let reads = 0;

    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (reads === 0) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(first)}\n\n`)
            );
          } else if (reads === 1) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(second)}\n\n`)
            );
          } else {
            abortController.abort('stop');
            controller.error(abortController.signal.reason);
          }
        }
      },
      { highWaterMark: 0 }
    );

    await expect(
      readStreamData(
        stream.getReader(),
        new TextDecoder('utf-8', { fatal: true }),
        (event) => received.push(event),
        50,
        abortController.signal
      )
    ).rejects.toBe('stop');

    expect(received).toEqual([first]);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(received).toEqual([first]);
  });

  it('propagates callback failures directly and prevents recovery callback errors from masking stream errors', async () => {
    const first = delta('A');
    const second = delta('B');
    const callbackError = new Error('consumer failed');
    let calls = 0;

    const stream1 = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode(
            `data: ${JSON.stringify(first)}\n\ndata: ${JSON.stringify(second)}\n\n`
          )
        );
        controller.close();
      }
    });

    await expect(
      readStreamData(
        stream1.getReader(),
        new TextDecoder('utf-8', { fatal: true }),
        () => {
          calls++;
          throw callbackError;
        },
        50
      )
    ).rejects.toBe(callbackError);
    expect(calls).toBe(1);

    const networkError = new TypeError('connection reset');
    let reads = 0;
    let recoveryCalls = 0;
    const stream2 = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (reads === 0) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(first)}\n\n`)
            );
          } else if (reads === 1) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(second)}\n\n`)
            );
          } else {
            controller.error(networkError);
          }
        }
      },
      { highWaterMark: 0 }
    );

    await expect(
      readStreamData(
        stream2.getReader(),
        new TextDecoder('utf-8', { fatal: true }),
        () => {
          recoveryCalls++;
          if (recoveryCalls === 2) {
            throw new Error('secondary callback failure');
          }
        },
        200
      )
    ).rejects.toBe(networkError);
    expect(recoveryCalls).toBe(2);
  });

  it('discards incomplete buffered frames on non-abort transport failures', async () => {
    const received: unknown[] = [];
    const networkError = new TypeError('truncated stream');
    let reads = 0;

    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (reads === 0) {
            reads++;
            controller.enqueue(
              encoder.encode('data: {"choices":[{"delta":{"content":"partial"')
            );
          } else {
            controller.error(networkError);
          }
        }
      },
      { highWaterMark: 0 }
    );

    await expect(
      readStreamData(
        stream.getReader(),
        new TextDecoder('utf-8', { fatal: true }),
        (event) => received.push(event),
        50
      )
    ).rejects.toBe(networkError);

    expect(received).toEqual([]);
  });

  it('rejects readStreamData and cancels the reader when a trailing throttled callback throws', async () => {
    const first = delta('A');
    const second = delta('B');
    const trailingError = new Error('trailing consumer failure');
    let reads = 0;
    let calls = 0;
    let cancelled = false;
    let cancelReason: unknown;

    const stream = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          if (reads === 0) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(first)}\n\n`)
            );
          } else if (reads === 1) {
            reads++;
            controller.enqueue(
              encoder.encode(`data: ${JSON.stringify(second)}\n\n`)
            );
          } else {
            return new Promise<void>(() => {});
          }
        },
        cancel(reason) {
          cancelled = true;
          cancelReason = reason;
        }
      },
      { highWaterMark: 0 }
    );

    await expect(
      readStreamData(
        stream.getReader(),
        new TextDecoder('utf-8', { fatal: true }),
        () => {
          calls++;
          if (calls === 2) throw trailingError;
        },
        30
      )
    ).rejects.toBe(trailingError);

    expect(calls).toBe(2);
    expect(cancelled).toBe(true);
    expect(cancelReason).toBe(trailingError);
  });
});

describe('fetchChunkedDataPostFormData', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('excludes Content-Type headers while forwarding other headers', async () => {
    const fetchMock = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(new ReadableStream(), {
          status: 200
        })
      )
    );
    vi.stubGlobal('fetch', fetchMock);

    await fetchChunkedDataPostFormData({
      url: '/v1/audio/transcriptions',
      data: { model: 'whisper-1' },
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
        'X-Custom-Header': 'custom-value'
      }
    });

    const firstInit = fetchMock.mock.calls[0]?.[1] as RequestInit | undefined;
    expect(firstInit?.body).toBeInstanceOf(FormData);
    const sentHeaders = new Headers(firstInit?.headers);
    expect(sentHeaders.has('content-type')).toBe(false);
    expect(sentHeaders.get('authorization')).toBe('Bearer test-token');
    expect(sentHeaders.get('x-custom-header')).toBe('custom-value');

    await fetchChunkedDataPostFormData({
      url: '/v1/audio/transcriptions',
      data: { model: 'whisper-1' },
      headers: new Headers({
        'content-type': 'multipart/form-data',
        Authorization: 'Bearer second-token'
      })
    });

    const secondInit = fetchMock.mock.calls[1]?.[1] as RequestInit | undefined;
    const secondHeaders = new Headers(secondInit?.headers);
    expect(secondHeaders.has('content-type')).toBe(false);
    expect(secondHeaders.get('authorization')).toBe('Bearer second-token');
  });
});
