// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ScrollerModal from '../index';

vi.mock('antd', () => ({
  Modal: ({ open, children }: any) =>
    open ? createElement('div', { 'data-testid': 'modal' }, children) : null
}));

vi.mock('../../../hooks/use-overlay-scroller', () => ({
  default: () => ({
    initialize: vi.fn(),
    destroyInstance: vi.fn(),
    scrollToBottom: vi.fn()
  })
}));

const createMockScroller = () => ({
  elements: () => ({ scrollEventElement: document.createElement('div') }),
  state: () => ({ overflowAmount: { y: 100 } }),
  options: vi.fn()
});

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

describe('ScrollerModal body scroll lifecycle', () => {
  it('does not touch body scroll when mounted closed', () => {
    const scroller = createMockScroller();
    window.__GPUSTACK_BODY_SCROLLER__ = scroller;

    act(() => {
      root.render(createElement(ScrollerModal, { open: false, title: 'Test' }));
    });
    vi.advanceTimersByTime(1000);

    expect(scroller.options).not.toHaveBeenCalled();
  });

  it('locks on open and restores after close when kept mounted', () => {
    const scroller = createMockScroller();
    window.__GPUSTACK_BODY_SCROLLER__ = scroller;

    act(() => {
      root.render(createElement(ScrollerModal, { open: true, title: 'Test' }));
    });
    expect(scroller.options).toHaveBeenLastCalledWith({
      overflow: { x: 'hidden', y: 'hidden' }
    });

    act(() => {
      root.render(createElement(ScrollerModal, { open: false, title: 'Test' }));
    });
    vi.advanceTimersByTime(650);

    expect(scroller.options).toHaveBeenLastCalledWith({
      overflow: { x: 'hidden', y: 'scroll' }
    });
  });

  it('restores body scroll when unmounted while open', () => {
    const scroller = createMockScroller();
    window.__GPUSTACK_BODY_SCROLLER__ = scroller;

    act(() => {
      root.render(createElement(ScrollerModal, { open: true, title: 'Test' }));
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

    // No redundant delayed restore fires after unmount cleanup already restored.
    const callsAfterUnmount = scroller.options.mock.calls.length;
    vi.advanceTimersByTime(1000);
    expect(scroller.options).toHaveBeenCalledTimes(callsAfterUnmount);
  });
});
