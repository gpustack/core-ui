export const overlayViewportAttribute = 'data-overlayscrollbars-viewport';

export const isDocumentScroller = (el: HTMLElement): boolean =>
  el === document.scrollingElement || el === document.documentElement;

export const getViewportTop = (viewport: HTMLElement): number =>
  isDocumentScroller(viewport)
    ? 0
    : viewport.getBoundingClientRect().top + viewport.clientTop;

export const getScrollParent = (el: HTMLElement): HTMLElement => {
  let parent = el.parentElement;
  while (parent) {
    // OverlayScrollbars hides overflow until content exceeds the viewport.
    // Its viewport is still the scroll owner while the holder is being added.
    const { overflowY } = getComputedStyle(parent);
    if (
      parent.hasAttribute(overlayViewportAttribute) ||
      overflowY === 'auto' ||
      overflowY === 'scroll'
    ) {
      return parent;
    }
    parent = parent.parentElement;
  }
  return (document.scrollingElement || document.documentElement) as HTMLElement;
};

export const escapeFieldSelector = (field: string): string => {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(field);
  }
  return field.replace(/["\\]/g, '\\$&');
};
