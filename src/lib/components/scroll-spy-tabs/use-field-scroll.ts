import { useMemoizedFn } from 'ahooks';
import { type RefObject, useEffect, useRef, useState } from 'react';
import {
  escapeFieldSelector,
  getScrollParent,
  getViewportTop,
  overlayViewportAttribute
} from './scroll-utils';

export { getScrollParent };
export const DEFAULT_SCROLL_OFFSET = 16;

interface ScrollOptions {
  wait?: number;
  behavior?: 'smooth' | 'auto';
  block?: 'start' | 'end' | 'center';
  offsetTop?: number;
}

const overlayUpdateTimeout = 200;

const waitForOverlayOverflow = (viewport: HTMLElement) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      observer.disconnect();
      clearTimeout(timeout);
      resolve();
    };
    const observer = new MutationObserver(() => {
      if (getComputedStyle(viewport).overflowY !== 'hidden') finish();
    });
    const timeout = setTimeout(finish, overlayUpdateTimeout);
    observer.observe(viewport, {
      attributes: true,
      attributeFilter: [overlayViewportAttribute, 'style', 'class']
    });
  });

export const getScrollPosition = (
  target: HTMLElement,
  viewport: HTMLElement,
  holder: HTMLElement,
  offsetTop: number
) => {
  const viewportTop = getViewportTop(viewport);
  const top = Math.max(
    0,
    target.getBoundingClientRect().top -
      viewportTop +
      viewport.scrollTop -
      offsetTop
  );
  const paddingBottom =
    Number.parseFloat(getComputedStyle(viewport).paddingBottom) || 0;
  // scrollHeight is at least clientHeight, so it conceals empty space in a
  // short form. Measure the real content end before subtracting the old holder.
  let contentEnd = 0;
  for (const child of viewport.children) {
    const marginBottom =
      Number.parseFloat(getComputedStyle(child).marginBottom) || 0;
    const childBottom =
      child.getBoundingClientRect().bottom -
      viewportTop +
      viewport.scrollTop +
      marginBottom;
    contentEnd = Math.max(contentEnd, childBottom);
  }
  const contentHeight = Math.max(
    contentEnd + paddingBottom,
    viewport.scrollHeight > viewport.clientHeight ? viewport.scrollHeight : 0
  );
  const contentWithoutHolder =
    contentHeight - holder.getBoundingClientRect().height;

  return {
    top,
    holderHeight:
      top === 0
        ? 0
        : Math.max(0, top + viewport.clientHeight - contentWithoutHolder)
  };
};

export default function useScrollAfterExpand({
  activeKey,
  setActiveKey,
  segmentOptions,
  defaultWait = 300,
  segmentedTop = { top: 0, offsetTop: 96 },
  headerRef,
  scrollOffset = DEFAULT_SCROLL_OFFSET,
  onScrollCommit,
  onScrollAbort
}: {
  activeKey: string[];
  setActiveKey: (keys: string[]) => void;
  segmentOptions: { value: string; field: string }[];
  // Kept for existing callers; measurements now use the resolved viewport.
  getScrollElementScrollableHeight?: () => {
    scrollHeight: number;
    scrollTop: number;
  };
  defaultWait?: number;
  segmentedTop: {
    top: number;
    offsetTop: number;
  };
  headerRef?: RefObject<HTMLDivElement>;
  scrollOffset?: number;
  onScrollCommit?: (info: {
    target: string;
    expectedTop: number;
    viewport: HTMLElement;
  }) => void;
  onScrollAbort?: (info: { target: string }) => void;
}) {
  const [holderHeight, setHolderHeight] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const scrollRequestRef = useRef(0);

  useEffect(
    () => () => {
      scrollRequestRef.current += 1;
    },
    []
  );

  const scrollToSegment = useMemoizedFn(
    async (val: string, options?: ScrollOptions) => {
      const request = ++scrollRequestRef.current;
      if (!activeKey.includes(val)) {
        setActiveKey([...activeKey, val]);
        await new Promise((resolve) => {
          setTimeout(resolve, options?.wait ?? defaultWait);
        });
        if (request !== scrollRequestRef.current) return;
      }

      const current = segmentOptions.find((item) => item.value === val);
      if (!current?.field) {
        if (request === scrollRequestRef.current && containerRef.current) {
          onScrollAbort?.({ target: val });
        }
        return;
      }
      await new Promise(requestAnimationFrame);
      if (request !== scrollRequestRef.current) return;

      const container = containerRef.current;
      if (!container) return;

      const fieldEl = container.querySelector<HTMLElement>(
        `[data-field="${escapeFieldSelector(current.field)}"]`
      );
      const holder = holderRef.current;
      if (!fieldEl || !holder) {
        onScrollAbort?.({ target: val });
        return;
      }

      const headerEl = headerRef?.current;
      const headerHeight =
        headerEl && headerEl.isConnected
          ? headerEl.getBoundingClientRect().height
          : 0;
      const useHeaderAlignment = headerHeight > 0;

      // When a sticky tabs header is present, align CollapsePanel sections to
      // their `.ant-collapse-header` so anchors on the header (benchmark) and
      // anchors in the panel body (deployments/providers/instances) land at the
      // exact same distance below the tabs bar.
      const collapseItem = fieldEl.closest<HTMLElement>('.ant-collapse-item');
      const el =
        useHeaderAlignment && collapseItem && container.contains(collapseItem)
          ? (collapseItem.querySelector<HTMLElement>(
              ':scope > .ant-collapse-header'
            ) ?? collapseItem)
          : fieldEl;

      const viewport = getScrollParent(el);
      const resolvedOffsetTop = useHeaderAlignment
        ? segmentedTop.top + headerHeight + scrollOffset
        : segmentedTop.top + (options?.offsetTop ?? segmentedTop.offsetTop);

      const position = getScrollPosition(
        el,
        viewport,
        holder,
        resolvedOffsetTop
      );
      setHolderHeight(position.holderHeight);
      await new Promise(requestAnimationFrame);

      // The first overflow can come from either expanded content or the holder.
      // OverlayScrollbars measures scroll coordinates before marking it ready.
      if (
        request === scrollRequestRef.current &&
        el.isConnected &&
        position.top > 0 &&
        viewport.hasAttribute(overlayViewportAttribute) &&
        getComputedStyle(viewport).overflowY === 'hidden'
      ) {
        await waitForOverlayOverflow(viewport);
      }

      if (request === scrollRequestRef.current && el.isConnected) {
        onScrollCommit?.({
          target: val,
          expectedTop: position.top,
          viewport
        });
        viewport.scrollTo({
          top: position.top,
          behavior: options?.behavior ?? 'smooth'
        });
      } else if (request === scrollRequestRef.current) {
        onScrollAbort?.({ target: val });
      }
    }
  );

  return { scrollToSegment, holderHeight, containerRef, holderRef };
}
