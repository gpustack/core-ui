import { useMemoizedFn } from 'ahooks';
import { type RefObject, useEffect, useRef, useState } from 'react';
import {
  escapeFieldSelector,
  getScrollParent,
  getViewportTop,
  isDocumentScroller,
  overlayViewportAttribute
} from './scroll-utils';

export const DEFAULT_ACTIVATION_EPSILON = 8;
export const DEFAULT_BOTTOM_THRESHOLD = 4;
export const DEFAULT_BASE_TRIGGER_DISTANCE = 16;
export const DEFAULT_MAX_TRIGGER_DISTANCE = 180;
export const DEFAULT_TRIGGER_VIEWPORT_RATIO = 0.28;
export const DEFAULT_RAMP_SCROLL_DISTANCE = 150;
export const DEFAULT_SCROLL_SYNC_DEBOUNCE_MS = 100;

const FALLBACK_TABS_HEADER_HEIGHT = 33;
const NAVIGATION_FAILSAFE_MS = 1500;
const SCROLL_COMMIT_FAILSAFE_MS = 1000;
const SCROLL_IDLE_SETTLE_MS = 140;
const SCROLL_POSITION_TOLERANCE = 2;

const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' '
]);

export interface SegmentAnchorOption {
  value: string;
  field: string;
}

export interface ResolveActiveSegmentParams {
  container: HTMLElement;
  viewport: HTMLElement;
  headerEl?: HTMLElement | null;
  segmentOptions: SegmentAnchorOption[];
  segmentedTopTop?: number;
  epsilon?: number;
  bottomThreshold?: number;
  baseTriggerDistance?: number;
  maxTriggerDistance?: number;
  triggerViewportRatio?: number;
  rampScrollDistance?: number;
  anchorCache?: Map<string, HTMLElement>;
}

const hasHiddenAncestor = (
  el: HTMLElement,
  stopAt?: HTMLElement | null
): boolean => {
  let current: HTMLElement | null = el;
  while (current) {
    if (
      current.hidden ||
      current.classList.contains('ant-collapse-content-hidden') ||
      getComputedStyle(current).display === 'none'
    ) {
      return true;
    }
    if (current === stopAt) break;
    current = current.parentElement;
  }
  return false;
};

const isAnchorVisibleFast = (el: HTMLElement, rect: DOMRect): boolean => {
  if (rect.width === 0 && rect.height === 0) return false;
  if (el.hidden || el.style.display === 'none') return false;
  if (el.closest('.ant-collapse-content-hidden')) return false;
  return true;
};

const getFieldElement = (
  container: HTMLElement,
  field: string,
  anchorCache?: Map<string, HTMLElement>
): HTMLElement | null => {
  const cached = anchorCache?.get(field);
  if (cached && cached.isConnected && container.contains(cached)) {
    return cached;
  }
  const el = container.querySelector<HTMLElement>(
    `[data-field="${escapeFieldSelector(field)}"]`
  );
  if (el) {
    anchorCache?.set(field, el);
  } else {
    anchorCache?.delete(field);
  }
  return el;
};

const resolveSectionElementWithRect = (
  container: HTMLElement,
  field: string,
  anchorCache?: Map<string, HTMLElement>
): { element: HTMLElement; rect: DOMRect; collapsed: boolean } | null => {
  const el = getFieldElement(container, field, anchorCache);
  if (!el || !el.isConnected) return null;

  const collapseItem = el.closest<HTMLElement>('.ant-collapse-item');
  if (collapseItem && container.contains(collapseItem)) {
    const collapsed = !collapseItem.classList.contains(
      'ant-collapse-item-active'
    );
    const collapseHeader =
      collapseItem.querySelector<HTMLElement>(
        ':scope > .ant-collapse-header'
      ) ?? collapseItem;
    const headerRect = collapseHeader.getBoundingClientRect();
    if (isAnchorVisibleFast(collapseHeader, headerRect)) {
      return { element: collapseHeader, rect: headerRect, collapsed };
    }
    return hasHiddenAncestor(collapseHeader, container)
      ? null
      : { element: collapseHeader, rect: headerRect, collapsed };
  }

  const rect = el.getBoundingClientRect();
  if (isAnchorVisibleFast(el, rect)) {
    return { element: el, rect, collapsed: false };
  }

  return hasHiddenAncestor(el, container)
    ? null
    : { element: el, rect, collapsed: false };
};

