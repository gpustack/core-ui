import { Spin, theme, type PaginationProps } from 'antd';
import classNames from 'classnames';
import _ from 'lodash';
import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Header from './components/header';
import HeaderPrefix from './components/header-prefix';
import TablePagination from './components/pagination';
import RowChildren from './components/row-children';
import TableBody from './components/table-body';
import TableColumnSettings from './components/table-column-settings';
import { buildGridTemplate } from './grid-template';
import useColumnResize from './hooks/use-column-resize';
import { useStickyPagination } from './hooks/use-sticky-pagination';
import useTablePreferences from './hooks/use-table-preferences';
import { computeRowNumber } from './preferences';
import { resolveScroll } from './scroll';
import './styles/index.less';
import {
  type ColumnProps,
  type TableColumnSettingsConfig,
  type TableProps
} from './types';
import useSorter from './use-sorter';

// Fixed control widths reserved inside the row prefix gutter. Kept as
// constants so the header prefix, row prefix and any expanded child row all
// derive the SAME gutter width and therefore align by construction.
const PREFIX_EXPAND_WIDTH = 35; // expand toggle button (30) + margin (5)
const PREFIX_SELECT_WIDTH = 24; // selection checkbox slot
const PREFIX_ROW_NUMBER_WIDTH = 56;
const PREFIX_ROW_NUMBER_WIDE_WIDTH = 68;

