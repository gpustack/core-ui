import { useMemoizedFn } from 'ahooks';
import { throttle } from 'lodash';
import qs from 'query-string';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { convertFileSize } from '../../lib/utils';
import { ChunkRequestError } from './chunk-request-error';
import useCoreUIContext from './useCoreUIContext';

export interface HandlerOptions {
  isComplete?: boolean | null;
  percent?: number;
  progress?: number;
  contentLength?: number | null;
}

type HandlerFunction = (data: any, options?: HandlerOptions) => any;
interface RequestConfig {
  url: string;
  handler: HandlerFunction;
  errorHandler?: (error: any) => void;
  onRequestError?: (error: ChunkRequestError) => void;
  onStreamEnd?: () => void;
  beforeReconnect?: () => void;
  params?: object;
  watch?: boolean;
  watchable?: boolean;
  contentType?: 'json' | 'text';
}

async function parseErrorResponse(response: Response) {
  try {
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      return await response.json();
    } else {
      const text = await response.text();
      return { message: text || 'Unknown error' };
    }
  } catch (e) {
    return { message: 'Failed to parse error response' };
  }
}

function extractErrorMessage(error: any, fallback: string): string {
  if (!error) return fallback;
  if (typeof error === 'string') return error;
  const msg =
    error.message ||
    error.error ||
    error.detail ||
    error.reason ||
    error.statusText;
  if (msg) return String(msg);
  try {
    return JSON.stringify(error);
  } catch {
    return fallback;
  }
}

function appendNewline(msg: string) {
  return msg.endsWith('\n') ? msg : `${msg}\n`;
}

class BufferManager {
  private buffer: any[] = [];
  private contentLength: number | null = null;
  private progress: number = 0;
  private percent: number = 0;
  private speedHistory: number[] = [];
  private maxHistory = 5;
  private lastTime: number = performance.now();
  private lastBytes: number = 0;
  private totalBytes: number = 0;
  private avgSpeed: number = 0;
  private callback: HandlerFunction;

  constructor(options: {
    contentLength?: string | null;
    callback: HandlerFunction;
  }) {
    this.callback = options.callback;
    this.contentLength = options.contentLength
      ? parseInt(options.contentLength, 10)
      : null;
  }

  private updateProgress(data: any) {
    if (this.contentLength) {
      this.progress += new TextEncoder().encode(data).length;
      this.percent = Math.floor((this.progress / this.contentLength) * 100);
    }
  }

  private logSpeed(speedBps: number) {
    this.speedHistory.push(speedBps);
    if (this.speedHistory.length > this.maxHistory) {
      this.speedHistory.shift();
    }
    this.avgSpeed =
      this.speedHistory.reduce((a, b) => a + b, 0) / this.speedHistory.length;
    console.log(`瞬时均值: ${convertFileSize(this.avgSpeed)}/s`);
  }

  public updateSpeed(bytes: number) {
    const now = performance.now();
    const elapsed = (now - this.lastTime) / 1000;
    if (elapsed > 0.3) {
      const speed = (this.totalBytes + bytes - this.lastBytes) / elapsed;
      this.logSpeed(speed);
      this.lastTime = now;
      this.lastBytes = this.totalBytes + bytes;
    }
  }

  public add(data: any) {
    this.buffer.push(data);
    this.updateProgress(data);
  }

  public async flush(done?: boolean) {
    if (this.buffer.length > 0) {
      while (this.buffer.length > 0) {
        const item = this.buffer.shift()!;
        const isComplete = this.buffer.length === 0 && done;

        await new Promise<void>((resolve) => {
          this.callback(item, {
            isComplete: isComplete || this.percent === 100,
            percent: this.percent,
            progress: this.progress,
            contentLength: this.contentLength
          });
          resolve();
        });
      }
    }
  }

  public getBuffer() {
    return this.buffer;
  }
}

