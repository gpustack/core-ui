import { type ColumnProps, type TablePreferences } from './types';

export const ROW_NUMBER_COLUMN_KEY = '__row_number__';
export const TABLE_PREFS_STORAGE_PREFIX = 'seal_table_prefs:';

export const EMPTY_TABLE_PREFERENCES: TablePreferences = {
  version: 1,
  hiddenColumns: [],
  shownDefaultHiddenColumns: [],
  columnWidths: {}
};

export const getTablePrefsStorageKey = (tableName: string) =>
  `${TABLE_PREFS_STORAGE_PREFIX}${tableName}`;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const toStringList = (value: unknown): string[] => {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      result.push(item);
    }
  }
  return result;
};

const toColumnWidths = (value: unknown): Record<string, number> => {
  if (!isPlainObject(value)) return {};
  const result: Record<string, number> = {};
  for (const [key, rawWidth] of Object.entries(value)) {
    if (
      key.length > 0 &&
      typeof rawWidth === 'number' &&
      Number.isFinite(rawWidth) &&
      rawWidth > 0
    ) {
      result[key] = Math.round(rawWidth);
    }
  }
  return result;
};

/**
 * Validates and normalizes persisted table preferences.
 * Any unrecognized format (including legacy string[] caches) is ignored.
 */
export const parseTablePreferences = (raw: unknown): TablePreferences => {
  if (!isPlainObject(raw) || raw.version !== 1) {
    return {
      version: 1,
      hiddenColumns: [],
      shownDefaultHiddenColumns: [],
      columnWidths: {}
    };
  }
  return {
    version: 1,
    hiddenColumns: toStringList(raw.hiddenColumns),
    shownDefaultHiddenColumns: toStringList(raw.shownDefaultHiddenColumns),
    columnWidths: toColumnWidths(raw.columnWidths)
  };
};

export const isColumnHidden = (
  column: ColumnProps,
  prefs: TablePreferences
): boolean => {
  if (column.hideable === false) return false;
  if (column.defaultHidden) {
    return !prefs.shownDefaultHiddenColumns.includes(column.dataIndex);
  }
  return prefs.hiddenColumns.includes(column.dataIndex);
};

export const getVisibleColumns = (
  columns: ColumnProps[],
  prefs: TablePreferences
): ColumnProps[] => {
  if (!columns.length) return columns;
  const visible = columns.filter((col) => !isColumnHidden(col, prefs));
  if (visible.length > 0) return visible;
  return columns.slice(0, 1);
};

export const isRowNumberVisible = (
  showRowNumberEnabled: boolean,
  prefs: TablePreferences
): boolean =>
  showRowNumberEnabled && !prefs.hiddenColumns.includes(ROW_NUMBER_COLUMN_KEY);

export const setColumnVisibility = (
  columns: ColumnProps[],
  prefs: TablePreferences,
  columnKey: string,
  visible: boolean
): TablePreferences => {
  if (columnKey === ROW_NUMBER_COLUMN_KEY) {
    const nextHidden = visible
      ? prefs.hiddenColumns.filter((key) => key !== ROW_NUMBER_COLUMN_KEY)
      : prefs.hiddenColumns.includes(ROW_NUMBER_COLUMN_KEY)
        ? prefs.hiddenColumns
        : [...prefs.hiddenColumns, ROW_NUMBER_COLUMN_KEY];
    return {
      ...prefs,
      hiddenColumns: nextHidden
    };
  }

  const target = columns.find((col) => col.dataIndex === columnKey);
  if (!target || target.hideable === false) {
    return prefs;
  }

  let nextPrefs: TablePreferences;
  if (target.defaultHidden) {
    const nextShown = visible
      ? prefs.shownDefaultHiddenColumns.includes(columnKey)
        ? prefs.shownDefaultHiddenColumns
        : [...prefs.shownDefaultHiddenColumns, columnKey]
      : prefs.shownDefaultHiddenColumns.filter((key) => key !== columnKey);
    nextPrefs = {
      ...prefs,
      shownDefaultHiddenColumns: nextShown
    };
  } else {
    const nextHidden = visible
      ? prefs.hiddenColumns.filter((key) => key !== columnKey)
      : prefs.hiddenColumns.includes(columnKey)
        ? prefs.hiddenColumns
        : [...prefs.hiddenColumns, columnKey];
    nextPrefs = {
      ...prefs,
      hiddenColumns: nextHidden
    };
  }

  // Never allow hiding the last remaining visible business column.
  if (!visible) {
    const remainingVisible = columns.filter(
      (col) => Boolean(col.dataIndex) && !isColumnHidden(col, nextPrefs)
    );
    if (remainingVisible.length === 0) {
      return prefs;
    }
  }

  return nextPrefs;
};

export const showAllColumns = (
  columns: ColumnProps[],
  prefs: TablePreferences
): TablePreferences => ({
  ...prefs,
  hiddenColumns: [],
  shownDefaultHiddenColumns: columns
    .filter((col) => col.defaultHidden)
    .map((col) => col.dataIndex)
});

export const resetTablePreferences = (): TablePreferences => ({
  version: 1,
  hiddenColumns: [],
  shownDefaultHiddenColumns: [],
  columnWidths: {}
});

export const setColumnWidth = (
  prefs: TablePreferences,
  dataIndex: string,
  width: number
): TablePreferences => {
  const rounded = Math.round(width);
  if (!Number.isFinite(rounded) || rounded <= 0) return prefs;
  if (prefs.columnWidths[dataIndex] === rounded) return prefs;
  return {
    ...prefs,
    columnWidths: {
      ...prefs.columnWidths,
      [dataIndex]: rounded
    }
  };
};

export const setColumnWidths = (
  prefs: TablePreferences,
  widths: Record<string, number>
): TablePreferences => {
  let changed = false;
  const nextWidths: Record<string, number> = { ...prefs.columnWidths };
  for (const [dataIndex, width] of Object.entries(widths)) {
    if (!dataIndex) continue;
    const rounded = Math.round(width);
    if (!Number.isFinite(rounded) || rounded <= 0) continue;
    if (nextWidths[dataIndex] !== rounded) {
      nextWidths[dataIndex] = rounded;
      changed = true;
    }
  }
  if (!changed) return prefs;
  return {
    ...prefs,
    columnWidths: nextWidths
  };
};

export const clearColumnWidth = (
  prefs: TablePreferences,
  dataIndex: string
): TablePreferences => {
  if (!(dataIndex in prefs.columnWidths)) return prefs;
  const nextWidths = { ...prefs.columnWidths };
  delete nextWidths[dataIndex];
  return {
    ...prefs,
    columnWidths: nextWidths
  };
};

export const computeRowNumber = (
  rowIndex: number,
  pagination?: { current?: number; pageSize?: number }
): number => {
  const rawCurrent = Number(pagination?.current);
  const rawPageSize = Number(pagination?.pageSize);
  const current =
    Number.isFinite(rawCurrent) && rawCurrent > 0 ? rawCurrent : 1;
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize > 0 ? rawPageSize : 0;
  return pageSize > 0 ? (current - 1) * pageSize + rowIndex + 1 : rowIndex + 1;
};

export const formatTableMessage = (
  intl: { formatMessage: (descriptor: { id: string }) => string },
  id: string,
  fallback: string
): string => {
  try {
    const message = intl.formatMessage({ id });
    if (message && message !== id) {
      return message;
    }
  } catch {
    // Fall back to default English label when host locale omits this key.
  }
  return fallback;
};
