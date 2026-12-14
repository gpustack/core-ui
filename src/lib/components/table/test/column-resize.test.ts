import { describe, expect, it } from 'vitest';
import {
  clampColumnWidth,
  snapshotColumnWidths
} from '../hooks/use-column-resize';
import { type ColumnProps } from '../types';

const columns = [
  { title: 'Name', dataIndex: 'name', minWidth: 160, span: 5 },
  { title: 'Provider', dataIndex: 'config.type', minWidth: 160, span: 4 },
  { title: 'Models', dataIndex: 'models', minWidth: 200, span: 3 },
  {
    title: 'Operations',
    dataIndex: 'operations',
    width: 150,
    resizable: false
  }
] as ColumnProps[];

describe('snapshotColumnWidths', () => {
  it('snapshots resizable columns and skips non-resizable columns', () => {
    const result = snapshotColumnWidths(columns, {}, [320.6, 280.2, 240, 150]);

    expect(result).toEqual({
      name: 321,
      'config.type': 280,
      models: 240
    });
    expect('operations' in result).toBe(false);
  });

  it('clamps oversized and undersized measured widths to safe bounds', () => {
    const result = snapshotColumnWidths(columns, {}, [
      1650,
      20,
      undefined,
      150
    ]);

    expect(result).toEqual({
      name: clampColumnWidth(1650),
      'config.type': clampColumnWidth(20),
      models: 200
    });
  });

  it('preserves existing saved widths without overwriting them', () => {
    const result = snapshotColumnWidths(
      columns,
      { name: 420 },
      [900, 300, 250, 150]
    );

    expect(result).toEqual({
      name: 420,
      'config.type': 300,
      models: 250
    });
  });
});
