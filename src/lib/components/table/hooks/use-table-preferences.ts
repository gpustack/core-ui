import { useEffect, useMemo, useRef, useState } from 'react';
import { useCoreUIContext } from '../../../hooks';
import {
  clearColumnWidth,
  EMPTY_TABLE_PREFERENCES,
  getTablePrefsStorageKey,
  getVisibleColumns,
  isRowNumberVisible,
  parseTablePreferences,
  resetTablePreferences,
  setColumnVisibility,
  setColumnWidth,
  setColumnWidths,
  showAllColumns
} from '../preferences';
import { type ColumnProps, type TablePreferences } from '../types';

interface UseTablePreferencesOptions {
  tableName?: string;
  columns: ColumnProps[];
  showRowNumberEnabled: boolean;
  columnSettingsEnabled: boolean;
  resizableEnabled: boolean;
}

const useTablePreferences = ({
  tableName,
  columns,
  showRowNumberEnabled,
  columnSettingsEnabled,
  resizableEnabled
}: UseTablePreferencesOptions) => {
  const { localStore } = useCoreUIContext();
  const [prefs, setPrefs] = useState<TablePreferences>(EMPTY_TABLE_PREFERENCES);
  // Prevent a stale async read from overwriting an interaction made before
  // localStore resolved.
  const dirtyRef = useRef(false);

  useEffect(() => {
    dirtyRef.current = false;
    if (!tableName || !localStore?.readState) {
      setPrefs(EMPTY_TABLE_PREFERENCES);
      return;
    }

    let cancelled = false;
    const storageKey = getTablePrefsStorageKey(tableName);

    const load = async () => {
      try {
        const stored = await localStore.readState(storageKey);
        if (!cancelled && !dirtyRef.current) {
          setPrefs(parseTablePreferences(stored));
        }
      } catch {
        if (!cancelled && !dirtyRef.current) {
          setPrefs(EMPTY_TABLE_PREFERENCES);
        }
      }
    };

    load();

    return () => {
      cancelled = true;
    };
  }, [tableName, localStore]);

  const persist = (nextPrefs: TablePreferences) => {
    dirtyRef.current = true;
    setPrefs(nextPrefs);
    if (tableName && localStore?.writeState) {
      localStore.writeState(getTablePrefsStorageKey(tableName), nextPrefs);
    }
  };

  const visibleColumns = useMemo(
    () => (columnSettingsEnabled ? getVisibleColumns(columns, prefs) : columns),
    [columnSettingsEnabled, columns, prefs]
  );

  const visibleColumnKeys = useMemo(
    () => new Set(visibleColumns.map((col) => col.dataIndex)),
    [visibleColumns]
  );

  const rowNumberVisible = isRowNumberVisible(showRowNumberEnabled, prefs);

  const effectiveColumnWidths = useMemo(() => {
    if (!resizableEnabled) return {};
    return prefs.columnWidths;
  }, [resizableEnabled, prefs.columnWidths]);

  const handleToggleColumn = (columnKey: string, visible: boolean) => {
    const next = setColumnVisibility(columns, prefs, columnKey, visible);
    if (next !== prefs) {
      persist(next);
    }
  };

  const handleShowAll = () => {
    persist(showAllColumns(columns, prefs));
  };

  const handleReset = () => {
    persist(resetTablePreferences());
  };

  const handleCommitColumnWidth = (dataIndex: string, width: number) => {
    const next = setColumnWidth(prefs, dataIndex, width);
    if (next !== prefs) {
      persist(next);
    }
  };

  const handleCommitColumnWidths = (widths: Record<string, number>) => {
    const next = setColumnWidths(prefs, widths);
    if (next !== prefs) {
      persist(next);
    }
  };

  const handleResetColumnWidth = (dataIndex: string) => {
    const next = clearColumnWidth(prefs, dataIndex);
    if (next !== prefs) {
      persist(next);
    }
  };

  return {
    prefs,
    visibleColumns,
    visibleColumnKeys,
    rowNumberVisible,
    columnWidths: effectiveColumnWidths,
    handleToggleColumn,
    handleShowAll,
    handleReset,
    handleCommitColumnWidth,
    handleCommitColumnWidths,
    handleResetColumnWidth
  };
};

export default useTablePreferences;
