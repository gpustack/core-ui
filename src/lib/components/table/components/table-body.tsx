import { Empty, type PaginationProps } from 'antd';
import React from 'react';
import { computeRowNumber } from '../preferences';
import { type ColumnProps } from '../types';
import TableRow from './table-row';

interface TableBodyProps {
  dataSource: any[];
  columns: ColumnProps[];
  visibleColumnKeys?: Set<string>;
  gridTemplate?: string;
  prefixWidth?: number;
  showRowNumber?: boolean;
  rowNumberWidth?: number;
  pagination?: PaginationProps;
  rowKey: string;
  rowSelection?: any;
  expandable?: any;
  expandedRowKeys?: any;
  onExpand?: any;
  childParentKey?: any;
  pollingChildren?: any;
  watchChildren?: any;
  renderChildren?: any;
  loadChildren?: any;
  loadChildrenAPI?: any;
  onCell?: any;
  empty?: React.ReactNode;
  emptyMinHeight?: number | string;
}

const TableBody: React.FC<TableBodyProps> = ({
  dataSource,
  rowKey,
  rowSelection,
  expandable,
  expandedRowKeys,
  onExpand,
  childParentKey,
  pollingChildren,
  watchChildren,
  renderChildren,
  loadChildren,
  loadChildrenAPI,
  columns,
  visibleColumnKeys,
  gridTemplate,
  prefixWidth,
  showRowNumber,
  rowNumberWidth,
  pagination,
  onCell,
  empty,
  emptyMinHeight
}) => {
  if (!dataSource.length) {
    return (
      <div
        className="empty-wrapper"
        style={emptyMinHeight ? { minHeight: emptyMinHeight } : undefined}
      >
        {empty || <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />}
      </div>
    );
  }

  return (
    <div className="seal-table-content">
      {dataSource.map((item, index) => (
        <TableRow
          key={item[rowKey]}
          record={item}
          rowIndex={index}
          columns={columns}
          visibleColumnKeys={visibleColumnKeys}
          gridTemplate={gridTemplate}
          prefixWidth={prefixWidth}
          showRowNumber={showRowNumber}
          rowNumber={
            showRowNumber ? computeRowNumber(index, pagination) : undefined
          }
          rowNumberWidth={rowNumberWidth}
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
      ))}
    </div>
  );
};

export default TableBody;