/**
 * Resolves the element whose top coordinate represents a section start.
 * For sections inside an antd CollapsePanel, returns its `.ant-collapse-header`
 * so all forms measure consistently from the section title.
 */
export const resolveAnchorElement = (
  container: HTMLElement,
  field: string,
  anchorCache?: Map<string, HTMLElement>
): HTMLElement | null =>
  resolveSectionElementWithRect(container, field, anchorCache)?.element ?? null;

const getTabsBottom = (
  viewport: HTMLElement,
  headerEl: HTMLElement | null | undefined,
  segmentedTopTop: number
): number => {
  if (headerEl && headerEl.isConnected) {
    const rect = headerEl.getBoundingClientRect();
    if (rect.height > 0 || rect.bottom > 0) {
      return rect.bottom;
    }
  }
  return (
    getViewportTop(viewport) + segmentedTopTop + FALLBACK_TABS_HEADER_HEIGHT
  );
};

const getViewportBottom = (viewport: HTMLElement): number =>
  isDocumentScroller(viewport)
    ? window.innerHeight
    : viewport.getBoundingClientRect().bottom;

export const resolveActiveSegment = ({
  container,
  viewport,
  headerEl,
  segmentOptions,
  segmentedTopTop = 0,
  epsilon = DEFAULT_ACTIVATION_EPSILON,
  bottomThreshold = DEFAULT_BOTTOM_THRESHOLD,
  baseTriggerDistance = DEFAULT_BASE_TRIGGER_DISTANCE,
  maxTriggerDistance = DEFAULT_MAX_TRIGGER_DISTANCE,
  triggerViewportRatio = DEFAULT_TRIGGER_VIEWPORT_RATIO,
  rampScrollDistance = DEFAULT_RAMP_SCROLL_DISTANCE,
  anchorCache
}: ResolveActiveSegmentParams): string | null => {
  const tabsBottom = getTabsBottom(viewport, headerEl, segmentedTopTop);
  const viewportBottom = getViewportBottom(viewport);
  const contentViewportHeight = Math.max(1, viewportBottom - tabsBottom);

  const maxScrollTop = viewport.scrollHeight - viewport.clientHeight;
  const isScrollable = maxScrollTop > 1;
  const isAtBottom =
    isScrollable &&
    viewport.scrollTop > 0 &&
    viewport.scrollTop >= maxScrollTop - bottomThreshold;

  if (isAtBottom) {
    for (let i = segmentOptions.length - 1; i >= 0; i -= 1) {
      const option = segmentOptions[i];
      if (!option?.field) continue;
      const resolved = resolveSectionElementWithRect(
        container,
        option.field,
        anchorCache
      );
      if (!resolved || resolved.collapsed) continue;
      const visibleHeight =
        viewportBottom - Math.max(tabsBottom, resolved.rect.top);
      const hasMeaningfulPresence =
        visibleHeight >= contentViewportHeight * 0.3 ||
        viewport.scrollTop >= rampScrollDistance;
      if (hasMeaningfulPresence) {
        return option.value;
      }
      break;
    }
  }

  // Distance below the sticky tabs bar at which an expanded section's title
  // activates its tab. Smoothly ramps from `baseTriggerDistance` at scrollTop=0
  // down to `min(maxTriggerDistance, contentViewportHeight * triggerViewportRatio)`.
  const targetDistance = Math.min(
    maxTriggerDistance,
    contentViewportHeight * triggerViewportRatio
  );
  const rampProgress =
    rampScrollDistance > 0
      ? Math.min(1, Math.max(0, viewport.scrollTop) / rampScrollDistance)
      : 1;
  const effectiveDistance =
    baseTriggerDistance +
    Math.max(0, targetDistance - baseTriggerDistance) * rampProgress;
  const threshold = effectiveDistance + epsilon;

  let firstExpanded: string | null = null;
  let active: string | null = null;

  for (const option of segmentOptions) {
    if (!option.field) continue;
    const resolved = resolveSectionElementWithRect(
      container,
      option.field,
      anchorCache
    );
    if (!resolved || resolved.collapsed) continue;
    if (firstExpanded === null) {
      firstExpanded = option.value;
    }
    const distanceFromTabs = resolved.rect.top - tabsBottom;
    if (distanceFromTabs <= threshold) {
      active = option.value;
    }
  }

  return active ?? firstExpanded;
};

