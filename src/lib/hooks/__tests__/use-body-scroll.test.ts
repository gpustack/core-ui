// @vitest-environment jsdom

import { act, createElement, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useBodyScroll from '../use-body-scroll';

interface MockScroller {
  elements: () => { scrollEventElement: HTMLElement };
  state: () => { overflowAmount: { y: number } };
  options: ReturnType<typeof vi.fn>;
}

const createMockScroller = (): MockScroller => ({
  elements: () => ({ scrollEventElement: document.createElement('div') }),
  state: () => ({ overflowAmount: { y: 120 } }),
  options: vi.fn()
});

const Harness = ({
  onReady
}: {
  onReady: (api: ReturnType<typeof useBodyScroll>) => void;
}) => {
  const api = useBodyScroll();
  useEffect(() => {
    onReady(api);
  }, [api, onReady]);
  return null;
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => {
    root.unmount();
  });
  container.remove();
  delete window.__GPUSTACK_BODY_SCROLLER__;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useBodyScroll', () => {
  it('restores body scroll immediately when unmounted while holding a lock', () => {
    const scroller = createMockScroller();
    window.__GPUSTACK_BODY_SCROLLER__ = scroller;

    let api!: ReturnType<typeof useBodyScroll>;

    act(() => {
      root.render(
        createElement(Harness, {
          onReady: (next) => {
            api = next;
          }
        })
      );
    });
    act(() => {
      api.saveScrollHeight();
    });

    expect(scroller.options).toHaveBeenLastCalledWith({
      overflow: { x: 'hidden', y: 'hidden' }
    });

    act(() => {
      root.render(null);
    });

    expect(scroller.options).toHaveBeenLastCalledWith({
      overflow: { x: 'hidden', y: 'scroll' }
    });
  });

  it('still completes a scheduled restoreScrollHeight after unmount', () => {
    const scroller = createMockScroller();
    window.__GPUSTACK_BODY_SCROLLER__ = scroller;

    let api!: ReturnType<typeof useBodyScroll>;

    act(() => {
      root.render(
        createElement(Harness, {
          onReady: (next) => {
            api = next;
          }
        })
      );
    });
    act(() => {
      api.saveScrollHeight();
      api.restoreScrollHeight();
    });
    act(() => {
      root.render(null);
    });

    expect(scroller.options).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(650);

    expect(scroller.options).toHaveBeenLastCalledWith({
      overflow: { x: 'hidden', y: 'scroll' }
    });
  });

  it('keeps scroll locked until all overlapping callers release their locks', () => {
    const scroller = createMockScroller();
    window.__GPUSTACK_BODY_SCROLLER__ = scroller;

    let first!: ReturnType<typeof useBodyScroll>;
    let second!: ReturnType<typeof useBodyScroll>;
    const setFirst = (next: ReturnType<typeof useBodyScroll>) => {
      first = next;
    };
    const setSecond = (next: ReturnType<typeof useBodyScroll>) => {
      second = next;
    };

    act(() => {
      root.render(
        createElement(
          'div',
          null,
          createElement(Harness, { key: 'first', onReady: setFirst }),
          createElement(Harness, { key: 'second', onReady: setSecond })
        )
      );
    });
    act(() => {
      first.saveScrollHeight();
      second.saveScrollHeight();
    });

    // Unmount second caller while first still holds its lock.
    act(() => {
      root.render(
        createElement(
          'div',
          null,
          createElement(Harness, { key: 'first', onReady: setFirst })
        )
      );
    });
    vi.advanceTimersByTime(1000);

    expect(scroller.options).toHaveBeenLastCalledWith({
      overflow: { x: 'hidden', y: 'hidden' }
    });

    // Releasing the last lock restores scroll after the close delay.
    act(() => {
      first.restoreScrollHeight();
    });
    vi.advanceTimersByTime(650);

    expect(scroller.options).toHaveBeenLastCalledWith({
      overflow: { x: 'hidden', y: 'scroll' }
    });
  });

  it('cancels a pending restore when another lock is acquired within 650ms', () => {
    const scroller = createMockScroller();
    window.__GPUSTACK_BODY_SCROLLER__ = scroller;

    let first!: ReturnType<typeof useBodyScroll>;
    let second!: ReturnType<typeof useBodyScroll>;
    const setFirst = (next: ReturnType<typeof useBodyScroll>) => {
      first = next;
    };
    const setSecond = (next: ReturnType<typeof useBodyScroll>) => {
      second = next;
    };

    act(() => {
      root.render(
        createElement(
          'div',
          null,
          createElement(Harness, { key: 'first', onReady: setFirst }),
          createElement(Harness, { key: 'second', onReady: setSecond })
        )
      );
    });
    act(() => {
      first.saveScrollHeight();
      first.restoreScrollHeight();
    });

    vi.advanceTimersByTime(300);

    act(() => {
      second.saveScrollHeight();
    });

    vi.advanceTimersByTime(650);

    expect(scroller.options).toHaveBeenLastCalledWith({
      overflow: { x: 'hidden', y: 'hidden' }
    });
  });

  it('returns stable callback references across re-renders', () => {
    const snapshots: Array<ReturnType<typeof useBodyScroll>> = [];
    const Probe = ({ tick }: { tick: number }) => {
      const api = useBodyScroll();
      useEffect(() => {
        snapshots.push(api);
      });
      return createElement('span', null, tick);
    };

    act(() => {
      root.render(createElement(Probe, { tick: 1 }));
    });
    act(() => {
      root.render(createElement(Probe, { tick: 2 }));
    });

    expect(snapshots[0]!.saveScrollHeight).toBe(snapshots[1]!.saveScrollHeight);
    expect(snapshots[0]!.restoreScrollHeight).toBe(
      snapshots[1]!.restoreScrollHeight
    );
  });
});
