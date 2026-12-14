// @vitest-environment jsdom

import {
  act,
  createElement,
  useState,
  type ComponentProps,
  type ReactNode
} from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WrapperContext } from '../../column-wrapper/use-column-wrapper-context';
import ScrollSpyTabs from '../index';
import { resolveActiveSegment, resolveAnchorElement } from '../use-scroll-spy';

vi.mock('../../segment-line', () => ({
  default: ({
    value,
    onChange,
    options
  }: {
    value: string;
    onChange: (value: string) => void;
    options: { label: string; value: string }[];
  }) =>
    createElement(
      'nav',
      null,
      options.map((option) =>
        createElement(
          'button',
          {
            key: option.value,
            type: 'button',
            'aria-pressed': value === option.value,
            onClick: () => onChange(option.value)
          },
          option.label
        )
      )
    )
}));

interface SectionLayout {
  value: string;
  field: string;
  y: number;
  height?: number;
  collapsed?: boolean;
  headerY?: number;
  hidden?: boolean;
}

const mockRect = (el: Element, top: number, height = 40) => {
  vi.spyOn(el, 'getBoundingClientRect').mockImplementation(
    () => new DOMRect(0, top, 400, height)
  );
};

describe('resolveActiveSegment & resolveAnchorElement', () => {
  let viewport: HTMLDivElement;
  let container: HTMLDivElement;

  const setupSections = (
    sections: SectionLayout[],
    opts: {
      viewportTop?: number;
      clientHeight?: number;
      scrollHeight?: number;
      scrollTop?: number;
    } = {}
  ) => {
    const {
      viewportTop = 0,
      clientHeight = 600,
      scrollHeight = 1400,
      scrollTop = 0
    } = opts;

    viewport = document.createElement('div');
    viewport.style.overflowY = 'auto';
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, value: clientHeight },
      scrollHeight: { configurable: true, value: scrollHeight },
      scrollTop: { configurable: true, writable: true, value: scrollTop },
      clientTop: { configurable: true, value: 0 }
    });
    mockRect(viewport, viewportTop, clientHeight);

    container = document.createElement('div');
    viewport.appendChild(container);
    document.body.appendChild(viewport);

    for (const sec of sections) {
      if (sec.collapsed !== undefined) {
        const item = document.createElement('div');
        item.className = sec.collapsed
          ? 'ant-collapse-item'
          : 'ant-collapse-item ant-collapse-item-active';
        const header = document.createElement('div');
        header.className = 'ant-collapse-header';
        mockRect(header, (sec.headerY ?? sec.y) - scrollTop + viewportTop, 40);
        const content = document.createElement('div');
        content.className = sec.collapsed
          ? 'ant-collapse-content ant-collapse-content-hidden'
          : 'ant-collapse-content';
        if (sec.collapsed) {
          content.style.display = 'none';
        }
        const anchor = document.createElement('div');
        anchor.setAttribute('data-field', sec.field);
        mockRect(
          anchor,
          sec.collapsed ? 0 : sec.y - scrollTop + viewportTop,
          sec.collapsed ? 0 : (sec.height ?? 0)
        );
        content.appendChild(anchor);
        item.appendChild(header);
        item.appendChild(content);
        container.appendChild(item);
      } else {
        const anchor = document.createElement('div');
        anchor.setAttribute('data-field', sec.field);
        if (sec.hidden) {
          anchor.style.display = 'none';
        }
        mockRect(
          anchor,
          sec.hidden ? 0 : sec.y - scrollTop + viewportTop,
          sec.hidden ? 0 : (sec.height ?? 40)
        );
        container.appendChild(anchor);
      }
    }

    return sections.map(({ value, field }) => ({ value, field }));
  };

  afterEach(() => {
    viewport?.remove();
    vi.restoreAllMocks();
  });

  it('activates the next expanded section once its title enters the trigger distance below the sticky tabs bar', () => {
    // viewport: 0..700, sticky tabs header: 0..48 -> contentViewportHeight=652.
    // Trigger distance = min(180, 652 * 0.28) = 180px (+8px epsilon = 188px below tabsBottom=48 -> y <= 236).
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 60 },
        { value: 'policy', field: 'policy', y: 420 },
        { value: 'targets', field: 'targets', y: 960 }
      ],
      { scrollTop: 200, clientHeight: 700, scrollHeight: 1500 }
    );
    const headerEl = document.createElement('div');
    viewport.appendChild(headerEl);
    mockRect(headerEl, 0, 48);

    // policy sits at 420 - 200 = 220px -> distanceFromTabs = 220 - 48 = 172px <= 188px -> active!
    expect(
      resolveActiveSegment({
        container,
        viewport,
        headerEl,
        segmentOptions
      })
    ).toBe('policy');
  });

  it('does not activate an expanded section while its title is still in the middle/lower area below the tabs bar', () => {
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 60 },
        { value: 'policy', field: 'policy', y: 550 },
        { value: 'targets', field: 'targets', y: 1100 }
      ],
      { scrollTop: 200, clientHeight: 700, scrollHeight: 1600 }
    );
    const headerEl = document.createElement('div');
    viewport.appendChild(headerEl);
    mockRect(headerEl, 0, 48);

    // policy sits at 550 - 200 = 350px -> distanceFromTabs = 302px > 188px -> stays on basic!
    expect(
      resolveActiveSegment({
        container,
        viewport,
        headerEl,
        segmentOptions
      })
    ).toBe('basic');
  });

  it('keeps a short first section active at scrollTop=0 via the top distance ramp', () => {
    // At scrollTop=0, trigger distance is 16px (+8=24px) below tabsBottom=48 (y <= 72).
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 60 },
        { value: 'policy', field: 'policy', y: 190 },
        { value: 'targets', field: 'targets', y: 700 }
      ],
      { scrollTop: 0, clientHeight: 700, scrollHeight: 1400 }
    );
    const headerEl = document.createElement('div');
    viewport.appendChild(headerEl);
    mockRect(headerEl, 0, 48);

    expect(
      resolveActiveSegment({
        container,
        viewport,
        headerEl,
        segmentOptions
      })
    ).toBe('basic');
  });

  it('picks the last expanded section whose title crossed the trigger distance below tabs', () => {
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 20 },
        { value: 'policy', field: 'policy', y: 360 },
        { value: 'targets', field: 'targets', y: 900 }
      ],
      { scrollTop: 300, clientHeight: 600, scrollHeight: 1400 }
    );

    expect(
      resolveActiveSegment({
        container,
        viewport,
        segmentOptions
      })
    ).toBe('policy');
  });

  it('does not jump to a collapsed trailing section at bottom when an expanded section above dominates (e.g. Deploy form)', () => {
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 20, height: 620 },
        { value: 'pd', field: 'pdMode', y: 0, headerY: 650, collapsed: true },
        {
          value: 'performance',
          field: 'extended_kv_cache.enabled',
          y: 0,
          headerY: 690,
          collapsed: true
        },
        {
          value: 'scheduling',
          field: 'scheduleType',
          y: 0,
          headerY: 730,
          collapsed: true
        },
        {
          value: 'advanced',
          field: 'categories',
          y: 0,
          headerY: 770,
          collapsed: true
        }
      ],
      { scrollTop: 40, clientHeight: 770, scrollHeight: 810 }
    );

    expect(
      resolveActiveSegment({
        container,
        viewport,
        segmentOptions
      })
    ).toBe('basic');
  });

  it('keeps the last expanded section active at bottom when only the final section is collapsed', () => {
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 20, height: 300 },
        {
          value: 'execution',
          field: 'execution',
          y: 700,
          headerY: 680,
          height: 500,
          collapsed: false
        },
        {
          value: 'advanced',
          field: 'advanced',
          y: 0,
          headerY: 1220,
          collapsed: true
        }
      ],
      { scrollTop: 660, clientHeight: 600, scrollHeight: 1260 }
    );

    expect(
      resolveActiveSegment({
        container,
        viewport,
        segmentOptions
      })
    ).toBe('execution');
  });

  it('highlights the last visible expanded section when scrolled to bottom even if it is short', () => {
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 20 },
        { value: 'policy', field: 'policy', y: 360 },
        { value: 'targets', field: 'targets', y: 980, height: 120 }
      ],
      { scrollTop: 600, clientHeight: 600, scrollHeight: 1200 }
    );

    expect(
      resolveActiveSegment({
        container,
        viewport,
        segmentOptions
      })
    ).toBe('targets');
  });

  it('does not wrongly trigger bottom fallback when content fits without scrolling', () => {
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 20 },
        { value: 'policy', field: 'policy', y: 200 },
        { value: 'targets', field: 'targets', y: 380 }
      ],
      { scrollTop: 0, clientHeight: 600, scrollHeight: 500 }
    );

    expect(
      resolveActiveSegment({
        container,
        viewport,
        segmentOptions
      })
    ).toBe('basic');
  });

  it('handles 0px-height expanded empty anchor divs by measuring from their collapse header title', () => {
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 20, height: 40 },
        {
          value: 'storage',
          field: 'storage',
          y: 380,
          headerY: 330,
          height: 0,
          collapsed: false
        },
        {
          value: 'advanced',
          field: 'advanced',
          y: 950,
          headerY: 900,
          height: 0,
          collapsed: false
        }
      ],
      { scrollTop: 200, clientHeight: 600, scrollHeight: 1400 }
    );

    expect(
      resolveAnchorElement(container, 'storage')?.classList.contains(
        'ant-collapse-header'
      )
    ).toBe(true);
    expect(
      resolveActiveSegment({
        container,
        viewport,
        segmentOptions
      })
    ).toBe('storage');
  });

  it('skips collapsed panels during scroll sync even when their headers pass near the tabs bar', () => {
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 20 },
        {
          value: 'models',
          field: 'supportedModels',
          y: 400,
          headerY: 380,
          collapsed: false
        },
        {
          value: 'advanced',
          field: 'advanceConfig',
          y: 0,
          headerY: 720,
          collapsed: true
        }
      ],
      { scrollTop: 640, clientHeight: 600, scrollHeight: 1500 }
    );

    expect(
      resolveActiveSegment({
        container,
        viewport,
        segmentOptions
      })
    ).toBe('models');
  });

  it('skips anchors that are hidden without a visible collapse header', () => {
    const segmentOptions = setupSections(
      [
        { value: 'basic', field: 'name', y: 20 },
        { value: 'hiddenSection', field: 'hiddenField', y: 0, hidden: true },
        { value: 'targets', field: 'targets', y: 500 }
      ],
      { scrollTop: 100, clientHeight: 600, scrollHeight: 1200 }
    );

    expect(resolveAnchorElement(container, 'hiddenField')).toBeNull();
    expect(
      resolveActiveSegment({
        container,
        viewport,
        segmentOptions
      })
    ).toBe('basic');
  });
});

