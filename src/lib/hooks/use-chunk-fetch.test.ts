// @vitest-environment jsdom

import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ChunkRequestError } from './index';
import useChunkFetch from './use-chunk-fetch';

vi.mock('./useCoreUIContext', () => ({
  default: () => ({ config: { apiBaseUrl: '' } })
}));

let root: Root;
let request: ReturnType<typeof useChunkFetch>['setChunkFetch'];

function Harness() {
  const { setChunkFetch } = useChunkFetch();
  useEffect(() => {
    request = setChunkFetch;
  }, [setChunkFetch]);
  return null;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', vi.fn());
  root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Harness)));
});

afterEach(() => {
  act(() => root.unmount());
  vi.unstubAllGlobals();
});

const callbacks = () => ({
  url: '/logs',
  handler: vi.fn(),
  onRequestError: vi.fn(),
  onStreamEnd: vi.fn()
});

describe('useChunkFetch lifecycle', () => {
  it('exports the error constructor used by the request callbacks', async () => {
    const config = callbacks();
    vi.mocked(fetch).mockRejectedValueOnce(new Error('private URL'));
    await act(async () => {
      request(config);
    });
    expect(config.onRequestError.mock.calls[0]![0]).toBeInstanceOf(
      ChunkRequestError
    );
    expect(new ChunkRequestError('missing', 404, 'example')).toMatchObject({
      status: 404,
      code: 'example',
      isNetworkError: false
    });
  });
  it.each([404, 502, 504])(
    'reports HTTP %i with the structured code only through onRequestError',
    async (status) => {
      const config = callbacks();
      vi.mocked(fetch).mockResolvedValueOnce(
        Response.json(
          {
            message: 'Unavailable',
            details: { code: 'example' }
          },
          { status }
        )
      );
      await act(async () => {
        request(config);
      });
      expect(config.onRequestError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          status,
          code: 'example',
          message: 'Unavailable'
        })
      );
      expect(config.handler).not.toHaveBeenCalled();
      expect(config.onStreamEnd).not.toHaveBeenCalled();
    }
  );

  it('forwards a plain text HTTP error without inferring a code or writing to the stream', async () => {
    const config = callbacks();
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response('Resource unavailable\n', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' }
      })
    );
    await act(async () => {
      request(config);
    });
    expect(config.onRequestError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        status: 404,
        code: undefined,
        message: 'Resource unavailable'
      })
    );
    expect(config.handler).not.toHaveBeenCalled();
    expect(config.onStreamEnd).not.toHaveBeenCalled();
  });

  it('uses safe messages for plain 404s and unexpected gateway bodies', async () => {
    for (const response of [
      Response.json({ message: 'Not found' }, { status: 404 }),
      new Response('Failure\ninternal details', { status: 502 }),
      new Response('internal details', {
        status: 502,
        headers: { 'Content-Type': 'text/html' }
      }),
      new Response('<html>internal details</html>', { status: 502 })
    ]) {
      const config = callbacks();
      vi.mocked(fetch).mockResolvedValueOnce(response);
      await act(async () => {
        request(config);
      });
      const error = config.onRequestError.mock.calls[0]![0];
      expect(error).toBeInstanceOf(Error);
      expect(error.status).toBe(response.status);
      expect(error.code).toBeUndefined();
      expect(error.message).not.toContain('internal details');
    }
  });

  it('notifies only after delivering all buffered chunks', async () => {
    const config = callbacks();
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('one'));
            controller.enqueue(new TextEncoder().encode('two'));
            controller.close();
          }
        })
      )
    );
    await act(async () => {
      request(config);
    });
    expect(config.handler.mock.calls.map(([chunk]) => chunk).join('')).toBe(
      'onetwo'
    );
    expect(config.onStreamEnd).toHaveBeenCalledTimes(1);
    expect(config.onStreamEnd.mock.invocationCallOrder[0]).toBeGreaterThan(
      config.handler.mock.invocationCallOrder.at(-1)!
    );
    expect(config.onRequestError).not.toHaveBeenCalled();
  });

  it('reports a broken body as a request failure, never normal completion', async () => {
    const config = callbacks();
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(controller) {
            controller.error(new TypeError('private URL'));
          }
        })
      )
    );
    await act(async () => {
      request(config);
    });
    expect(config.onRequestError.mock.calls[0]![0].message).toBe(
      'Network request failed'
    );
    expect(config.handler).not.toHaveBeenCalled();
    expect(config.onStreamEnd).not.toHaveBeenCalled();
  });

  it('discards delayed reads and throttled chunks from a cancelled request', async () => {
    const config = callbacks();
    let stream!: ReadableStreamDefaultController<Uint8Array>;
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response(
        new ReadableStream({
          start(controller) {
            stream = controller;
          }
        })
      )
    );
    await act(async () => {
      request(config);
      stream.enqueue(new TextEncoder().encode('first'));
      stream.enqueue(new TextEncoder().encode('queued'));
    });
    const next = callbacks();
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }));
    await act(async () => {
      request(next);
      stream.enqueue(new TextEncoder().encode('late'));
      stream.close();
    });
    expect(config.handler.mock.calls.map(([chunk]) => chunk)).toEqual([
      'first'
    ]);
    expect(config.onStreamEnd).not.toHaveBeenCalled();
    expect(config.onRequestError).not.toHaveBeenCalled();
    expect(next.onStreamEnd).toHaveBeenCalledTimes(1);
  });

  it('keeps raw errorHandler payloads and newline-delimited errors for existing callers', async () => {
    const errorHandler = vi.fn();
    const handler = vi.fn();
    const payload = { message: 'Missing', details: { code: 'example' } };
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json(payload, { status: 404 }))
      .mockResolvedValueOnce(Response.json(payload, { status: 404 }));
    await act(async () => {
      request({ url: '/logs', handler, errorHandler });
    });
    expect(errorHandler).toHaveBeenCalledExactlyOnceWith(payload);
    expect(handler).not.toHaveBeenCalled();
    await act(async () => {
      request({ url: '/logs', handler });
    });
    expect(handler).toHaveBeenCalledExactlyOnceWith('Missing\n');
  });
});
