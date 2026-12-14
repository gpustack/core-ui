import { describe, expect, it } from 'vitest';
import { buildGridTemplate } from '../grid-template';
import { type ColumnProps } from '../types';

const columns = [
  { title: 'Name', dataIndex: 'name', width: 200 },
  { title: 'Type', dataIndex: 'type', minWidth: 160 },
  { title: 'Note', dataIndex: 'note', span: 2 },
  { title: 'Size', dataIndex: 'size', minWidth: 80, maxWidth: 120 }
] as ColumnProps[];

describe('buildGridTemplate', () => {
  it('maps width to a fixed track and span to an fr track', () => {
    expect(buildGridTemplate(columns)).toBe(
      '200px minmax(160px, 1fr) minmax(0, 2fr) minmax(80px, 120px)'
    );
  });

  it('defaults an unspecified span to 1fr and an unspecified minWidth to 0', () => {
    expect(
      buildGridTemplate([{ title: 'Note', dataIndex: 'note' }] as ColumnProps[])
    ).toBe('minmax(0, 1fr)');
  });

  it('drops both the minWidth floors and the maxWidth caps while the body is empty', () => {
    expect(buildGridTemplate(columns, { hasRows: false })).toBe(
      '200px minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1fr)'
    );
  });

  it('keeps the floors once there are rows', () => {
    expect(buildGridTemplate(columns, { hasRows: true })).toBe(
      buildGridTemplate(columns)
    );
  });

  it('handles no columns at all', () => {
    expect(buildGridTemplate()).toBe('');
    expect(buildGridTemplate([], { hasRows: false })).toBe('');
  });

  it('applies user-resized column widths when rows are present and drops them while empty', () => {
    expect(
      buildGridTemplate(columns, {
        hasRows: true,
        columnWidths: { type: 260, note: 320.4 }
      })
    ).toBe('200px 260px 320px minmax(80px, 120px)');

    expect(
      buildGridTemplate(columns, {
        hasRows: false,
        columnWidths: { name: 1200, type: 1200, note: 800 }
      })
    ).toBe('200px minmax(0, 1fr) minmax(0, 2fr) minmax(0, 1fr)');
  });

  it('ignores cached columnWidths for non-resizable columns', () => {
    const withFixedActions = [
      ...columns,
      {
        title: 'Operations',
        dataIndex: 'operations',
        width: 150,
        resizable: false
      }
    ] as ColumnProps[];

    expect(
      buildGridTemplate(withFixedActions, {
        hasRows: true,
        columnWidths: { operations: 110, type: 260 }
      })
    ).toBe('200px 260px minmax(0, 2fr) minmax(80px, 120px) 150px');
  });
});
