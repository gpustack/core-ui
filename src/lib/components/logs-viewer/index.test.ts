// @vitest-environment jsdom

import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as chunkFetch from '../../../lib/hooks/use-chunk-fetch';
import LogsViewer from './index';

const ESC = '\x1b';

const runtime = vi.hoisted(() => ({
  workers: [] as any[],
  setChunkFetch: vi.fn(),
  totalLines: null as string | null,
  updateScrollerPosition: vi.fn(),
  scrollEventElement: {
    current: { scrollTop: 900, scrollHeight: 1000, clientHeight: 100 }
  }
}));

vi.mock('../../../lib/hooks/useCoreUIContext', () => ({
  default: () => ({
    config: { apiBaseUrl: '' },
    hooks: {
      useIntl: () => ({ locale: 'en-US', formatMessage: ({ id }: any) => id })
    }
  })
}));

vi.mock('../../../lib/hooks/use-overlay-scroller', () => {
  const instance = {};
  const scrollEventElement = runtime.scrollEventElement;
  const noop = () => {};
  return {
    default: () => ({
      initialize: noop,
      updateScrollerPosition: runtime.updateScrollerPosition,
      updateScrollerPositionToTop: noop,
      generateInstance: noop,
      scrollEventElement,
      instance,
      initialized: true
    })
  };
});

