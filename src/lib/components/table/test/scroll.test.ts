import { describe, expect, it } from 'vitest';
import { resolveScroll } from '../scroll';
import { type ColumnProps } from '../types';

const columns = [
  { title: 'Name', dataIndex: 'name', span: 1, width: 200 },
  { title: 'Type', dataIndex: 'type', span: 1, minWidth: 160 },
  { title: 'Note', dataIndex: 'note', span: 2 }
] as ColumnProps[];

describe('resolveScroll', () => {
  it('stays inert without a scroll prop', () => {
    expect(resolveScroll(undefined, { columns, prefixWidth: 40 })).toEqual({
      hasX: false,
      hasY: false
    });
    expect(resolveScroll({})).toEqual({ hasX: false, hasY: false });
  });

  it('turns a numeric x into a px min-width', () => {
    expect(resolveScroll({ x: 1200 })).toEqual({
      hasX: true,
      hasY: false,
      style: { '--seal-table-scroll-x': '1200px' }
    });
  });

  it('passes a string x through untouched', () => {
    expect(resolveScroll({ x: 'max-content' }).style).toEqual({
      '--seal-table-scroll-x': 'max-content'
    });
  });

  it('derives x === true from the columns own floors plus the prefix gutter', () => {
    expect(
      resolveScroll({ x: true }, { columns, prefixWidth: 40 }).style
    ).toEqual({ '--seal-table-scroll-x': '400px' });
  });

  it('derives nothing from x === true when every column is elastic', () => {
    expect(
      resolveScroll(
        { x: true },
        {
          columns: [
            { title: 'Note', dataIndex: 'note', span: 1 }
          ] as ColumnProps[]
        }
      ).style
    ).toEqual({ '--seal-table-scroll-x': '0px' });
  });

  it('turns the x axis off while the body is empty', () => {
    expect(
      resolveScroll({ x: true }, { columns, prefixWidth: 40, hasRows: false })
    ).toEqual({ hasX: false, hasY: false });
    expect(resolveScroll({ x: 1200 }, { hasRows: false })).toEqual({
      hasX: false,
      hasY: false
    });
  });

  it('still caps the height of an empty body', () => {
    expect(
      resolveScroll({ x: true, y: 400 }, { columns, hasRows: false })
    ).toEqual({
      hasX: false,
      hasY: true,
      style: { maxHeight: 'calc(400px + var(--seal-table-header-height))' }
    });
  });

  it('keeps x when rows are present, explicitly or by default', () => {
    expect(resolveScroll({ x: 1200 }, { hasRows: true }).hasX).toBe(true);
    expect(resolveScroll({ x: 1200 }).hasX).toBe(true);
  });

  it('caps the body with y and adds the header height back', () => {
    expect(resolveScroll({ y: 400 }).style).toEqual({
      maxHeight: 'calc(400px + var(--seal-table-header-height))'
    });
    expect(resolveScroll({ y: 'calc(100vh - 300px)' }).style).toEqual({
      maxHeight: 'calc(calc(100vh - 300px) + var(--seal-table-header-height))'
    });
  });

  it('supports both axes at once', () => {
    expect(resolveScroll({ x: 1200, y: 400 })).toEqual({
      hasX: true,
      hasY: true,
      style: {
        '--seal-table-scroll-x': '1200px',
        maxHeight: 'calc(400px + var(--seal-table-header-height))'
      }
    });
  });

  it('enables horizontal scroll automatically for resizable tables and respects resized column widths', () => {
    expect(
      resolveScroll(undefined, {
        columns,
        prefixWidth: 40,
        hasRows: true,
        resizable: true
      })
    ).toEqual({
      hasX: true,
      hasY: false,
      style: { '--seal-table-scroll-x': '400px' }
    });

    // With custom resized width, elastic neighbors keep an 80px floor.
    expect(
      resolveScroll(undefined, {
        columns,
        prefixWidth: 40,
        hasRows: true,
        resizable: true,
        columnWidths: { name: 500 }
      }).style
    ).toEqual({
      '--seal-table-scroll-x': '780px'
    });

    // Keeps x off when empty even if cached columnWidths or scroll.x exist.
    expect(
      resolveScroll(undefined, {
        columns,
        prefixWidth: 40,
        hasRows: false,
        resizable: true
      })
    ).toEqual({ hasX: false, hasY: false });

    expect(
      resolveScroll(
        { x: true },
        {
          columns,
          prefixWidth: 40,
          hasRows: false,
          resizable: true,
          columnWidths: { name: 1200, type: 1200 }
        }
      )
    ).toEqual({ hasX: false, hasY: false });

    expect(
      resolveScroll(undefined, {
        columns,
        prefixWidth: 40,
        hasRows: false,
        resizable: true,
        isResizing: true,
        columnWidths: { name: 500 }
      })
    ).toEqual({ hasX: false, hasY: false });
  });

  it('ignores cached widths for hidden or non-resizable columns when resolving custom widths', () => {
    const withFixedActions = [
      ...columns,
      {
        title: 'Operations',
        dataIndex: 'operations',
        width: 150,
        resizable: false
      }
    ] as ColumnProps[];

    // Only a hidden column ("hidden_col") and a non-resizable column have cached widths:
    // elastic "note" should NOT get the 80px custom-width floor, and operations keeps 150px.
    expect(
      resolveScroll(
        { x: true },
        {
          columns: withFixedActions,
          prefixWidth: 40,
          hasRows: true,
          columnWidths: { hidden_col: 900, operations: 110 }
        }
      )
    ).toEqual({
      hasX: true,
      hasY: false,
      style: { '--seal-table-scroll-x': '550px' }
    });

    // Without scroll.x or resizable, cached widths solely on hidden columns do not enable scroll-x.
    expect(
      resolveScroll(undefined, {
        columns: withFixedActions,
        prefixWidth: 40,
        hasRows: true,
        columnWidths: { hidden_col: 900, operations: 110 }
      })
    ).toEqual({ hasX: false, hasY: false });
  });
});
