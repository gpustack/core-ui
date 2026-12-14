import { type CSSProperties } from 'react';
import { type ColumnProps, type TableScroll } from './types';

// Minimum floor reserved for elastic columns when computing overflow width for
// a table with user-resized columns, preventing neighbors from collapsing to 0.
const DEFAULT_RESIZED_ELASTIC_FLOOR = 80;

const toCssSize = (value: number | string) =>
  typeof value === 'number' ? `${value}px` : value;

// Width a column refuses to shrink below: a user-resized width, an explicit
// `width`, otherwise its `minWidth`. When no custom widths are active, elastic
// columns contribute 0 (preserving existing `scroll.x === true` semantics).
const columnsFloorWidth = (
  columns: ColumnProps[] = [],
  columnWidths?: Record<string, number>,
  hasCustomWidths = false
) =>
  columns.reduce((total, column) => {
    const resized =
      column.resizable !== false && column.dataIndex
        ? columnWidths?.[column.dataIndex]
        : undefined;
    if (resized && resized > 0) {
      return total + Math.round(resized);
    }
    if (column.width !== undefined) {
      return total + column.width;
    }
    if (column.minWidth !== undefined) {
      return total + column.minWidth;
    }
    return total + (hasCustomWidths ? DEFAULT_RESIZED_ELASTIC_FLOOR : 0);
  }, 0);

export interface ResolvedScroll {
  /** Horizontal scrolling is on. */
  hasX: boolean;
  /** Vertical scrolling is on. */
  hasY: boolean;
  /**
   * Inline style for `.seal-table-container`: the x width as a CSS variable
   * (consumed by both the header row and the body rows) and the y limit as a
   * `max-height`. `undefined` when `scroll` is omitted and resizing is off, so
   * the DOM stays byte-identical to the non-scrolling table.
   */
  style?: CSSProperties;
}

export const resolveScroll = (
  scroll?: TableScroll,
  options: {
    columns?: ColumnProps[];
    prefixWidth?: number;
    hasRows?: boolean;
    columnWidths?: Record<string, number>;
    resizable?: boolean;
    isResizing?: boolean;
  } = {}
): ResolvedScroll => {
  const x = scroll?.x;
  const y = scroll?.y;
  const hasRows = options.hasRows ?? true;
  const hasCustomWidths = Boolean(
    options.columnWidths &&
    (options.columns
      ? options.columns.some((column) => {
          if (column.resizable === false || !column.dataIndex) return false;
          const width = options.columnWidths?.[column.dataIndex];
          return typeof width === 'number' && width > 0;
        })
      : Object.values(options.columnWidths).some(
          (width) => typeof width === 'number' && width > 0
        ))
  );
  const effectiveX =
    x !== undefined
      ? x
      : options.resizable || hasCustomWidths
        ? true
        : undefined;
  const hasX = effectiveX !== undefined && hasRows;
  const hasY = y !== undefined;

  if (!hasX && !hasY) {
    return { hasX: false, hasY: false };
  }

  const style: Record<string, string> = {};

  if (hasX) {
    const floorWidth =
      (options.prefixWidth ?? 0) +
      columnsFloorWidth(options.columns, options.columnWidths, hasCustomWidths);

    if (effectiveX === true) {
      style['--seal-table-scroll-x'] = `${floorWidth}px`;
    } else if (typeof effectiveX === 'number') {
      style['--seal-table-scroll-x'] = `${
        hasCustomWidths ? Math.max(effectiveX, floorWidth) : effectiveX
      }px`;
    } else {
      style['--seal-table-scroll-x'] = toCssSize(effectiveX);
    }
  }

  if (hasY) {
    style.maxHeight = `calc(${toCssSize(y)} + var(--seal-table-header-height))`;
  }

  return { hasX, hasY, style: style as CSSProperties };
};