type SyncMode =
  | { kind: 'idle' }
  | {
      kind: 'locked';
      token: number;
      target: string;
      expectedTop: number | null;
      scrollDispatched: boolean;
    }
  | {
      kind: 'pinned';
      target: string;
      expectedTop: number | null;
    };

export interface UseScrollSpyParams {
  enabled: boolean;
  containerRef: RefObject<HTMLDivElement>;
  headerRef?: RefObject<HTMLDivElement>;
  viewportElement?: HTMLElement | null;
  segmentOptions: SegmentAnchorOption[];
  segmentedTop: {
    top: number;
    offsetTop: number;
  };
  activeTarget: string;
  onSyncTarget: (target: string) => void;
}

export default function useScrollSpy({
  enabled,
  containerRef,
  headerRef,
  viewportElement,
  segmentOptions,
  segmentedTop,
  activeTarget,
  onSyncTarget
}: UseScrollSpyParams) {
  const [viewportRevision, setViewportRevision] = useState(0);
  const modeRef = useRef<SyncMode>({ kind: 'idle' });
  const tokenRef = useRef(0);
  const activeViewportRef = useRef<HTMLElement | null>(null);
  const anchorCacheRef = useRef<Map<string, HTMLElement>>(new Map());
  const rafIdRef = useRef<number | null>(null);
  const failsafeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );

  const segmentOptionsRef = useRef(segmentOptions);
  segmentOptionsRef.current = segmentOptions;
  const segmentedTopRef = useRef(segmentedTop);
  segmentedTopRef.current = segmentedTop;
  const activeTargetRef = useRef(activeTarget);
  activeTargetRef.current = activeTarget;

  const clearSyncDebounce = useMemoizedFn(() => {
    if (syncDebounceTimerRef.current !== null) {
      clearTimeout(syncDebounceTimerRef.current);
      syncDebounceTimerRef.current = null;
    }
  });

  const clearTimers = useMemoizedFn(() => {
    if (failsafeTimerRef.current !== null) {
      clearTimeout(failsafeTimerRef.current);
      failsafeTimerRef.current = null;
    }
    if (idleTimerRef.current !== null) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    clearSyncDebounce();
  });

  const cancelScheduledFrame = useMemoizedFn(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  });

  const transitionToPinned = useMemoizedFn(
    (target: string, expectedTop: number | null) => {
      clearTimers();
      modeRef.current = {
        kind: 'pinned',
        target,
        expectedTop
      };
    }
  );

  const releaseLock = useMemoizedFn(() => {
    clearTimers();
    modeRef.current = { kind: 'idle' };
  });

  const pinTarget = useMemoizedFn((target: string) => {
    if (
      modeRef.current.kind === 'locked' &&
      modeRef.current.target === target
    ) {
      return;
    }
    clearTimers();
    const viewport = activeViewportRef.current;
    modeRef.current = {
      kind: 'pinned',
      target,
      expectedTop: viewport ? viewport.scrollTop : null
    };
  });

  const lockForNavigation = useMemoizedFn((target: string) => {
    if (!enabled) return;
    clearTimers();
    const token = ++tokenRef.current;
    modeRef.current = {
      kind: 'locked',
      token,
      target,
      expectedTop: null,
      scrollDispatched: false
    };
    failsafeTimerRef.current = setTimeout(() => {
      if (
        modeRef.current.kind === 'locked' &&
        modeRef.current.token === token
      ) {
        transitionToPinned(modeRef.current.target, modeRef.current.expectedTop);
      }
    }, NAVIGATION_FAILSAFE_MS);
  });

  const notifyScrollCommit = useMemoizedFn(
    ({
      target,
      expectedTop,
      viewport
    }: {
      target: string;
      expectedTop: number;
      viewport: HTMLElement;
    }) => {
      if (!enabled) return;
      activeViewportRef.current = viewport;
      const mode = modeRef.current;
      if (mode.kind !== 'locked' || mode.target !== target) return;

      if (Math.abs(viewport.scrollTop - expectedTop) < 1) {
        transitionToPinned(target, expectedTop);
        return;
      }

      clearTimers();
      const token = mode.token;
      modeRef.current = {
        kind: 'locked',
        token,
        target,
        expectedTop,
        scrollDispatched: true
      };
      failsafeTimerRef.current = setTimeout(() => {
        if (
          modeRef.current.kind === 'locked' &&
          modeRef.current.token === token
        ) {
          transitionToPinned(target, expectedTop);
        }
      }, SCROLL_COMMIT_FAILSAFE_MS);
    }
  );

  const notifyScrollAbort = useMemoizedFn(({ target }: { target: string }) => {
    if (
      modeRef.current.kind === 'locked' &&
      modeRef.current.target === target
    ) {
      releaseLock();
    }
  });

  const syncActiveSegment = useMemoizedFn(() => {
    const container = containerRef.current;
    const viewport = activeViewportRef.current;
    if (!container || !viewport || !container.isConnected) return;

    const { top } = segmentedTopRef.current;
    const next = resolveActiveSegment({
      container,
      viewport,
      headerEl: headerRef?.current,
      segmentOptions: segmentOptionsRef.current,
      segmentedTopTop: top,
      anchorCache: anchorCacheRef.current
    });

    if (next && next !== activeTargetRef.current) {
      onSyncTarget(next);
    }
  });

  const scheduleSync = useMemoizedFn(() => {
    clearSyncDebounce();
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      syncActiveSegment();
    });
  });

  const scheduleDebouncedSync = useMemoizedFn(() => {
    clearSyncDebounce();
    syncDebounceTimerRef.current = setTimeout(() => {
      syncDebounceTimerRef.current = null;
      scheduleSync();
    }, DEFAULT_SCROLL_SYNC_DEBOUNCE_MS);
  });

  const segmentFieldsKey = segmentOptions.map((item) => item.field).join('\0');

  // Invalidate cached anchor elements only when the watched field list changes.
  useEffect(() => {
    anchorCacheRef.current.clear();
  }, [segmentFieldsKey, containerRef]);

  // Re-sync when segmentOptions drop the active target.
  useEffect(() => {
    if (!enabled || segmentOptions.length === 0) return;
    const hasCurrent = segmentOptions.some(
      (item) => item.value === activeTarget
    );
    if (!hasCurrent) {
      const mode = modeRef.current;
      if (
        mode.kind === 'locked' &&
        !segmentOptions.some((item) => item.value === mode.target)
      ) {
        releaseLock();
      } else if (mode.kind === 'pinned') {
        releaseLock();
      }
      if (modeRef.current.kind === 'idle') {
        scheduleSync();
      }
    }
  }, [enabled, segmentOptions, activeTarget, releaseLock, scheduleSync]);

  useEffect(() => {
    if (!enabled) {
      clearTimers();
      cancelScheduledFrame();
      anchorCacheRef.current.clear();
      modeRef.current = { kind: 'idle' };
      return;
    }

    const container = containerRef.current;
    if (!container) return;

    const viewport =
      viewportElement && viewportElement.isConnected
        ? viewportElement
        : getScrollParent(container);
    activeViewportRef.current = viewport;

    const isDoc = isDocumentScroller(viewport);
    const scrollTarget: Window | HTMLElement = isDoc ? window : viewport;
    const isOverlayViewport = viewport.hasAttribute(overlayViewportAttribute);
    const interactionTarget: Window | HTMLElement = isDoc
      ? window
      : isOverlayViewport && viewport.parentElement
        ? viewport.parentElement
        : viewport;

    const handleUserTakeover = () => {
      if (modeRef.current.kind !== 'idle') {
        releaseLock();
      }
    };

    const handleKeyDown = (event: Event) => {
      const key = (event as KeyboardEvent).key;
      if (SCROLL_KEYS.has(key)) {
        handleUserTakeover();
      }
    };

    const handleScroll = () => {
      const mode = modeRef.current;
      if (mode.kind === 'locked') {
        if (mode.scrollDispatched) {
          if (idleTimerRef.current !== null) {
            clearTimeout(idleTimerRef.current);
          }
          const token = mode.token;
          const target = mode.target;
          const expectedTop = mode.expectedTop;
          idleTimerRef.current = setTimeout(() => {
            if (
              modeRef.current.kind === 'locked' &&
              modeRef.current.token === token
            ) {
              transitionToPinned(target, expectedTop);
            }
          }, SCROLL_IDLE_SETTLE_MS);
        }
        return;
      }

      if (mode.kind === 'pinned') {
        if (
          mode.expectedTop === null ||
          Math.abs(viewport.scrollTop - mode.expectedTop) >
            SCROLL_POSITION_TOLERANCE
        ) {
          modeRef.current = { kind: 'idle' };
          scheduleDebouncedSync();
        }
        return;
      }

      scheduleDebouncedSync();
    };

    const handleScrollEnd = () => {
      const mode = modeRef.current;
      if (mode.kind === 'locked' && mode.scrollDispatched) {
        transitionToPinned(mode.target, mode.expectedTop);
        return;
      }
      if (mode.kind === 'idle' && syncDebounceTimerRef.current !== null) {
        scheduleSync();
      }
    };

    scrollTarget.addEventListener('scroll', handleScroll, { passive: true });
    scrollTarget.addEventListener('scrollend', handleScrollEnd, {
      passive: true
    });
    interactionTarget.addEventListener('wheel', handleUserTakeover, {
      passive: true
    });
    interactionTarget.addEventListener('touchstart', handleUserTakeover, {
      passive: true
    });
    interactionTarget.addEventListener('pointerdown', handleUserTakeover, {
      passive: true
    });
    interactionTarget.addEventListener('keydown', handleKeyDown);

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        const mode = modeRef.current;
        if (mode.kind === 'idle') {
          scheduleSync();
        }
      });
      resizeObserver.observe(container);
      if (!isDoc && viewport !== container) {
        resizeObserver.observe(viewport);
      }
    }

    // Fallback for OverlayScrollbars hosts outside ColumnWrapper: when the
    // deferred `[data-overlayscrollbars-viewport]` is inserted after mount,
    // re-run this effect so scroll listeners move onto the real viewport.
    let mutationObserver: MutationObserver | null = null;
    if (
      !isOverlayViewport &&
      !isDoc &&
      typeof MutationObserver !== 'undefined'
    ) {
      mutationObserver = new MutationObserver(() => {
        const nextViewport = getScrollParent(container);
        if (nextViewport !== viewport) {
          mutationObserver?.disconnect();
          setViewportRevision((rev) => rev + 1);
        }
      });
      mutationObserver.observe(viewport, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: [overlayViewportAttribute]
      });
    }

    return () => {
      scrollTarget.removeEventListener('scroll', handleScroll);
      scrollTarget.removeEventListener('scrollend', handleScrollEnd);
      interactionTarget.removeEventListener('wheel', handleUserTakeover);
      interactionTarget.removeEventListener('touchstart', handleUserTakeover);
      interactionTarget.removeEventListener('pointerdown', handleUserTakeover);
      interactionTarget.removeEventListener('keydown', handleKeyDown);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
      cancelScheduledFrame();
      clearTimers();
      if (modeRef.current.kind === 'locked') {
        modeRef.current = { kind: 'idle' };
      }
    };
  }, [
    enabled,
    containerRef,
    viewportElement,
    viewportRevision,
    clearTimers,
    cancelScheduledFrame,
    releaseLock,
    transitionToPinned,
    scheduleSync,
    scheduleDebouncedSync
  ]);

  return {
    lockForNavigation,
    notifyScrollCommit,
    notifyScrollAbort,
    pinTarget,
    releaseLock
  };
}