describe('ScrollSpyTabs scroll sync integration', () => {
  const options = [
    { label: 'basic', value: 'basic', field: 'basic' },
    { label: 'slo', value: 'slo', field: 'slo' },
    { label: 'load', value: 'load', field: 'load' },
    { label: 'execution', value: 'execution', field: 'execution' }
  ];

  const sectionOffsets: Record<string, number> = {
    basic: 20,
    slo: 400,
    load: 800,
    execution: 1120
  };

  let host: HTMLDivElement;
  let viewport: HTMLDivElement;
  let root: Root;
  let scrollTopValue: number;
  let scrollHeightValue: number;
  let clientHeightValue: number;
  let scrollToSpy: ReturnType<typeof vi.fn>;
  let resizeCallbacks: (() => void)[];

  const patchAnchors = (containerEl: HTMLElement) => {
    for (const [field, y] of Object.entries(sectionOffsets)) {
      const el = containerEl.querySelector(`[data-field="${field}"]`);
      if (el) {
        vi.spyOn(el, 'getBoundingClientRect').mockImplementation(
          () => new DOMRect(0, y - scrollTopValue, 400, 80)
        );
      }
    }
    const holder = containerEl.querySelector('.holder');
    if (holder) {
      vi.spyOn(holder, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 1200 - scrollTopValue, 400, 0)
      );
    }
  };

  const renderTabs = (
    props: Partial<ComponentProps<typeof ScrollSpyTabs>> = {},
    wrapperViewport?: HTMLElement | null
  ) => {
    const content: ReactNode = createElement(
      ScrollSpyTabs,
      {
        defaultTarget: 'basic',
        activeKey: options.map((o) => o.value),
        setActiveKey: vi.fn(),
        segmentedTop: { top: 0, offsetTop: 96 },
        segmentOptions: options,
        ...props
      },
      options.map((o) =>
        createElement('div', { key: o.field, 'data-field': o.field })
      )
    );

    const wrapped =
      wrapperViewport !== undefined
        ? createElement(
            WrapperContext.Provider,
            { value: { viewportElement: wrapperViewport } },
            content
          )
        : content;

    act(() => {
      root.render(wrapped);
    });
    patchAnchors(viewport);
  };

  const selected = () =>
    viewport.querySelector('[aria-pressed="true"]')?.textContent;

  const clickTab = (value: string) => {
    const button = Array.from(viewport.querySelectorAll('button')).find(
      (item) => item.textContent === value
    );
    if (!button) throw new Error(`Missing tab: ${value}`);
    act(() => {
      button.click();
    });
  };

  const scrollToY = async (
    y: number,
    target: HTMLElement = viewport,
    advanceMs = 120
  ) => {
    scrollTopValue = y;
    await act(async () => {
      target.dispatchEvent(new Event('scroll'));
      await vi.advanceTimersByTimeAsync(advanceMs);
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    resizeCallbacks = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        private cb: () => void;
        constructor(cb: () => void) {
          this.cb = cb;
          resizeCallbacks.push(cb);
        }
        observe() {}
        unobserve() {}
        disconnect() {
          resizeCallbacks = resizeCallbacks.filter((item) => item !== this.cb);
        }
      }
    );

    scrollTopValue = 0;
    scrollHeightValue = 1300;
    clientHeightValue = 600;
    scrollToSpy = vi.fn(({ top }: { top?: number }) => {
      if (typeof top === 'number') {
        scrollTopValue = top;
      }
    });

    host = document.createElement('div');
    viewport = document.createElement('div');
    viewport.setAttribute('data-overlayscrollbars-viewport', 'overflowYScroll');
    viewport.style.overflowY = 'scroll';
    Object.defineProperties(viewport, {
      clientHeight: { configurable: true, get: () => clientHeightValue },
      scrollHeight: { configurable: true, get: () => scrollHeightValue },
      scrollTop: {
        configurable: true,
        get: () => scrollTopValue,
        set: (v: number) => {
          scrollTopValue = v;
        }
      },
      clientTop: { configurable: true, value: 0 },
      scrollTo: { configurable: true, value: scrollToSpy }
    });
    vi.spyOn(viewport, 'getBoundingClientRect').mockImplementation(
      () => new DOMRect(0, 0, 500, clientHeightValue)
    );

    host.appendChild(viewport);
    document.body.appendChild(host);
    root = createRoot(viewport);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('syncs uncontrolled active tab while scrolling and notifies onScrollChange without firing onChange', async () => {
    const onChange = vi.fn();
    const onScrollChange = vi.fn();
    renderTabs({ onChange, onScrollChange });

    expect(selected()).toBe('basic');

    await scrollToY(350);
    expect(selected()).toBe('slo');
    expect(onScrollChange).toHaveBeenLastCalledWith('slo');
    expect(onChange).not.toHaveBeenCalled();

    await scrollToY(700);
    expect(selected()).toBe('execution');
    expect(onScrollChange).toHaveBeenLastCalledWith('execution');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('debounces rapid scrolling across sections so intermediate tabs do not flash, and flushes on scrollend', async () => {
    const onScrollChange = vi.fn();
    renderTabs({ onScrollChange });

    // Rapid flick across slo -> load -> execution (30ms apart, below 100ms debounce).
    await scrollToY(350, viewport, 30);
    await scrollToY(650, viewport, 30);
    await scrollToY(700, viewport, 30);
    expect(selected()).toBe('basic');
    expect(onScrollChange).not.toHaveBeenCalled();

    // Flushing immediately on scrollend updates once straight to execution.
    await act(async () => {
      viewport.dispatchEvent(new Event('scrollend'));
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(selected()).toBe('execution');
    expect(onScrollChange).toHaveBeenCalledExactlyOnceWith('execution');
  });

  it('does not sync on scroll when scrollSpy is false', async () => {
    const onScrollChange = vi.fn();
    renderTabs({ scrollSpy: false, onScrollChange });

    await scrollToY(350);
    expect(selected()).toBe('basic');
    expect(onScrollChange).not.toHaveBeenCalled();
  });

  it('suppresses intermediate tab flicker during programmatic click scroll until scrollend', async () => {
    const onScrollChange = vi.fn();
    renderTabs({ onScrollChange });

    // Prevent scrollTo from snapping immediately so we can simulate intermediate frames.
    scrollToSpy.mockImplementation(() => {});
    clickTab('execution');
    expect(selected()).toBe('execution');

    // Let useFieldScroll commit scrollTo (2 rAFs).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40);
    });
    expect(scrollToSpy).toHaveBeenCalledTimes(1);

    // Simulate intermediate scroll events passing through slo and load.
    await scrollToY(350);
    expect(selected()).toBe('execution');
    await scrollToY(750);
    expect(selected()).toBe('execution');
    expect(onScrollChange).not.toHaveBeenCalled();

    // Scroll settles on scrollend.
    scrollTopValue = 1024;
    await act(async () => {
      viewport.dispatchEvent(new Event('scrollend'));
    });
    expect(selected()).toBe('execution');

    // Manual wheel scroll back up releases pinned state and syncs immediately.
    await act(async () => {
      host.dispatchEvent(new Event('wheel'));
    });
    await scrollToY(350);
    expect(selected()).toBe('slo');
    expect(onScrollChange).toHaveBeenCalledWith('slo');
  });

  it('unlocks programmatic scroll via idle debounce when scrollend is unavailable', async () => {
    renderTabs();
    scrollToSpy.mockImplementation(() => {});

    clickTab('load');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40);
    });

    // Mid-scroll stays locked.
    await scrollToY(350);
    expect(selected()).toBe('load');

    // No scrollend dispatched; after 140ms idle it transitions to pinned.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(160);
    });

    // Next scroll away from expectedTop syncs immediately.
    await scrollToY(10);
    expect(selected()).toBe('basic');
  });

  it('keeps a clicked second-to-last short tab highlighted at bottom until user scrolls again', async () => {
    // scrollHeight=1304, clientHeight=600 -> maxScrollTop=704.
    // Clicking 'load' (y=800, offsetTop=96) scrolls to targetTop=704 === maxScrollTop!
    scrollHeightValue = 1304;
    renderTabs();

    clickTab('load');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40);
    });
    expect(scrollTopValue).toBe(704);

    // Even after scrollend lands right at bottom, active tab stays 'load' (not hijacked by 'execution').
    await act(async () => {
      viewport.dispatchEvent(new Event('scrollend'));
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(selected()).toBe('load');

    // A ResizeObserver notification while pinned at the clicked target still does not hijack it.
    await act(async () => {
      resizeCallbacks.forEach((cb) => cb());
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(selected()).toBe('load');

    // Once user interacts (e.g. wheel / dragging OverlayScrollbars host scrollbar), normal scroll-spy resumes.
    await act(async () => {
      host.dispatchEvent(new Event('pointerdown'));
    });
    await scrollToY(704);
    expect(selected()).toBe('execution');
  });

  it('lets user wheel input interrupt an in-flight programmatic scroll immediately', async () => {
    renderTabs();
    scrollToSpy.mockImplementation(() => {});

    clickTab('execution');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40);
    });
    expect(selected()).toBe('execution');

    // User grabs wheel mid-scroll.
    await act(async () => {
      host.dispatchEvent(new Event('wheel'));
    });
    await scrollToY(350);
    expect(selected()).toBe('slo');
  });

  it('separates onScrollChange from onChange in controlled mode and falls back to onChange when omitted', async () => {
    const onChange = vi.fn();
    const onScrollChange = vi.fn();

    const ControlledHost = ({ withScrollCb }: { withScrollCb: boolean }) => {
      const [val, setVal] = useState('basic');
      return createElement(
        ScrollSpyTabs,
        {
          value: val,
          onChange: (next) => {
            onChange(next);
            setVal(next);
          },
          ...(withScrollCb
            ? {
                onScrollChange: (next: string) => {
                  onScrollChange(next);
                  setVal(next);
                }
              }
            : {}),
          activeKey: options.map((o) => o.value),
          setActiveKey: vi.fn(),
          segmentedTop: { top: 0, offsetTop: 96 },
          segmentOptions: options
        },
        options.map((o) =>
          createElement('div', { key: o.field, 'data-field': o.field })
        )
      );
    };

    act(() =>
      root.render(createElement(ControlledHost, { withScrollCb: true }))
    );
    patchAnchors(viewport);

    await scrollToY(350);
    expect(selected()).toBe('slo');
    expect(onScrollChange).toHaveBeenCalledExactlyOnceWith('slo');
    expect(onChange).not.toHaveBeenCalled();

    // Without onScrollChange, controlled mode falls back to onChange.
    onChange.mockClear();
    scrollTopValue = 0;
    act(() =>
      root.render(
        createElement(ControlledHost, { key: 'without', withScrollCb: false })
      )
    );
    patchAnchors(viewport);

    await scrollToY(350);
    expect(selected()).toBe('slo');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('slo');
  });

  it('does not let ResizeObserver overwrite an externally set controlled value before scroll occurs', async () => {
    const onScrollChange = vi.fn();
    renderTabs({ value: 'basic', onScrollChange });

    // Parent externally updates value (e.g. validation failure expanding a group before form.scrollToField).
    renderTabs({ value: 'load', onScrollChange });
    expect(selected()).toBe('load');

    // Group expansion triggers ResizeObserver while scrollTop is still 0.
    await act(async () => {
      resizeCallbacks.forEach((cb) => cb());
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(onScrollChange).not.toHaveBeenCalled();
  });

  it('re-syncs when the active option is removed from segmentOptions', async () => {
    renderTabs();
    await scrollToY(350);
    expect(selected()).toBe('slo');

    renderTabs({
      segmentOptions: options.filter((o) => o.value !== 'slo')
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(selected()).toBe('basic');
  });

  it('aligns collapse-header click landing consistently for both header anchors and body anchors, and honors scrollOffset', async () => {
    const collapseOptions = [
      { label: 'basic', value: 'basic', field: 'name' },
      { label: 'headerAnchor', value: 'headerAnchor', field: 'headerAnchor' },
      { label: 'bodyAnchor', value: 'bodyAnchor', field: 'bodyAnchor' }
    ];

    const renderCollapseForm = (scrollOffset?: number) => {
      act(() => {
        root.render(
          createElement(
            ScrollSpyTabs,
            {
              defaultTarget: 'basic',
              activeKey: collapseOptions.map((o) => o.value),
              setActiveKey: vi.fn(),
              segmentedTop: { top: 0, offsetTop: 96 },
              scrollOffset,
              segmentOptions: collapseOptions
            },
            createElement('div', { 'data-field': 'name' }),
            createElement(
              'div',
              { className: 'ant-collapse-item ant-collapse-item-active' },
              createElement(
                'div',
                { className: 'ant-collapse-header', 'data-testid': 'hdr-1' },
                createElement('span', { 'data-field': 'headerAnchor' }, 'H1')
              ),
              createElement('div', { className: 'ant-collapse-content' })
            ),
            createElement(
              'div',
              { className: 'ant-collapse-item ant-collapse-item-active' },
              createElement(
                'div',
                { className: 'ant-collapse-header', 'data-testid': 'hdr-2' },
                'H2'
              ),
              createElement(
                'div',
                { className: 'ant-collapse-content' },
                createElement('div', { 'data-field': 'bodyAnchor' })
              )
            )
          )
        );
      });

      const stickyHeader = viewport.querySelector('nav')!.parentElement!;
      vi.spyOn(stickyHeader, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 0, 500, 33)
      );
      const nameEl = viewport.querySelector('[data-field="name"]')!;
      vi.spyOn(nameEl, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 49 - scrollTopValue, 400, 40)
      );
      const hdr1 = viewport.querySelector('[data-testid="hdr-1"]')!;
      vi.spyOn(hdr1, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 400 - scrollTopValue, 400, 40)
      );
      const hdr2 = viewport.querySelector('[data-testid="hdr-2"]')!;
      vi.spyOn(hdr2, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 800 - scrollTopValue, 400, 40)
      );
      const bodyAnchor = viewport.querySelector('[data-field="bodyAnchor"]')!;
      vi.spyOn(bodyAnchor, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 850 - scrollTopValue, 400, 40)
      );
      const holder = viewport.querySelector('.holder')!;
      vi.spyOn(holder, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 1200 - scrollTopValue, 400, 0)
      );
    };

    // Default scrollOffset=16 -> resolvedOffsetTop = 0 + 33 + 16 = 49.
    renderCollapseForm();
    clickTab('headerAnchor');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40);
    });
    expect(scrollToSpy).toHaveBeenLastCalledWith({
      top: 351,
      behavior: 'smooth'
    });

    // Advance past 500ms throttle, click bodyAnchor: should align hdr-2 (800 - 49 = 751), NOT bodyAnchor (850)!
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    clickTab('bodyAnchor');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40);
    });
    expect(scrollToSpy).toHaveBeenLastCalledWith({
      top: 751,
      behavior: 'smooth'
    });

    // Clicking first tab lands at top=0 (49 - 49 = 0).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    clickTab('basic');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40);
    });
    expect(scrollToSpy).toHaveBeenLastCalledWith({
      top: 0,
      behavior: 'smooth'
    });

    // Custom scrollOffset=28 -> resolvedOffsetTop = 0 + 33 + 28 = 61 -> hdr-1 lands at 400 - 61 = 339.
    renderCollapseForm(28);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500);
    });
    clickTab('headerAnchor');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(40);
    });
    expect(scrollToSpy).toHaveBeenLastCalledWith({
      top: 339,
      behavior: 'smooth'
    });
  });

  it('rebinds scroll listener once WrapperContext exposes viewportElement after deferred OverlayScrollbars init', async () => {
    // Initially viewportElement is null (pre-init outer container).
    const preInitContainer = document.createElement('div');
    preInitContainer.style.overflowY = 'auto';
    Object.defineProperties(preInitContainer, {
      clientHeight: { configurable: true, value: 600 },
      scrollHeight: { configurable: true, value: 1300 },
      scrollTop: { configurable: true, value: 0 },
      clientTop: { configurable: true, value: 0 }
    });
    document.body.appendChild(preInitContainer);
    const localRoot = createRoot(preInitContainer);

    const renderWithViewport = (vp: HTMLElement | null) => {
      act(() => {
        localRoot.render(
          createElement(
            WrapperContext.Provider,
            { value: { viewportElement: vp } },
            createElement(
              ScrollSpyTabs,
              {
                defaultTarget: 'basic',
                activeKey: options.map((o) => o.value),
                setActiveKey: vi.fn(),
                segmentedTop: { top: 0, offsetTop: 96 },
                segmentOptions: options
              },
              options.map((o) =>
                createElement('div', { key: o.field, 'data-field': o.field })
              )
            )
          )
        );
      });
      patchAnchors(preInitContainer);
    };

    try {
      renderWithViewport(null);
      // Now OverlayScrollbars initializes and exposes the real viewportElement.
      renderWithViewport(viewport);

      await scrollToY(350, viewport);
      expect(
        preInitContainer.querySelector('[aria-pressed="true"]')?.textContent
      ).toBe('slo');
    } finally {
      act(() => localRoot.unmount());
      preInitContainer.remove();
    }
  });
});