const useSetChunkFetch = () => {
  const { config } = useCoreUIContext();
  const { apiBaseUrl } = config;
  const axiosToken = useRef<any>(null);
  const requestConfig = useRef<any>({});
  const throttledRef = useRef<any>(null);

  const readTextEventStreamData = async (
    response: Response,
    callback: HandlerFunction,
    signal: AbortSignal,
    delay = 100
  ) => {
    const reader =
      response?.body?.getReader() as ReadableStreamDefaultReader<Uint8Array>;
    const decoder = new TextDecoder('utf-8');
    const contentLength = response.headers.get('content-length');

    const bufferManager = new BufferManager({
      contentLength,
      callback: (data, options) => {
        if (!signal.aborted) callback(data, options);
      }
    });

    const throttledCallback = throttle(async () => {
      await bufferManager.flush();
    }, delay);
    throttledRef.current = throttledCallback;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (signal.aborted) return;

        try {
          const chunk = decoder.decode(value, { stream: true });
          bufferManager.add(chunk);
          throttledCallback();
        } catch {
          // tolerate single-chunk decode errors, keep reading
        }

        if (done) {
          await bufferManager.flush(true);
          throttledCallback.cancel();
          reader.releaseLock();
          break;
        }
      }
    } finally {
      throttledCallback.cancel();
      if (throttledRef.current === throttledCallback) {
        throttledRef.current = null;
      }
      try {
        reader.releaseLock();
      } catch {
        // already released or stream errored
      }
    }
  };

  const fetchChunkRequest = async ({
    url,
    handler,
    errorHandler,
    onRequestError,
    onStreamEnd,
    watch,
    watchable = true,
    params = {}
  }: RequestConfig) => {
    axiosToken.current?.abort?.();
    throttledRef.current?.cancel?.();
    throttledRef.current = null;
    const controller = new AbortController();
    axiosToken.current = controller;
    const { signal } = controller;
    try {
      const response = await fetch(
        `${apiBaseUrl}${url}?${qs.stringify({
          ...params,
          ...(watchable ? { watch: watch ?? true } : {})
        })}`,
        {
          method: 'GET',
          body: null,
          headers: {
            'Content-Type': 'application/octet-stream'
          },
          signal
        }
      );

      if (signal.aborted) return;
      if (!response.ok) {
        if (onRequestError) {
          throw await ChunkRequestError.fromResponse(response);
        }
        const error = await parseErrorResponse(response);
        if (signal.aborted) return;
        if (errorHandler) {
          errorHandler(error);
        } else {
          const msg = extractErrorMessage(
            error,
            `Request failed: ${response.status} ${response.statusText}`
          );
          handler(appendNewline(msg));
        }
        return;
      }

      if (response.body) {
        await readTextEventStreamData(response, handler, signal);
      }
    } catch (error: any) {
      // A reader can reject with AbortError even when the caller did not
      // cancel. Only our signal identifies a cancelled controlled request.
      if (signal.aborted || (!onRequestError && error?.name === 'AbortError'))
        return;
      if (onRequestError) {
        onRequestError(ChunkRequestError.from(error));
      } else if (errorHandler) {
        errorHandler(error);
      } else {
        const msg = extractErrorMessage(error, 'Network request failed');
        handler(appendNewline(msg));
      }
      return;
    }

    if (!signal.aborted) onStreamEnd?.();
  };

  const setChunkFetch = useMemoizedFn((config: RequestConfig) => {
    requestConfig.current = { ...config };
    fetchChunkRequest(requestConfig.current);
    return axiosToken;
  });

  useEffect(() => {
    const handleUnload = () => {
      axiosToken.current?.abort?.();
      throttledRef.current?.cancel?.();
    };

    window.addEventListener('beforeunload', handleUnload);

    return () => {
      axiosToken.current?.abort?.();
      throttledRef.current?.cancel?.();
      window.removeEventListener('beforeunload', handleUnload);
    };
  }, []);

  useLayoutEffect(() => {
    return () => {
      axiosToken.current?.abort?.();
      throttledRef.current?.cancel?.();
    };
  }, []);

  return {
    setChunkFetch
  };
};

export default useSetChunkFetch;
