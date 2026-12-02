import { describe, expect, it } from 'vitest';
import { clampColumnWidth } from '../hooks/use-column-resize';
import {
  clearColumnWidth,
  computeRowNumber,
  EMPTY_TABLE_PREFERENCES,
  getTablePrefsStorageKey,
  getVisibleColumns,
  isColumnHidden,
  isRowNumberVisible,
  parseTablePreferences,
  resetTablePreferences,
  ROW_NUMBER_COLUMN_KEY,
  setColumnVisibility,
  setColumnWidth,
  setColumnWidths,
  showAllColumns
} from '../preferences';
import { type ColumnProps } from '../types';

const columns: ColumnProps[] = [
  { title: 'Name', dataIndex: 'name', hideable: false },
  { title: 'Key', dataIndex: 'key' },
  { title: 'Extra', dataIndex: 'extra', defaultHidden: true },
  { title: 'Actions', dataIndex: 'operation', hideable: false }
];

describe('table preferences', () => {
  it('namespaces storage keys cleanly', () => {
    expect(getTablePrefsStorageKey('APIKeys')).toBe('seal_table_prefs:APIKeys');
  });

  it('ignores legacy string[] caches and invalid shapes', () => {
    expect(parseTablePreferences(['name', 'key'])).toEqual(
      EMPTY_TABLE_PREFERENCES
    );
    expect(parseTablePreferences(null)).toEqual(EMPTY_TABLE_PREFERENCES);
    expect(
      parseTablePreferences({ version: 2, hiddenColumns: ['key'] })
    ).toEqual(EMPTY_TABLE_PREFERENCES);
  });

  it('parses and sanitizes valid v1 preferences', () => {
    expect(
      parseTablePreferences({
        version: 1,
        hiddenColumns: ['key', 'key', '', 123],
        shownDefaultHiddenColumns: ['extra'],
        columnWidths: { name: 240.6, bad: -10, zero: 0, nan: Number.NaN }
      })
    ).toEqual({
      version: 1,
      hiddenColumns: ['key'],
      shownDefaultHiddenColumns: ['extra'],
      columnWidths: { name: 241 }
    });
  });

  it('respects hideable: false and defaultHidden when resolving visible columns', () => {
    const visible = getVisibleColumns(columns, EMPTY_TABLE_PREFERENCES);
    expect(visible.map((c) => c.dataIndex)).toEqual([
      'name',
      'key',
      'operation'
    ]);

    const forcedHidden = {
      ...EMPTY_TABLE_PREFERENCES,
      hiddenColumns: ['name', 'key', 'operation']
    };
    expect(isColumnHidden(columns[0]!, forcedHidden)).toBe(false);
    expect(
      getVisibleColumns(columns, forcedHidden).map((c) => c.dataIndex)
    ).toEqual(['name', 'operation']);
  });

  it('toggles regular, defaultHidden, and row number columns', () => {
    let prefs = EMPTY_TABLE_PREFERENCES;

    prefs = setColumnVisibility(columns, prefs, 'key', false);
    expect(prefs.hiddenColumns).toEqual(['key']);

    prefs = setColumnVisibility(columns, prefs, 'extra', true);
    expect(prefs.shownDefaultHiddenColumns).toEqual(['extra']);
    expect(getVisibleColumns(columns, prefs).map((c) => c.dataIndex)).toEqual([
      'name',
      'extra',
      'operation'
    ]);

    // Non-hideable column ignores hide requests.
    const unchanged = setColumnVisibility(columns, prefs, 'name', false);
    expect(unchanged).toBe(prefs);

    // Row number column can be hidden and shown.
    expect(isRowNumberVisible(true, prefs)).toBe(true);
    prefs = setColumnVisibility(columns, prefs, ROW_NUMBER_COLUMN_KEY, false);
    expect(isRowNumberVisible(true, prefs)).toBe(false);
    prefs = setColumnVisibility(columns, prefs, ROW_NUMBER_COLUMN_KEY, true);
    expect(isRowNumberVisible(true, prefs)).toBe(true);
  });

  it('prevents hiding the last remaining business column', () => {
    const singleCols: ColumnProps[] = [
      { title: 'A', dataIndex: 'a' },
      { title: 'B', dataIndex: 'b' },
      { title: 'Actions', dataIndex: '' }
    ];
    const prefs = setColumnVisibility(
      singleCols,
      EMPTY_TABLE_PREFERENCES,
      'a',
      false
    );
    expect(prefs.hiddenColumns).toEqual(['a']);

    // Column without a valid dataIndex does not count as a remaining visible data column.
    const blocked = setColumnVisibility(singleCols, prefs, 'b', false);
    expect(blocked).toBe(prefs);
  });

  it('shows all columns while preserving custom widths, and resets both on reset', () => {
    let prefs = setColumnVisibility(
      columns,
      EMPTY_TABLE_PREFERENCES,
      'key',
      false
    );
    prefs = setColumnVisibility(columns, prefs, ROW_NUMBER_COLUMN_KEY, false);
    prefs = setColumnWidth(prefs, 'name', 320);

    const shownAll = showAllColumns(columns, prefs);
    expect(shownAll.hiddenColumns).toEqual([]);
    expect(shownAll.shownDefaultHiddenColumns).toEqual(['extra']);
    expect(shownAll.columnWidths).toEqual({ name: 320 });

    const reset = resetTablePreferences();
    expect(reset).toEqual(EMPTY_TABLE_PREFERENCES);

    const cleared = clearColumnWidth(prefs, 'name');
    expect(cleared.columnWidths).toEqual({});
  });

  it('merges multiple column widths atomically and clamps resized widths freely', () => {
    const updated = setColumnWidths(EMPTY_TABLE_PREFERENCES, {
      name: 260.4,
      key: 180.6,
      bad: 0
    });
    expect(updated.columnWidths).toEqual({ name: 260, key: 181 });
    expect(setColumnWidths(updated, { name: 260, key: 181 })).toBe(updated);

    expect(clampColumnWidth(20)).toBe(60);
    expect(clampColumnWidth(340.6)).toBe(341);
    expect(clampColumnWidth(2000)).toBe(1200);
  });

  it('computes continuous row numbers across pages', () => {
    expect(computeRowNumber(0)).toBe(1);
    expect(computeRowNumber(2, { current: 1, pageSize: 10 })).toBe(3);
    expect(computeRowNumber(0, { current: 2, pageSize: 10 })).toBe(11);
    expect(computeRowNumber(7, { current: 3, pageSize: 10 })).toBe(28);
  });
});
