import React, { useEffect, useRef, useState } from 'react';
import { buildGridTemplate } from '../grid-template';
import { resolveScroll } from '../scroll';
import { type ColumnProps, type TableScroll } from '../types';

const MIN_RESIZE_WIDTH = 60;
const MAX_RESIZE_WIDTH = 1200;

/**
 * Clamp a user-dragged column width to safe interactive bounds.
 * Column `width` / `minWidth` / `maxWidth` only govern default auto-layout and
 * never lock the user out of manually widening or narrowing a resizable column.
 */
export const clampColumnWidth = (width: number) => {
  return Math.min(
    Math.max(Math.round(width), MIN_RESIZE_WIDTH),
    MAX_RESIZE_WIDTH
  );
};

/**
 * Snapshot visible resizable columns' current widths before a drag begins so
 * resizing one column does not squeeze or stretch its neighbours. Non-resizable
 * columns (e.g. fixed action columns) are skipped so their declared `width`
 * stays authoritative, and snapshotted widths are clamped to interactive bounds.
 */
export const snapshotColumnWidths = (
  columns: ColumnProps[],
  columnWidths: Record<string, number>,
  measuredWidths: Array<number | undefined>
): Record<string, number> => {
  const baselineWidths: Record<string, number> = { ...columnWidths };
  columns.forEach((col, index) => {
    if (!col.dataIndex || col.resizable === false) return;
    const existing = baselineWidths[col.dataIndex];
    if (existing && existing > 0) return;
    const rectWidth = measuredWidths[index];
    if (rectWidth && rectWidth > 0) {
      baselineWidths[col.dataIndex] = clampColumnWidth(rectWidth);
    } else if (col.width && col.width > 0) {
      baselineWidths[col.dataIndex] = clampColumnWidth(col.width);
    } else if (col.minWidth && col.minWidth > 0) {
      baselineWidths[col.dataIndex] = clampColumnWidth(col.minWidth);
    }
  });
  return baselineWidths;
};

export interface ResizePreview {
  gridTemplate: string;
  scrollX?: string;
}

interface UseColumnResizeOptions {
  containerRef: React.RefObject<HTMLDivElement | null>;
  columns: ColumnProps[];
  columnWidths: Record<string, number>;
  prefixWidth: number;
  hasRows: boolean;
  scroll?: TableScroll;
  resizable: boolean;
  onCommitWidths: (widths: Record<string, number>) => void;
}

const useColumnResize = ({
  containerRef,
  columns,
  columnWidths,
  prefixWidth,
  hasRows,
  scroll,
  resizable,
  onCommitWidths
}: UseColumnResizeOptions) => {
  const [resizingColumn, setResizingColumn] = useState<string | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const previewRef = useRef<ResizePreview | null>(null);

  useEffect(() => {
    if (!resizable && cleanupRef.current) {
      cleanupRef.current();
      cleanupRef.current = null;
      setResizingColumn(null);
      containerRef.current?.style.removeProperty('--seal-table-scroll-x');
    }
  }, [resizable, containerRef]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  const handleResizeStart = (
    dataIndex: string,
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    if (!resizable || event.button !== 0) return;

    const column = columns.find((col) => col.dataIndex === dataIndex);
    if (!column || column.resizable === false) return;

    event.preventDefault();
    event.stopPropagation();

    cleanupRef.current?.();

    const headerEl = event.currentTarget.parentElement as HTMLElement | null;
    const headerRowEl = headerEl?.parentElement;
    const headerCells = headerRowEl ? Array.from(headerRowEl.children) : [];

    const baselineWidths = snapshotColumnWidths(
      columns,
      columnWidths,
      columns.map((_, index) => {
        const cellEl = headerCells[index] as HTMLElement | undefined;
        return cellEl?.getBoundingClientRect().width;
      })
    );

    const measuredWidth = headerEl?.getBoundingClientRect().width;
    const startWidth =
      measuredWidth && measuredWidth > 0
        ? measuredWidth
        : (baselineWidths[dataIndex] ?? column.width ?? column.minWidth ?? 120);
    const startX = event.clientX;
    let latestWidth = clampColumnWidth(startWidth);
    let hasMoved = false;
    let rafId: number | null = null;

    setResizingColumn(dataIndex);

    const applyPreview = (
      widths: Record<string, number>,
      storePreview = true
    ) => {
      const container = containerRef.current;
      if (!container) return;
      const nextTemplate = buildGridTemplate(columns, {
        hasRows,
        columnWidths: widths
      });
      container.style.setProperty('--seal-table-grid-template', nextTemplate);

      const nextScroll = resolveScroll(scroll, {
        columns,
        prefixWidth,
        hasRows,
        columnWidths: widths,
        resizable,
        isResizing: storePreview
      });
      const nextScrollX = (
        nextScroll.style as Record<string, string> | undefined
      )?.['--seal-table-scroll-x'];
      if (nextScrollX) {
        container.style.setProperty('--seal-table-scroll-x', nextScrollX);
      }

      previewRef.current = storePreview
        ? { gridTemplate: nextTemplate, scrollX: nextScrollX }
        : null;
    };

    const handlePointerMove = (moveEvent: PointerEvent) => {
      const delta = moveEvent.clientX - startX;
      if (!hasMoved && Math.abs(delta) < 2) return;
      hasMoved = true;
      latestWidth = clampColumnWidth(startWidth + delta);
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        applyPreview({ ...baselineWidths, [dataIndex]: latestWidth }, true);
      });
    };

    const finish = (commit: boolean) => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      cleanupRef.current = null;
      previewRef.current = null;
      setResizingColumn(null);
      if (commit && hasMoved) {
        const committedWidths = { ...baselineWidths, [dataIndex]: latestWidth };
        applyPreview(committedWidths, false);
        onCommitWidths(committedWidths);
      } else if (hasMoved) {
        applyPreview(columnWidths, false);
      }
    };

    const handlePointerUp = () => finish(true);
    const handlePointerCancel = () => finish(false);

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerCancel);

    cleanupRef.current = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      previewRef.current = null;
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  };

  return {
    resizingColumn,
    previewRef,
    handleResizeStart
  };
};

export default useColumnResize;