class WorkerMock {
  onmessage: ((event: { data: any }) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();

  constructor() {
    runtime.workers.push(this);
  }
}

// Exercise the real reader and parser together, bridging worker messages
// in-process so that rows and EOF can land within the same React batch.
const installParserWorker = async () => {
  vi.mocked(chunkFetch.default).mockRestore();
  vi.stubGlobal('self', { location: window.location });
  const { AnsiParser } = await import('./parse-worker');
  class ParserWorker extends WorkerMock {
    constructor() {
      super();
      const parser = new AnsiParser();
      parser.onMessage = (data) => this.onmessage?.({ data });
      this.postMessage.mockImplementation((data) => {
        if (data.streamEnd) parser.enqueueEnd(data);
        else parser.enqueueData(data.inputStr, data.reset, data.generation);
      });
    }
  }
  vi.stubGlobal('Worker', ParserWorker);
};

let root: Root;
let container: HTMLDivElement;

const renderViewer = async (
  totalLines: string | null = null,
  props: Partial<ComponentProps<typeof LogsViewer>> = {}
) => {
  runtime.totalLines = totalLines;
  await act(async () => {
    root.render(createElement(LogsViewer, { url: '/logs', ...props }));
    await vi.dynamicImportSettled();
  });
  expect(runtime.workers).toHaveLength(1);
};

const emit = async (data: {
  generation?: number;
  result: string[];
  lines: number;
  append: boolean;
  reset: boolean;
}) => {
  await act(async () => {
    const worker = runtime.workers[0]!;
    const { generation } = worker.postMessage.mock.lastCall[0];
    worker.onmessage!({ data: { generation, ...data } });
  });
};

const renderedLines = () =>
  Array.from(container.querySelectorAll('.text')).map((row) => row.textContent);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('Worker', WorkerMock);
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      headers: { get: () => runtime.totalLines },
      text: vi.fn().mockResolvedValue('')
    })
  );
  runtime.workers = [];
  runtime.totalLines = null;
  runtime.updateScrollerPosition.mockClear();
  runtime.scrollEventElement.current.scrollTop = 900;
  runtime.setChunkFetch.mockReset().mockReturnValue({
    current: { abort: vi.fn() }
  });
  vi.spyOn(chunkFetch, 'default').mockReturnValue({
    setChunkFetch: runtime.setChunkFetch
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('LogsViewer request lifecycle', () => {
  const rows = (text: string) => ({
    result: [text],
    lines: 1,
    append: true,
    reset: true
  });
  const callbacks = () => runtime.setChunkFetch.mock.lastCall![0];
  const visibleTotal = () => container.querySelector('.total')?.textContent;
  const wheelToTop = async () => {
    runtime.scrollEventElement.current.scrollTop = 0;
    await act(async () => {
      container
        .querySelector('.logs-wrap')!
        .dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    });
  };

  it.each(['par', '  \n', `${ESC}[31m\n`])(
    'replaces a legacy tail once after a non-visible first batch %j',
    async (first) => {
      await installParserWorker();
      const onPageLoaded = vi.fn();
      let full!: ReadableStreamDefaultController<Uint8Array>;
      vi.mocked(fetch)
        .mockResolvedValueOnce(new Response(''))
        .mockResolvedValueOnce(new Response('old\n'.repeat(999)))
        .mockResolvedValueOnce(
          new Response(
            new ReadableStream({
              start(controller) {
                full = controller;
              }
            })
          )
        );
      await renderViewer(null, { tail: 999, onPageLoaded });
      await act(async () => vi.advanceTimersByTimeAsync(150));
      await wheelToTop();
      expect(vi.mocked(fetch).mock.lastCall![0]).not.toContain('tail=');
      const send = async (text: string) =>
        act(async () => {
          full.enqueue(new TextEncoder().encode(text));
          await vi.advanceTimersByTimeAsync(150);
        });
      await send(first);
      expect(renderedLines()).toHaveLength(999);
      expect(onPageLoaded).not.toHaveBeenCalled();
      await send('tial\n');
      await send('next\n');
      expect(renderedLines()).toEqual([
        first === 'par' ? 'partial' : 'tial',
        'next'
      ]);
      expect(visibleTotal()).toBeUndefined();
      expect(onPageLoaded).toHaveBeenCalledTimes(1);
    }
  );

  it.each([{ url: '/another' }, { params: { worker_id: 2 } }])(
    'drops the previous unkeyed target before an error for %j',
    async (change) => {
      const onRequestError = vi.fn();
      await renderViewer('2010', { onRequestError });
      await emit(rows('old'));
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response(null, { status: 404 })
      );
      await renderViewer(null, { ...change, onRequestError });
      expect(onRequestError).toHaveBeenCalledTimes(1);
      expect(renderedLines()).toEqual([]);
      expect(visibleTotal()).toBeUndefined();
    }
  );

  it('discards a pending legacy replay when the target changes', async () => {
    const props = { onPageLoaded: vi.fn(), onStreamEnd: vi.fn() };
    await renderViewer(null, props);
    await emit({ ...rows('old'), lines: 999 });
    await wheelToTop();
    const old = callbacks();
    old.handler('half');
    const worker = runtime.workers[0]!;
    const { generation } = worker.postMessage.mock.lastCall[0];
    await emit({ ...rows(''), result: [] });
    await renderViewer(null, { ...props, url: '/new' });
    await emit(rows('new'));
    old.onStreamEnd();
    await emit({ ...rows('stale'), generation, reset: false });
    await emit({ ...rows('continued'), reset: false });
    expect(renderedLines()).toEqual(['new', 'continued']);
    expect(props.onPageLoaded).not.toHaveBeenCalled();
    expect(props.onStreamEnd).not.toHaveBeenCalled();
  });

  it('releases legacy scroll loading when EOF arrives with only invisible rows', async () => {
    const props = { onPageLoaded: vi.fn(), onStreamEnd: vi.fn() };
    await renderViewer(null, props);
    await emit({ ...rows('old'), lines: 999 });
    await act(async () => vi.advanceTimersByTime(1000));
    await wheelToTop();
    await act(async () => callbacks().handler('  \n'));
    await emit(rows('  '));
    callbacks().onStreamEnd();
    const worker = runtime.workers[0]!;
    await act(async () =>
      worker.onmessage({ data: worker.postMessage.mock.lastCall[0] })
    );
    expect(renderedLines()).toEqual(['old']);
    expect(container.querySelector('.loading')).toBeNull();
    expect(
      container.querySelector<HTMLElement>('.logs-wrap')!.style.pointerEvents
    ).not.toBe('none');
    expect(props.onPageLoaded).not.toHaveBeenCalled();
    expect(props.onStreamEnd).toHaveBeenCalledTimes(1);
  });

  it('does not reopen equal inline params without resetKey but still honors reloadKey', async () => {
    await renderViewer('2010', { params: { follow: true } });
    await emit(rows('visible'));
    await renderViewer('2010', { params: { follow: true } });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(renderedLines()).toEqual(['visible']);
    await renderViewer('2010', { params: { follow: true }, reloadKey: 1 });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(renderedLines()).toEqual([]);
  });

  it.each(['range', 'legacy'])(
    'commits a confirmed empty non-follow %s snapshot without scrolling retained rows',
    async (kind) => {
      await installParserWorker();
      const props = {
        resetKey: 'history',
        params: { follow: false },
        onStreamEnd: vi.fn(),
        onEmptySnapshot: vi.fn(() => renderedLines()),
        onPageLoaded: vi.fn()
      };
      const headers = { 'X-Log-Total-Lines': '2010' };
      const emptyHeaders =
        kind === 'range' ? { 'X-Log-Total-Lines': '0' } : undefined;
      vi.mocked(fetch)
        .mockResolvedValueOnce(new Response('probe', { headers }))
        .mockResolvedValueOnce(new Response('history\n', { headers }))
        .mockResolvedValueOnce(new Response('', { headers: emptyHeaders }))
        .mockResolvedValueOnce(new Response('', { headers: emptyHeaders }));
      await renderViewer(null, props);
      await act(async () => vi.advanceTimersByTimeAsync(150));
      expect(renderedLines()).toEqual(['history']);
      expect(visibleTotal()).toBe('/ 3');
      runtime.updateScrollerPosition.mockClear();
      await renderViewer(null, { ...props, reloadKey: 1 });
      expect(renderedLines()).toEqual([]);
      expect(visibleTotal()).toBeUndefined();
      expect(runtime.updateScrollerPosition).not.toHaveBeenCalled();
      expect(props.onEmptySnapshot).toHaveBeenCalledExactlyOnceWith();
      expect(props.onEmptySnapshot.mock.results[0]!.value).toEqual([]);
      expect(props.onPageLoaded).not.toHaveBeenCalled();
      expect(props.onStreamEnd).not.toHaveBeenCalled();
    }
  );

  it('does not consider an out-of-range page or a failed reload an empty snapshot', async () => {
    const props = {
      resetKey: 'history',
      params: { follow: false },
      onEmptySnapshot: vi.fn(),
      onRequestError: vi.fn()
    };
    await renderViewer('2010', props);
    await emit(rows('history'));
    runtime.updateScrollerPosition.mockClear();
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response('probe', { headers: { 'X-Log-Total-Lines': '2010' } })
      )
      .mockResolvedValueOnce(
        new Response('', { headers: { 'X-Log-Total-Lines': '1' } })
      )
      .mockResolvedValueOnce(new Response('', { status: 404 }));
    await renderViewer(null, { ...props, reloadKey: 1 });
    expect(renderedLines()).toEqual(['history']);
    expect(runtime.updateScrollerPosition).not.toHaveBeenCalled();
    await renderViewer(null, { ...props, reloadKey: 2 });
    expect(props.onRequestError).toHaveBeenCalledTimes(1);
    expect(props.onEmptySnapshot).not.toHaveBeenCalled();
    expect(renderedLines()).toEqual(['history']);
  });

  it('resumes a live tail exactly once after a failed page, with no retry on a broken replacement stream', async () => {
    const props = {
      onPageLoaded: vi.fn(),
      onFollowResume: vi.fn(),
      onRequestError: vi.fn()
    };
    await renderViewer('2010', props);
    await emit(rows('live'));
    const old = callbacks();
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ details: { code: 'example' } }, { status: 404 })
    );
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="common.button.prev"]')!
        .click()
    );
    expect(props.onRequestError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ status: 404, code: 'example' }),
      { phase: 'page' }
    );
    expect(runtime.setChunkFetch).toHaveBeenCalledTimes(2);
    expect(props.onFollowResume).toHaveBeenCalledTimes(1);
    expect(props.onPageLoaded).not.toHaveBeenCalled();
    expect(renderedLines()).toEqual(['live']);
    await emit({ ...rows(''), result: [] });
    expect(renderedLines()).toEqual(['live']);
    old.onStreamEnd();
    await emit({ ...rows('resumed'), reset: false });
    await emit({ ...rows('next'), reset: false });
    expect(renderedLines()).toEqual(['resumed', 'next']);
    expect(container.querySelector<HTMLInputElement>('.curr')?.value).toBe('3');
    await act(async () =>
      callbacks().onRequestError(new Error('disconnected'))
    );
    expect(props.onRequestError).toHaveBeenLastCalledWith(expect.any(Error), {
      phase: 'stream'
    });
    expect(runtime.setChunkFetch).toHaveBeenCalledTimes(2);
  });

  it.each(['abort', 'error', 'eof', 'target change'])(
    'does not restart follow for a failed page after %s',
    async (reason) => {
      const ref = { current: null as any };
      const props = { ref, onRequestError: vi.fn(), onFollowResume: vi.fn() };
      await renderViewer('2010', props);
      await emit(rows('live'));
      if (reason === 'error')
        await act(async () => callbacks().onRequestError(new Error('lost')));
      if (reason === 'eof') await act(async () => callbacks().onStreamEnd());
      let fail!: (error: Error) => void;
      vi.mocked(fetch).mockReturnValueOnce(
        new Promise<Response>((_, reject) => {
          fail = reject;
        })
      );
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>(
            '[aria-label="common.button.prev"]'
          )!
          .click()
      );
      if (reason === 'abort') act(() => ref.current.abort());
      if (reason === 'target change')
        await renderViewer('1', { ...props, url: '/another' });
      await act(async () => fail(new Error('broken page')));
      expect(props.onFollowResume).not.toHaveBeenCalled();
      expect(runtime.setChunkFetch).toHaveBeenCalledTimes(
        reason === 'target change' ? 2 : 1
      );
      if (reason === 'abort' || reason === 'target change')
        expect(props.onRequestError).not.toHaveBeenCalled();
    }
  );

  it('does not reopen a failed reader after an unhandled page error for a default caller', async () => {
    await installParserWorker();
    let reader!: ReadableStreamDefaultController<Uint8Array>;
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response('probe', { headers: { 'X-Log-Total-Lines': '2010' } })
      )
      .mockResolvedValueOnce(
        new Response(
          new ReadableStream({
            start(controller) {
              reader = controller;
            }
          })
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 404 }));
    await renderViewer();
    await act(async () => {
      reader.enqueue(new TextEncoder().encode('live\n'));
      await vi.advanceTimersByTimeAsync(150);
      reader.error(new TypeError('disconnected'));
      await vi.advanceTimersByTimeAsync(150);
    });
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="common.button.prev"]')!
        .click()
    );
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  it.each([
    { prefix: '', follow: true, ranged: true },
    { prefix: 'first\n', follow: true, ranged: true },
    { prefix: '', follow: true, ranged: false },
    { prefix: '', follow: false, ranged: false }
  ])(
    'commits a split UTF-8 and ANSI tail before EOF for $prefix follow=$follow ranged=$ranged',
    async ({ prefix, follow, ranged }) => {
      await installParserWorker();
      const onStreamEnd = vi.fn(() => renderedLines());
      const onStreamData = vi.fn();
      let stream!: ReadableStreamDefaultController<Uint8Array>;
      vi.mocked(fetch)
        .mockResolvedValueOnce(
          new Response('', {
            headers: ranged ? { 'X-Log-Total-Lines': '2' } : {}
          })
        )
        .mockResolvedValueOnce(
          new Response(
            new ReadableStream({
              start(controller) {
                stream = controller;
              }
            })
          )
        );
      await renderViewer(null, {
        params: { follow },
        onStreamEnd,
        onStreamData
      });
      const bytes = new TextEncoder().encode(
        `${prefix}${ESC}[31m尾行${ESC}[0m`
      );
      await act(async () => {
        stream.enqueue(bytes.slice(0, prefix.length + 6));
        await vi.advanceTimersByTimeAsync(150);
        stream.enqueue(bytes.slice(prefix.length + 6));
        await vi.advanceTimersByTimeAsync(150);
      });
      expect(renderedLines()).toEqual(prefix ? ['first'] : []);
      expect(onStreamData).toHaveBeenCalledTimes(prefix ? 1 : 0);
      await act(async () => {
        stream.close();
        await vi.advanceTimersByTimeAsync(150);
      });
      const expected = prefix ? ['first', '尾行'] : ['尾行'];
      expect(renderedLines()).toEqual(expected);
      expect(
        container.querySelector<HTMLElement>('.text:last-child span')!.style
          .color
      ).not.toBe('');
      expect(onStreamData).toHaveBeenCalledTimes(1);
      expect(onStreamEnd).toHaveBeenCalledTimes(follow ? 1 : 0);
      if (follow) {
        expect(onStreamEnd.mock.results[0]!.value).toEqual(expected);
        expect(onStreamData.mock.invocationCallOrder[0]).toBeLessThan(
          onStreamEnd.mock.invocationCallOrder[0]!
        );
      }
    }
  );

  it('keeps the last historical range line without notifying follow EOF', async () => {
    await installParserWorker();
    const props = {
      params: { follow: false },
      onStreamData: vi.fn(),
      onStreamEnd: vi.fn(),
      onPageLoaded: vi.fn()
    };
    const headers = { 'X-Log-Total-Lines': '2' };
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('probe', { headers }))
      .mockResolvedValueOnce(new Response('first\nlast', { headers }));
    await renderViewer(null, props);
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(renderedLines()).toEqual(['first', 'last']);
    expect(props.onStreamData).toHaveBeenCalledTimes(1);
    expect(props.onStreamEnd).not.toHaveBeenCalled();
    expect(props.onPageLoaded).not.toHaveBeenCalled();
  });

  it('drops a queued tail and EOF after a new generation replaces the stream', async () => {
    await installParserWorker();
    const props = {
      resetKey: 'same',
      onStreamData: vi.fn(),
      onStreamEnd: vi.fn()
    };
    const headers = { 'X-Log-Total-Lines': '1' };
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('probe', { headers }))
      .mockResolvedValueOnce(new Response('stale'))
      .mockResolvedValueOnce(new Response('probe', { headers }))
      .mockResolvedValueOnce(new Response('new'));
    await renderViewer(null, props);
    await renderViewer(null, { ...props, reloadKey: 1 });
    await act(async () => vi.advanceTimersByTimeAsync(100));
    expect(renderedLines()).toEqual(['new']);
    expect(props.onStreamData).toHaveBeenCalledTimes(1);
    expect(props.onStreamEnd).toHaveBeenCalledTimes(1);
  });

  it.each(['abort', 'error'])(
    'does not flush a pending tail on %s',
    async (reason) => {
      await installParserWorker();
      const ref = { current: null as any };
      const props = {
        ref,
        onStreamEnd: vi.fn(),
        onRequestError: vi.fn(),
        onStreamData: vi.fn()
      };
      let stream!: ReadableStreamDefaultController<Uint8Array>;
      vi.mocked(fetch)
        .mockResolvedValueOnce(
          new Response('', { headers: { 'X-Log-Total-Lines': '2' } })
        )
        .mockResolvedValueOnce(
          new Response(
            new ReadableStream({
              start(controller) {
                stream = controller;
              }
            })
          )
        );
      await renderViewer(null, props);
      await act(async () => {
        stream.enqueue(new TextEncoder().encode('kept\npartial'));
        await vi.advanceTimersByTimeAsync(150);
      });
      expect(renderedLines()).toEqual(['kept']);
      await act(async () => {
        if (reason === 'abort') {
          ref.current.abort();
          stream.close();
        } else {
          stream.error(new TypeError('disconnected'));
        }
        await vi.advanceTimersByTimeAsync(150);
      });
      expect(renderedLines()).toEqual(['kept']);
      expect(props.onStreamData).toHaveBeenCalledTimes(1);
      expect(props.onStreamEnd).not.toHaveBeenCalled();
      expect(props.onRequestError).toHaveBeenCalledTimes(
        reason === 'error' ? 1 : 0
      );
    }
  );

  it('does not report data for a successful empty stream or its range probe', async () => {
    vi.mocked(chunkFetch.default).mockRestore();
    const props = {
      onStreamData: vi.fn(),
      onStreamEnd: vi.fn(),
      onRequestError: vi.fn()
    };
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response('probe', { headers: { 'X-Log-Total-Lines': '1' } })
      )
      .mockResolvedValueOnce(new Response(''));
    await renderViewer(null, props);
    expect(props.onStreamData).not.toHaveBeenCalled();
    expect(props.onStreamEnd).toHaveBeenCalledTimes(1);
    expect(props.onRequestError).not.toHaveBeenCalled();
    expect(renderedLines()).toEqual([]);
  });

  it('does not count an inline request error as data for a data-only subscriber', async () => {
    vi.mocked(chunkFetch.default).mockRestore();
    const onStreamData = vi.fn();
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(''))
      .mockResolvedValueOnce(
        Response.json({ message: 'Unavailable' }, { status: 404 })
      );
    await renderViewer(null, { onStreamData });
    expect(runtime.workers[0]!.postMessage.mock.lastCall[0].inputStr).toBe(
      'Unavailable\n'
    );
    await emit(rows('Unavailable'));
    expect(renderedLines()).toEqual(['Unavailable']);
    expect(onStreamData).not.toHaveBeenCalled();
  });

  it('ignores queued data and a reader rejection after an explicit abort', async () => {
    vi.mocked(chunkFetch.default).mockRestore();
    const ref = { current: null as any };
    const props = {
      ref,
      onStreamData: vi.fn(),
      onStreamEnd: vi.fn(),
      onRequestError: vi.fn()
    };
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(''))
      .mockResolvedValueOnce(
        new Response(
          new ReadableStream({
            start(controller) {
              stream = controller;
            }
          })
        )
      );
    await renderViewer(null, props);
    await act(async () => stream.enqueue(new TextEncoder().encode('late\n')));
    const signal = vi.mocked(fetch).mock.lastCall![1]!.signal!;
    await act(async () => {
      ref.current.abort();
      stream.error(new TypeError('late failure'));
    });
    expect(signal.aborted).toBe(true);
    await emit(rows('late'));
    expect(renderedLines()).toEqual([]);
    expect(props.onStreamData).not.toHaveBeenCalled();
    expect(props.onRequestError).not.toHaveBeenCalled();
    expect(props.onStreamEnd).not.toHaveBeenCalled();
  });

  it.each([
    new TypeError('disconnected'),
    new DOMException('disconnected', 'AbortError')
  ])(
    'keeps displayed rows and reports a network error when an active reader rejects with %s',
    async (error) => {
      vi.mocked(chunkFetch.default).mockRestore();
      const props = {
        onStreamData: vi.fn(),
        onStreamEnd: vi.fn(),
        onRequestError: vi.fn()
      };
      let stream!: ReadableStreamDefaultController<Uint8Array>;
      vi.mocked(fetch)
        .mockResolvedValueOnce(
          new Response('probe', { headers: { 'X-Log-Total-Lines': '1' } })
        )
        .mockResolvedValueOnce(
          new Response(
            new ReadableStream({
              start(controller) {
                stream = controller;
              }
            })
          )
        );
      await renderViewer(null, props);
      await act(async () =>
        stream.enqueue(new TextEncoder().encode('accepted\n'))
      );
      const worker = runtime.workers[0]!;
      expect(worker.postMessage.mock.lastCall[0].inputStr).toBe('accepted\n');
      expect(props.onStreamData).not.toHaveBeenCalled();
      await emit(rows('accepted'));
      expect(renderedLines()).toEqual(['accepted']);
      const count = worker.postMessage.mock.calls.length;
      await act(async () => stream.error(error));
      expect(props.onRequestError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ isNetworkError: true, status: undefined }),
        { phase: 'stream' }
      );
      expect(props.onStreamEnd).not.toHaveBeenCalled();
      expect(worker.postMessage).toHaveBeenCalledTimes(count);
      await emit(rows('late'));
      expect(renderedLines()).toEqual(['accepted']);
      expect(props.onStreamData).toHaveBeenCalledTimes(1);
      await act(async () => vi.advanceTimersByTime(10000));
      expect(fetch).toHaveBeenCalledTimes(2);
    }
  );

  it.each([null, '2000'])(
    'reports only the first visible batch per request for total %s',
    async (total) => {
      const props = { resetKey: 'current', onStreamData: vi.fn() };
      await renderViewer(total, props);
      await emit(rows('old'));
      const { generation } = runtime.workers[0]!.postMessage.mock.lastCall[0];
      await renderViewer(total, { ...props, reloadKey: 1 });
      await emit({ ...rows('old late'), generation });
      await emit({ ...rows(''), result: [] });
      await emit(rows(''));
      await emit(rows(`${ESC}[32m`));
      expect(renderedLines()).toEqual(['old']);
      expect(props.onStreamData).toHaveBeenCalledTimes(1);
      await emit({ ...rows('first'), reset: false });
      await emit({ ...rows('second'), reset: false });
      await act(async () => vi.advanceTimersByTime(10000));
      expect(renderedLines()).toEqual(['first', 'second']);
      expect(props.onStreamData).toHaveBeenCalledTimes(2);
    }
  );

  it('preserves rows and the HTTP code when legacy scroll loading replaces a live stream', async () => {
    vi.mocked(chunkFetch.default).mockRestore();
    const props = {
      onStreamData: vi.fn(),
      onPageLoaded: vi.fn(),
      onStreamEnd: vi.fn(),
      onRequestError: vi.fn()
    };
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response(''))
      .mockResolvedValueOnce(
        new Response(
          new ReadableStream({
            start(controller) {
              stream = controller;
            }
          })
        )
      )
      .mockResolvedValueOnce(
        Response.json({ details: { code: 'example' } }, { status: 404 })
      );
    await renderViewer(null, props);
    const signal = vi.mocked(fetch).mock.lastCall![1]!.signal!;
    await act(async () => stream.enqueue(new TextEncoder().encode('old\n')));
    await emit({ ...rows('old'), lines: 1000 });
    runtime.scrollEventElement.current.scrollTop = 0;
    await act(async () => {
      container
        .querySelector('.logs-wrap')!
        .dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    });
    expect(signal.aborted).toBe(true);
    await act(async () => stream.close());
    await emit(rows('late'));
    expect(renderedLines()).toEqual(['old']);
    expect(props.onRequestError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        status: 404,
        code: 'example',
        isNetworkError: false
      }),
      { phase: 'page' }
    );
    expect(props.onStreamData).toHaveBeenCalledTimes(1);
    expect(props.onStreamEnd).not.toHaveBeenCalled();
    expect(props.onPageLoaded).not.toHaveBeenCalled();
    vi.mocked(fetch).mockResolvedValueOnce(new Response('retried\n'));
    await act(async () => {
      container
        .querySelector('.logs-wrap')!
        .dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    });
    await emit(rows('retried'));
    expect(renderedLines()).toEqual(['retried']);
    expect(props.onPageLoaded).toHaveBeenCalledTimes(1);
  });

  it('keeps historical rows and a structured 404 when manually requesting a previous page', async () => {
    const props = {
      params: { follow: false, previous: true },
      onRequestError: vi.fn(),
      onStreamData: vi.fn()
    };
    const headers = { 'X-Log-Total-Lines': '2010' };
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('probe', { headers }))
      .mockResolvedValueOnce(new Response('history\n', { headers }));
    await renderViewer('2010', props);
    expect(runtime.workers[0]!.postMessage.mock.lastCall[0].inputStr).toBe(
      'history\n'
    );
    expect(props.onStreamData).not.toHaveBeenCalled();
    await emit(rows('history'));
    expect(props.onStreamData).toHaveBeenCalledTimes(1);
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ details: { code: 'example' } }, { status: 404 })
    );
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[aria-label="common.button.prev"]')!
        .click();
    });
    expect(vi.mocked(fetch).mock.lastCall![0]).toContain('offset=1000');
    expect(props.onRequestError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        status: 404,
        code: 'example',
        isNetworkError: false
      }),
      { phase: 'page' }
    );
    await emit(rows('stale'));
    expect(renderedLines()).toEqual(['history']);
    expect(container.querySelector<HTMLInputElement>('.curr')?.value).toBe('3');
    expect(props.onStreamData).toHaveBeenCalledTimes(1);
  });

  it.each([404, 502, 504])(
    'reports a %i probe error without opening a legacy stream',
    async (status) => {
      const onRequestError = vi.fn();
      vi.mocked(fetch).mockResolvedValueOnce(
        Response.json(
          { message: 'Unavailable', details: { code: 'example' } },
          { status }
        )
      );
      await renderViewer(null, { onRequestError });
      expect(onRequestError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          status,
          code: 'example',
          message: 'Unavailable'
        }),
        { phase: 'initial' }
      );
      expect(runtime.setChunkFetch).not.toHaveBeenCalled();
      expect(renderedLines()).toEqual([]);
    }
  );

  it('displays errors for a caller without a request error callback', async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      Response.json({ message: 'Not found' }, { status: 404 })
    );
    await renderViewer();
    expect(renderedLines()).toEqual(['Not found']);
    await renderViewer(null, { url: '/other' });
    expect(callbacks().onRequestError).toBeUndefined();
  });

  it('does not interpret a network failure as legacy support', async () => {
    const onRequestError = vi.fn();
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('private URL'));
    await renderViewer(null, { onRequestError });
    expect(onRequestError.mock.calls[0]![0].message).toBe(
      'Network request failed'
    );
    expect(runtime.setChunkFetch).not.toHaveBeenCalled();
  });

  it.each([{ reloadKey: 1 }, { url: '/new' }, { params: { round: 2 } }])(
    'keeps rows and page count until a replacement arrives after %j',
    async (change) => {
      const props = {
        resetKey: 'current',
        onRequestError: vi.fn(),
        onStreamEnd: vi.fn()
      };
      await renderViewer('2500', props);
      const old = callbacks();
      const worker = runtime.workers[0]!;
      const { generation } = worker.postMessage.mock.lastCall[0];
      await emit(rows('old'));
      expect(visibleTotal()).toBe('/ 3');
      await renderViewer('1200', { ...props, ...change });
      expect(
        runtime.setChunkFetch.mock.results[0]!.value.current.abort
      ).toHaveBeenCalled();
      worker.postMessage.mockClear();
      old.handler('stale');
      old.onRequestError(new Error());
      old.onStreamEnd();
      expect(worker.postMessage).not.toHaveBeenCalled();
      expect(props.onRequestError).not.toHaveBeenCalled();
      expect(props.onStreamEnd).not.toHaveBeenCalled();
      callbacks().handler('partial');
      await emit({ ...rows('stale'), generation });
      await emit({ ...rows(''), result: [] });
      expect(renderedLines()).toEqual(['old']);
      expect(visibleTotal()).toBe('/ 3');
      await emit({ ...rows('new'), reset: false });
      expect(renderedLines()).toEqual(['new']);
      expect(visibleTotal()).toBe('/ 2');
      expect(container.querySelector<HTMLInputElement>('.curr')?.value).toBe(
        '2'
      );
    }
  );

  it('keeps prior output across probe and stream errors, then clears on a target change', async () => {
    const props = { resetKey: 0, onRequestError: vi.fn() };
    await renderViewer('2000', props);
    await emit(rows('old'));
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('missing', { status: 404 })
    );
    await renderViewer(null, { ...props, reloadKey: 1 });
    expect(renderedLines()).toEqual(['old']);
    expect(runtime.setChunkFetch).toHaveBeenCalledTimes(1);
    await renderViewer(null, { ...props, reloadKey: 2 });
    await act(async () => callbacks().onRequestError(new Error('failed')));
    expect(props.onRequestError).toHaveBeenCalledTimes(2);
    expect(renderedLines()).toEqual(['old']);
    expect(visibleTotal()).toBe('/ 2');
    await renderViewer(null, { ...props, resetKey: 1 });
    expect(renderedLines()).toEqual([]);
    expect(visibleTotal()).toBeUndefined();
  });

  it('ignores a late successful probe after a target switch', async () => {
    let resolve!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((done) => {
        resolve = done;
      })
    );
    await renderViewer(null, { resetKey: 'a' });
    const signal = vi.mocked(fetch).mock.calls[0]![1]!.signal!;
    await renderViewer(null, { resetKey: 'b' });
    expect(signal.aborted).toBe(true);
    await act(async () => resolve(new Response('stale')));
    expect(runtime.setChunkFetch).toHaveBeenCalledTimes(1);
  });

  it('reports a failed historical page read without replacing the last successful view', async () => {
    const props = {
      resetKey: 'history',
      params: { follow: false },
      onRequestError: vi.fn()
    };
    await renderViewer('1200', props);
    await emit(rows('previous'));
    vi.mocked(fetch)
      .mockResolvedValueOnce(
        new Response('first', { headers: { 'X-Log-Total-Lines': '1' } })
      )
      .mockResolvedValueOnce(
        Response.json({ details: { code: 'example' } }, { status: 404 })
      );
    await renderViewer('1', { ...props, reloadKey: 1 });
    expect(props.onRequestError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ status: 404, code: 'example' }),
      { phase: 'initial' }
    );
    expect(runtime.setChunkFetch).not.toHaveBeenCalled();
    expect(renderedLines()).toEqual(['previous']);
    expect(visibleTotal()).toBe('/ 2');
  });

  it.each([502, 404, 'network'])(
    'keeps the live stream and page count when a background measurement fails with %s',
    async (failure) => {
      const props = {
        onRequestError: vi.fn(),
        onPageLoaded: vi.fn(),
        onStreamData: vi.fn()
      };
      await renderViewer('2000', props);
      const connection = runtime.setChunkFetch.mock.results[0]!.value.current;
      await emit(rows('first'));
      if (typeof failure === 'number') {
        vi.mocked(fetch).mockResolvedValueOnce(
          Response.json({ message: 'failed' }, { status: failure })
        );
      } else {
        vi.mocked(fetch).mockRejectedValueOnce(new TypeError('disconnected'));
      }
      await act(async () => vi.advanceTimersByTime(10000));
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(visibleTotal()).toBe('/ 2');
      expect(props.onRequestError).not.toHaveBeenCalled();
      expect(connection.abort).not.toHaveBeenCalled();
      callbacks().handler('next\n');
      await emit({ ...rows('next'), reset: false });
      expect(renderedLines()).toEqual(['first', 'next']);
      runtime.totalLines = '2001';
      await act(async () => vi.advanceTimersByTime(10000));
      expect(visibleTotal()).toBe('/ 3');
      expect(props.onStreamData).toHaveBeenCalledTimes(1);
      expect(props.onPageLoaded).not.toHaveBeenCalled();
    }
  );

  it('reports an unsolicited AbortError during the initial probe', async () => {
    const onRequestError = vi.fn();
    vi.mocked(fetch).mockRejectedValueOnce(
      new DOMException('disconnected', 'AbortError')
    );
    await renderViewer(null, { onRequestError });
    expect(onRequestError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ isNetworkError: true }),
      { phase: 'initial' }
    );
    expect(runtime.setChunkFetch).not.toHaveBeenCalled();
  });

  it('leaves the displayed historical page usable after a reader abort without callbacks', async () => {
    await renderViewer('2010', { params: { follow: false } });
    await emit(rows('third'));
    vi.mocked(fetch).mockRejectedValueOnce(
      new DOMException('disconnected', 'AbortError')
    );
    const previous = container.querySelector<HTMLButtonElement>(
      '[aria-label="common.button.prev"]'
    )!;
    await act(async () => previous.click());
    expect(container.querySelector('.loading')).toBeNull();
    expect(renderedLines()).toEqual(['third']);
    expect(container.querySelector<HTMLInputElement>('.curr')?.value).toBe('3');
    await act(async () => previous.click());
    expect(vi.mocked(fetch).mock.lastCall![0]).toContain('offset=1000');
  });

  const jump = async (input: HTMLInputElement, target: string) => {
    await act(async () => {
      input.focus();
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )!.set!.call(input, target);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(input.value).toBe(target);
    await act(async () => {
      input.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
      );
    });
  };

  it('rolls back blocked jumps while retaining a page across a same-size reload', async () => {
    const props = { resetKey: 'current', onPageLoaded: vi.fn() };
    await renderViewer('2010', { ...props, params: { restart_count: 3 } });
    await emit(rows('old third'));
    const input = container.querySelector<HTMLInputElement>('.curr')!;
    expect(input.value).toBe('3');
    await renderViewer('2010', { ...props, params: { restart_count: 4 } });
    expect(input.disabled).toBe(true);
    expect(
      container.querySelector<HTMLButtonElement>(
        '[aria-label="common.button.prev"]'
      )!.disabled
    ).toBe(true);
    for (const target of ['1', '2']) {
      await jump(input, target);
      expect(input.value).toBe('3');
    }
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(runtime.setChunkFetch).toHaveBeenCalledTimes(2);
    expect(props.onPageLoaded).not.toHaveBeenCalled();
    expect(renderedLines()).toEqual(['old third']);
    await emit(rows('new third'));
    expect(renderedLines()).toEqual(['new third']);
    expect(input.disabled).toBe(false);
    expect(input.value).toBe('3');
    expect(visibleTotal()).toBe('/ 3');

    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('second\n', { headers: { 'X-Log-Total-Lines': '2010' } })
    );
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="common.button.prev"]')!
        .click()
    );
    expect(vi.mocked(fetch).mock.lastCall![0]).toContain('offset=1000');
    await emit(rows('second'));
    expect(input.value).toBe('2');
    expect(renderedLines()).toEqual(['second']);
    expect(props.onPageLoaded).toHaveBeenCalledTimes(1);
  });

  it.each([404, 'AbortError'])(
    'rolls a failed jump back to the visible page after %s and notifies only a committed retry',
    async (failure) => {
      const props = {
        params: { follow: false },
        onRequestError: vi.fn(),
        onPageLoaded: vi.fn()
      };
      await renderViewer('2010', props);
      await emit(rows('third'));
      const input = container.querySelector<HTMLInputElement>('.curr')!;
      if (failure === 'AbortError') {
        vi.mocked(fetch).mockRejectedValueOnce(
          new DOMException('disconnected', 'AbortError')
        );
      } else {
        vi.mocked(fetch).mockResolvedValueOnce(
          Response.json({ details: { code: 'example' } }, { status: 404 })
        );
      }
      await jump(input, '1');
      expect(props.onRequestError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining(
          failure === 'AbortError'
            ? { isNetworkError: true }
            : { status: 404, code: 'example' }
        ),
        { phase: 'page' }
      );
      expect(input.value).toBe('3');
      expect(container.querySelector('.loading')).toBeNull();
      expect(renderedLines()).toEqual(['third']);
      vi.mocked(fetch).mockResolvedValueOnce(
        new Response('first\n', { headers: { 'X-Log-Total-Lines': '2010' } })
      );
      await jump(input, '1');
      expect(props.onPageLoaded).not.toHaveBeenCalled();
      await emit(rows('first'));
      expect(input.value).toBe('1');
      expect(renderedLines()).toEqual(['first']);
      expect(props.onPageLoaded).toHaveBeenCalledTimes(1);
    }
  );

  it('ignores stale background measurements and does not reopen identical requests', async () => {
    const props = { resetKey: 'current', onRequestError: vi.fn() };
    await renderViewer('1200', { ...props, params: { follow: true } });
    await emit(rows('first'));
    await renderViewer('1200', { ...props, params: { follow: true } });
    expect(fetch).toHaveBeenCalledTimes(1);
    let resolve!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((done) => {
        resolve = done;
      })
    );
    await act(async () => vi.advanceTimersByTime(10000));
    expect(fetch).toHaveBeenCalledTimes(2);
    await renderViewer('1', { ...props, reloadKey: 1 });
    await emit(rows('second'));
    await act(async () =>
      resolve(
        new Response('stale', { headers: { 'X-Log-Total-Lines': '9000' } })
      )
    );
    expect(renderedLines()).toEqual(['second']);
    expect(visibleTotal()).toBeUndefined();
    expect(props.onRequestError).not.toHaveBeenCalled();
  });

  it('freezes a followed page on abort until a reload starts another stream', async () => {
    const ref = { current: null as any };
    const props = {
      ref,
      resetKey: 'current',
      onRequestError: vi.fn(),
      onStreamEnd: vi.fn()
    };
    await renderViewer('2100', props);
    await emit(rows('old'));
    const old = callbacks();
    act(() => ref.current.abort());
    await renderViewer('2100', { ...props });
    await act(async () => {
      old.handler('late');
      old.onRequestError(new Error('late'));
      old.onStreamEnd();
      vi.advanceTimersByTime(10000);
      container
        .querySelector<HTMLButtonElement>('[aria-label="common.button.prev"]')!
        .click();
    });
    await emit(rows('late'));
    expect(props.onRequestError).not.toHaveBeenCalled();
    expect(props.onStreamEnd).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(runtime.setChunkFetch).toHaveBeenCalledTimes(1);
    expect(renderedLines()).toEqual(['old']);
    expect(visibleTotal()).toBe('/ 3');
    await renderViewer('1', { ...props, reloadKey: 1 });
    expect(runtime.setChunkFetch).toHaveBeenCalledTimes(2);
    expect(renderedLines()).toEqual(['old']);
    await emit(rows('new'));
    expect(renderedLines()).toEqual(['new']);
    expect(visibleTotal()).toBeUndefined();
    callbacks().onStreamEnd();
    expect(props.onStreamEnd).toHaveBeenCalledTimes(1);
  });

  it('blocks legacy scroll loading after abort and resumes on a new URL', async () => {
    const ref = { current: null as any };
    const props = { ref, resetKey: 'current' };
    await renderViewer(null, props);
    await emit({ ...rows('old'), lines: 1000 });
    act(() => ref.current.abort());
    runtime.scrollEventElement.current.scrollTop = 0;
    await act(async () => {
      container
        .querySelector('.logs-wrap')!
        .dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
    });
    expect(runtime.setChunkFetch).toHaveBeenCalledTimes(1);
    expect(renderedLines()).toEqual(['old']);
    await renderViewer(null, { ...props, url: '/next' });
    expect(runtime.setChunkFetch).toHaveBeenCalledTimes(2);
    expect(callbacks().url).toBe('/next');
    await emit(rows('new'));
    expect(renderedLines()).toEqual(['new']);
  });

  it('aborts pending range reads and dismisses loading without dropping visible rows', async () => {
    const ref = { current: null as any };
    const props = {
      ref,
      resetKey: 'history',
      onPageLoaded: vi.fn(),
      onRequestError: vi.fn(),
      params: { follow: false, previous: true }
    };
    await renderViewer('2100', props);
    await emit(rows('history'));
    let resolve!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((done) => {
        resolve = done;
      })
    );
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[aria-label="common.button.prev"]')!
        .click();
    });
    const signal = vi.mocked(fetch).mock.lastCall![1]!.signal!;
    expect(container.querySelector('.loading')).not.toBeNull();
    act(() => ref.current.abort());
    expect(signal.aborted).toBe(true);
    await act(async () => {
      container
        .querySelector<HTMLButtonElement>('[aria-label="common.button.prev"]')!
        .click();
    });
    await act(async () => resolve(new Response('late')));
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(container.querySelector('.loading')).toBeNull();
    expect(renderedLines()).toEqual(['history']);
    expect(visibleTotal()).toBe('/ 3');
    expect(props.onPageLoaded).not.toHaveBeenCalled();
    expect(props.onRequestError).not.toHaveBeenCalled();
  });

  it('does not commit an abandoned parse when a later page read fails', async () => {
    const props = {
      params: { follow: false },
      onPageLoaded: vi.fn(),
      onRequestError: vi.fn()
    };
    await renderViewer('2010', props);
    await emit(rows('third'));
    const previous = container.querySelector<HTMLButtonElement>(
      '[aria-label="common.button.prev"]'
    )!;
    const headers = { 'X-Log-Total-Lines': '2010' };
    vi.mocked(fetch)
      .mockResolvedValueOnce(new Response('second\n', { headers }))
      .mockResolvedValueOnce(
        new Response(
          new ReadableStream({
            start(controller) {
              controller.error(new DOMException('disconnected', 'AbortError'));
            }
          }),
          { headers }
        )
      );
    await act(async () => previous.click());
    await act(async () => previous.click());
    expect(vi.mocked(fetch).mock.lastCall![0]).toContain('offset=0');
    await emit(rows('second'));
    expect(props.onPageLoaded).not.toHaveBeenCalled();
    expect(props.onRequestError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ isNetworkError: true }),
      { phase: 'page' }
    );
    expect(renderedLines()).toEqual(['third']);
    expect(container.querySelector<HTMLInputElement>('.curr')?.value).toBe('3');
    expect(container.querySelector('.loading')).toBeNull();
    await act(async () => previous.click());
    expect(vi.mocked(fetch).mock.lastCall![0]).toContain('offset=1000');
  });

  const returnToFollow = async (afterDisconnect = false, useInput = false) => {
    const ref = { current: null as any };
    const props = {
      ref,
      onPageLoaded: vi.fn(),
      onFollowResume: vi.fn(),
      onStreamData: vi.fn(),
      onStreamEnd: vi.fn(),
      onRequestError: vi.fn()
    };
    await renderViewer('2010', props);
    await emit(rows('latest'));
    if (afterDisconnect) {
      await act(async () =>
        callbacks().onRequestError(new Error('interrupted'))
      );
      expect(props.onRequestError).toHaveBeenLastCalledWith(expect.any(Error), {
        phase: 'stream'
      });
    }
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('second\n', { headers: { 'X-Log-Total-Lines': '2010' } })
    );
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="common.button.prev"]')!
        .click()
    );
    await emit(rows('second'));
    expect(props.onPageLoaded).toHaveBeenCalledTimes(1);
    expect(props.onFollowResume).not.toHaveBeenCalled();
    props.onStreamData.mockClear();
    const next = container.querySelector<HTMLButtonElement>(
      '[aria-label="common.button.next"]'
    )!;
    if (useInput)
      await jump(container.querySelector<HTMLInputElement>('.curr')!, '3');
    else await act(async () => next.click());
    expect(props.onFollowResume).toHaveBeenCalledTimes(1);
    expect(props.onFollowResume.mock.invocationCallOrder[0]).toBeLessThan(
      runtime.setChunkFetch.mock.invocationCallOrder.at(-1)!
    );
    expect(renderedLines()).toEqual(['second']);
    expect(props.onStreamData).not.toHaveBeenCalled();
    return { props, next };
  };

  it.each(['before', 'after'])(
    'orders data before end when the resumed snapshot closes %s parsing',
    async (timing) => {
      const { props } = await returnToFollow(timing === 'before');
      const stream = callbacks();
      stream.handler('latest\n');
      if (timing === 'before') {
        stream.onStreamEnd();
        expect(props.onStreamEnd).not.toHaveBeenCalled();
      }
      await emit(rows('latest'));
      if (timing === 'after') {
        stream.onStreamEnd();
      }
      const worker = runtime.workers[0]!;
      const end = worker.postMessage.mock.lastCall[0];
      expect(end.streamEnd).toBe(true);
      await act(async () => worker.onmessage({ data: end }));
      expect(props.onStreamData).toHaveBeenCalledTimes(1);
      expect(props.onStreamEnd).toHaveBeenCalledTimes(1);
      expect(props.onStreamData.mock.invocationCallOrder[0]).toBeLessThan(
        props.onStreamEnd.mock.invocationCallOrder[0]!
      );
      expect(props.onPageLoaded).toHaveBeenCalledTimes(1);
      expect(renderedLines()).toEqual(['latest']);
      expect(container.querySelector<HTMLInputElement>('.curr')?.value).toBe(
        '3'
      );
    }
  );

  it.each(['', `${ESC}[31m \n`])(
    'rolls back an empty follow jump after EOF for %j',
    async (input) => {
      const { props } = await returnToFollow(false, true);
      callbacks().handler(input);
      if (input) await emit(rows(input.trimEnd()));
      await act(async () => callbacks().onStreamEnd());
      if (input) {
        const worker = runtime.workers[0]!;
        await act(async () =>
          worker.onmessage({ data: worker.postMessage.mock.lastCall[0] })
        );
      }
      expect(props.onStreamEnd).toHaveBeenCalledTimes(1);
      expect(props.onStreamData).not.toHaveBeenCalled();
      expect(props.onPageLoaded).toHaveBeenCalledTimes(1);
      expect(renderedLines()).toEqual(['second']);
      expect(container.querySelector<HTMLInputElement>('.curr')?.value).toBe(
        '2'
      );
    }
  );

  it('ignores queued data and end from an aborted follow resume', async () => {
    const { props } = await returnToFollow();
    const stream = callbacks();
    stream.handler('late\n');
    stream.onStreamEnd();
    const worker = runtime.workers[0]!;
    const end = worker.postMessage.mock.lastCall[0];
    act(() => props.ref.current.abort());
    await emit(rows('late'));
    await act(async () => worker.onmessage({ data: end }));
    stream.onRequestError(new Error('late'));
    expect(props.onStreamData).not.toHaveBeenCalled();
    expect(props.onStreamEnd).not.toHaveBeenCalled();
    expect(props.onRequestError).not.toHaveBeenCalled();
    expect(props.onPageLoaded).toHaveBeenCalledTimes(1);
    expect(renderedLines()).toEqual(['second']);
  });

  it('classifies returning to follow as a page request until the first batch, then as a stream', async () => {
    const { props, next } = await returnToFollow();
    await act(async () => callbacks().onRequestError(new Error('failed')));
    expect(props.onRequestError).toHaveBeenLastCalledWith(expect.any(Error), {
      phase: 'page'
    });
    expect(container.querySelector<HTMLInputElement>('.curr')?.value).toBe('2');
    expect(renderedLines()).toEqual(['second']);
    await act(async () => next.click());
    await emit(rows('recovered'));
    await emit({ ...rows('more'), reset: false });
    expect(props.onFollowResume).toHaveBeenCalledTimes(2);
    expect(props.onPageLoaded).toHaveBeenCalledTimes(1);
    expect(props.onStreamData).toHaveBeenCalledTimes(1);
    expect(container.querySelector<HTMLInputElement>('.curr')?.value).toBe('3');
    await act(async () => callbacks().onRequestError(new Error('failed')));
    expect(props.onRequestError).toHaveBeenLastCalledWith(expect.any(Error), {
      phase: 'stream'
    });
  });

  it('does not open a stream if the initial probe resolves after abort', async () => {
    const ref = { current: null as any };
    let resolve!: (response: Response) => void;
    vi.mocked(fetch).mockReturnValueOnce(
      new Promise<Response>((done) => {
        resolve = done;
      })
    );
    const onRequestError = vi.fn();
    await renderViewer(null, { ref, resetKey: 'current', onRequestError });
    act(() => ref.current.abort());
    expect(vi.mocked(fetch).mock.lastCall![1]!.signal!.aborted).toBe(true);
    await act(async () => resolve(new Response('late')));
    expect(runtime.setChunkFetch).not.toHaveBeenCalled();
    expect(onRequestError).not.toHaveBeenCalled();
  });

  it('only notifies the active follow stream of normal completion', async () => {
    const onStreamEnd = vi.fn();
    const ref = { current: null as any };
    await renderViewer(null, { ref, onStreamEnd, params: { follow: false } });
    callbacks().onStreamEnd();
    expect(onStreamEnd).not.toHaveBeenCalled();
    await renderViewer(null, { ref, onStreamEnd, params: { follow: true } });
    callbacks().onStreamEnd();
    expect(onStreamEnd).toHaveBeenCalledTimes(1);
    ref.current.abort();
    callbacks().onStreamEnd();
    expect(onStreamEnd).toHaveBeenCalledTimes(1);
  });
});