const Table: React.FC<TableProps & { pagination?: PaginationProps }> = (
  props
) => {
  const {
    columns,
    children,
    rowKey,
    childParentKey,
    onExpand,
    onExpandAll,
    onTableSort,
    onCell,
    expandedRowKeys,
    loading,
    loadend,
    expandable,
    pollingChildren,
    watchChildren,
    rowSelection,
    pagination,
    empty,
    emptyMinHeight,
    sortDirections,
    showSorterTooltip,
    scroll,
    renderChildren,
    loadChildren,
    loadChildrenAPI,
    tableName,
    resizable,
    columnSettings,
    showRowNumber,
    stickyPagination = true
  } = props;

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isScrolledX, setIsScrolledX] = useState(false);
  const { hidden: paginationHidden, portalTarget: paginationPortalTarget } =
    useStickyPagination({
      containerRef,
      enabled: stickyPagination,
      pagination
    });
  const { handleOnTableSort, sorterList } = useSorter({
    onTableSort,
    columns
  });
  const { token } = theme.useToken();

  const parsedColumns = useMemo(() => {
    const raw = columns
      ? columns
      : React.Children.toArray(children)
          .filter(React.isValidElement)
          .map((child) => {
            const column = child as React.ReactElement<ColumnProps>;
            const { title, dataIndex, key, render, ...restProps } =
              column.props;

            return {
              title,
              dataIndex,
              key: key || dataIndex,
              render,
              ...restProps
            };
          });
    return raw.filter((col) => !col.hidden);
  }, [columns, children]);

  const defaultEnhanced = Boolean(tableName);
  const resizableEnabled = resizable ?? defaultEnhanced;
  const showRowNumberEnabled = showRowNumber ?? defaultEnhanced;
  const columnSettingsConfig: TableColumnSettingsConfig | undefined =
    typeof columnSettings === 'object' ? columnSettings : undefined;
  const columnSettingsEnabled =
    typeof columnSettings === 'boolean'
      ? columnSettings
      : (columnSettingsConfig?.enabled ?? defaultEnhanced);

  const {
    prefs,
    visibleColumns,
    visibleColumnKeys,
    rowNumberVisible,
    columnWidths,
    handleToggleColumn,
    handleShowAll,
    handleReset,
    handleCommitColumnWidths,
    handleResetColumnWidth
  } = useTablePreferences({
    tableName,
    columns: parsedColumns,
    showRowNumberEnabled,
    columnSettingsEnabled,
    resizableEnabled
  });

  // An empty body resolves its layout differently: with no cells to keep
  // readable and none for the header to align against, the columns' `minWidth`
  // floors, `maxWidth` caps, and resized px widths are dropped and the x axis
  // is turned off. See `buildGridTemplate` / `resolveScroll`.
  const hasRows = !!props.dataSource?.length;

  const maxRowNumber = rowNumberVisible
    ? computeRowNumber(
        Math.max((props.dataSource?.length ?? 1) - 1, 0),
        pagination
      )
    : 0;
  const rowNumberWidth =
    maxRowNumber >= 1000
      ? PREFIX_ROW_NUMBER_WIDE_WIDTH
      : PREFIX_ROW_NUMBER_WIDTH;

  // Fixed width of the left prefix gutter (expand toggle + selection checkbox
  // + optional row number column). Shared by header prefix, every row prefix
  // and expanded child rows so their business column tracks align by construction.
  const prefixWidth = (() => {
    const hasExpand = !!expandable;
    const hasSelect = !!rowSelection?.enableSelection;
    const hasControls = hasExpand || hasSelect;
    if (!hasControls && !rowNumberVisible) return 0;
    const paddingInline = token.Table?.cellPaddingInline ?? 16;
    return (
      (hasControls ? paddingInline : 0) +
      (hasExpand ? PREFIX_EXPAND_WIDTH : 0) +
      (hasSelect ? PREFIX_SELECT_WIDTH : 0) +
      (rowNumberVisible ? rowNumberWidth : 0)
    );
  })();

  // Shared column template for header, body, and expanded child rows.
  const gridTemplate = useMemo(
    () =>
      buildGridTemplate(visibleColumns, {
        hasRows,
        columnWidths
      }),
    [visibleColumns, hasRows, columnWidths]
  );

  const activeResizable = resizableEnabled && hasRows;

  const { resizingColumn, previewRef, handleResizeStart } = useColumnResize({
    containerRef,
    columns: visibleColumns,
    columnWidths,
    prefixWidth,
    hasRows,
    scroll,
    resizable: activeResizable,
    onCommitWidths: handleCommitColumnWidths
  });

  // Scroll flags + sizes for `.seal-table-container`, which is the ONE scroll
  // viewport wrapping both the header row and the body rows.
  const scrollState = resolveScroll(scroll, {
    columns: visibleColumns,
    prefixWidth,
    hasRows,
    columnWidths,
    resizable: activeResizable,
    isResizing: Boolean(resizingColumn)
  });

  const expandAll = (() => {
    const data = props.dataSource;
    const keys = expandedRowKeys;

    if (!keys?.length || !data?.length) return false;

    const keySet = new Set(keys);

    for (let i = 0; i < data.length; i++) {
      const key = data[i][rowKey];
      if (!keySet.has(key)) return false;
    }

    return true;
  })();

  const selectState = useMemo(() => {
    const selectedRowKeys = rowSelection?.selectedRowKeys || [];
    const selectedKeys = new Set(selectedRowKeys);
    const allRowKeys = props.dataSource.map((record) => record[rowKey]);
    if (!selectedRowKeys?.length) {
      return {
        selectAll: false,
        indeterminate: false
      };
    }
    if (allRowKeys.every((key) => selectedKeys.has(key))) {
      return {
        selectAll: true,
        indeterminate: false
      };
    }
    return {
      selectAll: false,
      indeterminate: true
    };
  }, [rowSelection?.selectedRowKeys, props.dataSource, rowKey]);

  const selectAllRows = () => {
    const allKeys = new Set([
      ...props.dataSource.map((record) => record[rowKey]),
      ...(rowSelection?.selectedRowKeys || [])
    ]);
    const allDatas = _.uniqBy(
      [...props.dataSource, ...(rowSelection?.selectedRows || [])],
      (record: any) => record[rowKey]
    );

    rowSelection?.onChange([...allKeys], allDatas);
  };

  const deselectAllRows = () => {
    const currentKeys = props.dataSource.map((record) => record[rowKey]);
    rowSelection?.removeSelectedKeys?.(currentKeys);
  };

  const handleSelectAllChange = (e: any) => {
    if (e.target.checked) {
      selectAllRows();
    } else {
      deselectAllRows();
    }
  };

  const handleExpandAll = (value: boolean) => {
    onExpandAll?.(value);
  };

  const handlePageChange = (page: number, pageSize: number) => {
    pagination?.onChange?.(page, pageSize);
  };

  const handlePageSizeChange = (current: number, size: number) => {
    pagination?.onShowSizeChange?.(current, size);
  };

  // Expose the antd Table theme tokens as CSS variables so the less files can
  // consume them via `var(--ant-table-*)`. Inline (not a styled wrapper)
  // because the values are resolved from the runtime theme token.
  const tableToken: any = token.Table ?? {};
  const wrapperStyle = {
    width: '100%',
    '--ant-table-cell-padding-inline': `${tableToken.cellPaddingInline}px`,
    '--ant-table-cell-padding-block': `${tableToken.cellPaddingBlock}px`,
    '--ant-table-header-border-radius': `${tableToken.headerBorderRadius}px`,
    '--ant-table-header-split-color': tableToken.headerSplitColor,
    '--ant-table-row-selected-bg': tableToken.rowSelectedBg,
    '--ant-table-row-selected-hover-bg': tableToken.rowSelectedHoverBg,
    '--ant-table-row-hover-bg': tableToken.rowHoverBg,
    '--ant-table-header-icon-color': token.colorTextQuaternary,
    '--ant-table-header-icon-hover-color': token.colorTextSecondary
  } as React.CSSProperties;

  const activePreview = resizingColumn ? previewRef.current : null;
  const containerStyle = (() => {
    const base: Record<string, any> = {
      ...(scrollState.style || {})
    };
    if (activePreview?.scrollX) {
      base['--seal-table-scroll-x'] = activePreview.scrollX;
    }
    const effectiveGridTemplate = activePreview?.gridTemplate || gridTemplate;
    if (effectiveGridTemplate) {
      base['--seal-table-grid-template'] = effectiveGridTemplate;
    }
    return Object.keys(base).length > 0
      ? (base as React.CSSProperties)
      : undefined;
  })();

  const showSettingsAnchor = columnSettingsEnabled && parsedColumns.length > 0;

  const headerAndBody = (
    <>
      <div className="header-row-wrapper">
        <HeaderPrefix
          prefixWidth={prefixWidth}
          selectAll={selectState.selectAll}
          indeterminate={selectState.indeterminate}
          onSelectAll={handleSelectAllChange}
          onExpandAll={handleExpandAll}
          expandAll={expandAll}
          expandable={expandable}
          enableSelection={rowSelection?.enableSelection}
          showRowNumber={rowNumberVisible}
          rowNumberWidth={rowNumberWidth}
          disabled={!props.dataSource?.length}
          hasColumns={visibleColumns.length > 0}
        ></HeaderPrefix>
        <Header
          onSort={handleOnTableSort}
          columns={visibleColumns}
          gridTemplate={gridTemplate}
          sortDirections={sortDirections}
          sorterList={sorterList}
          showSorterTooltip={showSorterTooltip}
          resizable={activeResizable}
          resizingColumn={resizingColumn}
          hasColumnSettings={showSettingsAnchor}
          onResizeStart={handleResizeStart}
          onResizeReset={handleResetColumnWidth}
        ></Header>
        {showSettingsAnchor && (
          <div className="header-row-settings-anchor">
            <TableColumnSettings
              columns={parsedColumns}
              prefs={prefs}
              showRowNumberEnabled={showRowNumberEnabled}
              config={columnSettingsConfig}
              onToggleColumn={handleToggleColumn}
              onShowAll={handleShowAll}
              onReset={handleReset}
            />
          </div>
        )}
      </div>
      <Spin spinning={loading} size="middle">
        <TableBody
          empty={empty}
          emptyMinHeight={emptyMinHeight}
          dataSource={props.dataSource}
          columns={visibleColumns}
          visibleColumnKeys={visibleColumnKeys}
          gridTemplate={gridTemplate}
          prefixWidth={prefixWidth}
          showRowNumber={rowNumberVisible}
          rowNumberWidth={rowNumberWidth}
          pagination={pagination}
          rowSelection={rowSelection}
          expandable={expandable}
          rowKey={rowKey}
          childParentKey={childParentKey}
          pollingChildren={pollingChildren}
          watchChildren={watchChildren}
          renderChildren={renderChildren}
          loadChildren={loadChildren}
          loadChildrenAPI={loadChildrenAPI}
          onCell={onCell}
          onExpand={onExpand}
          expandedRowKeys={expandedRowKeys}
        />
      </Spin>
    </>
  );

  const handleContainerScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const nextScrolled = event.currentTarget.scrollLeft > 0;
    if (nextScrolled !== isScrolledX) {
      setIsScrolledX(nextScrolled);
    }
  };

  const paginationNode =
    pagination && !paginationHidden ? (
      <div
        className={classNames('pagination-wrapper', {
          'pagination-wrapper-sticky': Boolean(paginationPortalTarget)
        })}
      >
        <TablePagination
          {...pagination}
          onChange={handlePageChange}
          onShowSizeChange={handlePageSizeChange}
        ></TablePagination>
      </div>
    ) : null;

  return (
    <div style={wrapperStyle}>
      <div
        ref={containerRef}
        className={classNames('seal-table-container', {
          'seal-table-scroll-x': scrollState.hasX,
          'seal-table-scrolled-x': scrollState.hasX && isScrolledX,
          'seal-table-scroll-y': scrollState.hasY,
          'seal-table-resizing': Boolean(resizingColumn)
        })}
        style={containerStyle}
        onScroll={scrollState.hasX ? handleContainerScroll : undefined}
      >
        {scrollState.hasX || resizableEnabled ? (
          <div className="seal-table-scroll-content">{headerAndBody}</div>
        ) : (
          headerAndBody
        )}
      </div>
      {paginationNode &&
        (paginationPortalTarget
          ? createPortal(paginationNode, paginationPortalTarget)
          : paginationNode)}
    </div>
  );
};

(Table as any).RowChildren = RowChildren;

export default Table;
