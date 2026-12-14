import { type ColumnProps } from './types';

/**
 * The column track list shared by the header row and every body row, so their
 * columns always align.
 *
 * A column with a user-resized width (when rows are present) or an explicit
 * `width` becomes a fixed px track; otherwise its `span` becomes a proportional
 * fr track. `minmax(0, …fr)` lets a track shrink below its content width so
 * long text wraps/clips instead of blowing out. `minWidth` raises that shrink
 * floor; `maxWidth` caps growth — the track then sizes up to the cap instead of
 * sharing leftover space proportionally, since a grid growth limit cannot mix
 * px with fr.
 *
 * `hasRows: false` drops elastic bounds (`minWidth` / `maxWidth`) AND user-
 * resized widths so an empty table header fits cleanly without overflowing a
 * narrow viewport. An explicit `col.width` stays fixed either way.
 */
export const buildGridTemplate = (
  columns: ColumnProps[] = [],
  options: {
    hasRows?: boolean;
    columnWidths?: Record<string, number>;
  } = {}
) => {
  const hasRows = options.hasRows ?? true;
  const columnWidths = options.columnWidths;

  return columns
    .map((col) => {
      const resizedWidth =
        hasRows && col.resizable !== false && col.dataIndex
          ? columnWidths?.[col.dataIndex]
          : undefined;
      if (resizedWidth && resizedWidth > 0) {
        return `${Math.round(resizedWidth)}px`;
      }
      if (col.width) return `${col.width}px`;
      const min = hasRows && col.minWidth ? `${col.minWidth}px` : '0';
      const max =
        hasRows && col.maxWidth ? `${col.maxWidth}px` : `${col.span ?? 1}fr`;
      return `minmax(${min}, ${max})`;
    })
    .join(' ');
};