describe('LogsViewer ANSI stream state', () => {
  it('keeps carrying style across append-only line batches', async () => {
    await renderViewer();

    await emit({
      result: [`${ESC}[31mERROR`],
      lines: 1,
      append: true,
      reset: true
    });
    await emit({
      result: ['continued'],
      lines: 2,
      append: true,
      reset: false
    });

    const lines = container.querySelectorAll('.text');
    expect(renderedLines()).toEqual(['ERROR', 'continued']);
    const color = lines[0]!.querySelector('span')!.style.color;
    expect(color).not.toBe('');
    expect(lines[1]!.querySelector('span')!.style.color).toBe(color);
  });

  it('renders each follow batch while the buffer is shorter than a page', async () => {
    await renderViewer('1');

    await emit({ result: ['first'], lines: 1, append: true, reset: true });
    expect(renderedLines()).toEqual(['first']);

    await emit({
      result: ['second'],
      lines: 2,
      append: true,
      reset: false
    });
    expect(renderedLines()).toEqual(['first', 'second']);
  });
});

describe('LogsViewer download screen', () => {
  it.each([{ url: '/logs/other-instance' }, { params: { worker_id: 2 } }])(
    'resumes following after switching sessions with %j',
    async (props) => {
      await renderViewer(null, { isDownloading: true });
      await emit({
        result: ['old-file: 10%'],
        lines: 1,
        append: false,
        reset: true
      });

      runtime.scrollEventElement.current.scrollTop = 100;
      await act(async () => {
        container
          .querySelector('.logs-wrap')!
          .dispatchEvent(new WheelEvent('wheel', { bubbles: true }));
      });
      runtime.updateScrollerPosition.mockClear();
      await emit({
        result: ['old-file: 20%'],
        lines: 2,
        append: false,
        reset: false
      });
      expect(runtime.updateScrollerPosition).not.toHaveBeenCalled();

      await renderViewer(null, { isDownloading: true, ...props });
      runtime.updateScrollerPosition.mockClear();
      await emit({
        result: ['new-file: 10%'],
        lines: 1,
        append: false,
        reset: true
      });
      expect(runtime.updateScrollerPosition).toHaveBeenCalledWith(0);

      runtime.updateScrollerPosition.mockClear();
      await emit({
        result: ['new-file: 20%'],
        lines: 2,
        append: false,
        reset: false
      });
      expect(runtime.updateScrollerPosition).toHaveBeenCalledWith(0);
    }
  );

  it('replays from the start without measuring or tailing physical lines', async () => {
    await renderViewer('1214', {
      isDownloading: true,
      tail: 999,
      params: { follow: true }
    });

    expect(fetch).not.toHaveBeenCalled();
    expect(runtime.setChunkFetch).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: { follow: true, tail: -1 } })
    );

    await emit({
      result: ['header', 'weights: 50%'],
      lines: 1214,
      append: false,
      reset: true
    });
    expect(renderedLines()).toEqual(['header', 'weights: 50%']);
    expect(container.querySelector('.pg')).toBeNull();

    await act(async () => vi.advanceTimersByTime(10000));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the whole screen and replaces progress in place', async () => {
    await renderViewer('5000', { isDownloading: true });
    const screen = Array.from({ length: 1100 }, (_, i) => `file-${i}: 50%`);
    await emit({ result: screen, lines: 5000, append: false, reset: true });
    expect(renderedLines()).toEqual(screen);

    const updated = [...screen];
    updated[0] = 'file-0: 75%';
    await emit({ result: updated, lines: 5010, append: false, reset: false });
    expect(renderedLines()).toEqual(updated);
    expect(container.querySelector('.pg')).toBeNull();
  });

  it('resumes ordinary paging when downloading ends', async () => {
    await renderViewer('2500', { isDownloading: true });
    const connection = runtime.setChunkFetch.mock.results[0]!.value;

    await act(async () => {
      root.render(
        createElement(LogsViewer, { url: '/logs', isDownloading: false })
      );
      await vi.dynamicImportSettled();
    });

    expect(connection.current.abort).toHaveBeenCalled();
    expect(fetch).toHaveBeenCalled();
    expect(runtime.setChunkFetch).toHaveBeenLastCalledWith(
      expect.objectContaining({ params: { tail: 1000 } })
    );
    expect(container.querySelector('.pg')).not.toBeNull();
  });

  it('keeps a non-following historical view paged', async () => {
    await renderViewer('2500', {
      isDownloading: true,
      params: { follow: false, previous: true }
    });

    expect(fetch).toHaveBeenCalled();
    expect(runtime.setChunkFetch).not.toHaveBeenCalled();
    expect(container.querySelector('.pg')).not.toBeNull();
  });
});
