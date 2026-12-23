import type { PaginationProps } from 'antd';
import { useContext, useLayoutEffect, useState, type RefObject } from 'react';
import { HeaderSlotContext } from '../../page-container/header-slot';

const DEFAULT_PAGE_SIZE = 10;

/**
 * Mirrors antd `Pagination`'s `hideOnSinglePage` visibility rule so an empty
 * wrapper is never portaled into the layout footer slot (which relies on
 * `:empty` to collapse cleanly).
 */
export function isPaginationHidden(pagination?: PaginationProps): boolean {
  if (!pagination) return true;
  if (!pagination.hideOnSinglePage) return false;
  const total = pagination.total ?? 0;
  const pageSize =
    pagination.pageSize ?? pagination.defaultPageSize ?? DEFAULT_PAGE_SIZE;
  return total <= pageSize;
}

/**
 * Checks whether a table element is mounted inside the optional `scope`
 * container (excluding detached overlays like Modals/Drawers) and is not
 * hidden by an ancestor such as an inactive Ant Design tab pane.
 */
export function isElementVisibleInScope(
  el: HTMLElement | null,
  scope?: HTMLElement | null
): boolean {
  if (!el || !el.isConnected) return false;
  if (scope && !scope.contains(el)) return false;

  const stopNode = scope ?? el.ownerDocument?.body ?? null;
  let current: HTMLElement | null = el;
  while (current) {
    if (
      current.hidden ||
      current.classList?.contains('ant-tabs-tabpane-hidden') ||
      current.style?.display === 'none'
    ) {
      return false;
    }
    if (
      typeof window !== 'undefined' &&
      typeof window.getComputedStyle === 'function'
    ) {
      const style = window.getComputedStyle(current);
      if (style.display === 'none' || style.visibility === 'hidden') {
        return false;
      }
    }
    if (current === stopNode) break;
    current = current.parentElement;
  }

  return true;
}

export function useStickyPagination({
  containerRef,
  enabled,
  pagination
}: {
  containerRef: RefObject<HTMLDivElement | null>;
  enabled: boolean;
  pagination?: PaginationProps;
}): {
  hidden: boolean;
  portalTarget: HTMLElement | null;
} {
  const headerSlot = useContext(HeaderSlotContext);
  const footerEl = headerSlot?.footerEl ?? null;
  const contentEl = headerSlot?.contentEl ?? null;
  const hidden = isPaginationHidden(pagination);
  const shouldAttemptPortal = enabled && !hidden && Boolean(footerEl);
  const [canPortal, setCanPortal] = useState(false);

  useLayoutEffect(() => {
    if (!shouldAttemptPortal) {
      setCanPortal(false);
      return;
    }

    const el = containerRef.current;
    if (!el) {
      setCanPortal(false);
      return;
    }

    const update = () => {
      const next = isElementVisibleInScope(containerRef.current, contentEl);
      setCanPortal((prev) => (prev === next ? prev : next));
    };

    update();

    const cleanups: Array<() => void> = [];

    if (typeof MutationObserver !== 'undefined') {
      const observer = new MutationObserver(update);
      const stopNode = contentEl ?? el.ownerDocument?.body ?? null;
      let current: HTMLElement | null = el;
      while (current) {
        observer.observe(current, {
          attributes: true,
          attributeFilter: ['style', 'class', 'hidden']
        });
        if (current === stopNode) break;
        current = current.parentElement;
      }
      cleanups.push(() => observer.disconnect());
    }

    if (typeof ResizeObserver !== 'undefined') {
      const resizeObserver = new ResizeObserver(update);
      resizeObserver.observe(el);
      cleanups.push(() => resizeObserver.disconnect());
    }

    return () => {
      cleanups.forEach((cleanup) => cleanup());
    };
  }, [shouldAttemptPortal, contentEl, footerEl, containerRef]);

  return {
    hidden,
    portalTarget: shouldAttemptPortal && canPortal ? footerEl : null
  };
}
