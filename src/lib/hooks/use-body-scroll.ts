import React from 'react';

interface BodyScrollerLockState {
  locks: Set<symbol>;
  timer: ReturnType<typeof setTimeout> | null;
}

const scrollerLockStates = new WeakMap<object, BodyScrollerLockState>();

const getScrollerLockState = (scroller: object): BodyScrollerLockState => {
  let state = scrollerLockStates.get(scroller);
  if (!state) {
    state = { locks: new Set(), timer: null };
    scrollerLockStates.set(scroller, state);
  }
  return state;
};

const clearRestoreTimer = (state: BodyScrollerLockState) => {
  if (state.timer !== null) {
    clearTimeout(state.timer);
    state.timer = null;
  }
};

const applyRestore = (scroller: any) => {
  scroller?.options?.({
    overflow: {
      x: 'hidden',
      y: 'scroll'
    }
  });
};

export default function useBodyScroll() {
  const scrollHeight = React.useRef(0);
  const scrollerState = React.useRef<any>({});

  const bodyScroller = React.useRef<any>(null);

  const instanceRef = React.useRef<any>(null);
  const lockedScrollerRef = React.useRef<any>(null);
  const lockIdRef = React.useRef<symbol>(Symbol('body-scroll-lock'));
  const mountedRef = React.useRef(true);

  const init = React.useCallback(() => {
    const scroller =
      typeof window !== 'undefined' &&
      typeof window.__GPUSTACK_BODY_SCROLLER__ === 'object'
        ? window.__GPUSTACK_BODY_SCROLLER__
        : null;
    bodyScroller.current = scroller?.elements?.()?.scrollEventElement ?? null;
    instanceRef.current = scroller ?? null;
    return scroller ?? null;
  }, []);

  const releaseLock = React.useCallback(
    (immediate: boolean) => {
      const lockedScroller = lockedScrollerRef.current;
      const scroller = lockedScroller || instanceRef.current || init();
      if (!scroller) {
        lockedScrollerRef.current = null;
        return;
      }

      const state = getScrollerLockState(scroller);
      if (lockedScroller === scroller) {
        state.locks.delete(lockIdRef.current);
        lockedScrollerRef.current = null;
      } else if (!mountedRef.current) {
        return;
      }

      if (state.locks.size > 0) {
        return;
      }

      clearRestoreTimer(state);
      if (immediate) {
        applyRestore(scroller);
        return;
      }

      state.timer = setTimeout(() => {
        state.timer = null;
        if (state.locks.size === 0) {
          applyRestore(scroller);
        }
      }, 650);
    },
    [init]
  );

  const saveScrollHeight = React.useCallback(() => {
    const scroller = init();
    if (!scroller) {
      return;
    }

    if (lockedScrollerRef.current && lockedScrollerRef.current !== scroller) {
      releaseLock(true);
    }

    const state = getScrollerLockState(scroller);
    clearRestoreTimer(state);
    state.locks.add(lockIdRef.current);
    lockedScrollerRef.current = scroller;

    scrollerState.current = scroller.state?.();
    const scrollTop = scrollerState.current?.overflowAmount?.y;
    scrollHeight.current = scrollTop;
    scroller.options?.({
      overflow: {
        x: 'hidden',
        y: 'hidden'
      }
    });
  }, [init, releaseLock]);

  const restoreScrollHeight = React.useCallback(() => {
    releaseLock(false);
  }, [releaseLock]);

  React.useEffect(() => {
    mountedRef.current = true;
    init();
    return () => {
      mountedRef.current = false;
      if (lockedScrollerRef.current) {
        releaseLock(true);
      }
      bodyScroller.current = null;
      instanceRef.current = null;
    };
  }, [init, releaseLock]);

  return {
    saveScrollHeight,
    restoreScrollHeight,
    bodyScroller: bodyScroller.current
  };
}
