import { CaretDownOutlined, CaretUpOutlined } from '@ant-design/icons';
import classNames from 'classnames';
import React from 'react';
import AutoTooltip from '../../../../lib/components/auto-tooltip';
import { useIntl } from '../../../../lib/hooks/useIntl';
import { formatTableMessage } from '../preferences';
import '../styles/header.less';
import { type TableHeaderProps } from '../types';

const TableHeader: React.FC<TableHeaderProps> = (props) => {
  const {
    title,
    style,
    align,
    firstCell,
    lastCell,
    sortOrder,
    defaultSortOrder,
    onSort,
    sorterList,
    sorter = false,
    dataIndex,
    resizable = false,
    resizing = false,
    hasColumnSettings = false,
    onResizeStart,
    onResizeReset
  } = props;
  const intl = useIntl();

  const getNextSortOrder = (current: 'ascend' | 'descend' | null) => {
    switch (current) {
      case null:
        return 'ascend';
      case 'ascend':
        return 'descend';
      case 'descend':
        return null;
    }
  };

  const computeSortOrder = (
    currentSorterList: any,
    colKey: string,
    colSortOrder?: any,
    colDefaultSortOrder?: any
  ) => {
    if (!currentSorterList) return colSortOrder || colDefaultSortOrder || null;

    if (Array.isArray(currentSorterList)) {
      const item = currentSorterList.find(
        (i) => i.columnKey === colKey || i.field === colKey
      );
      return item?.order || null;
    }

    if (
      currentSorterList.columnKey === colKey ||
      currentSorterList.field === colKey
    ) {
      return currentSorterList.order;
    }

    return null;
  };

  const currentSortOrder = computeSortOrder(
    sorterList,
    dataIndex,
    sortOrder,
    defaultSortOrder
  );

  const handleOnSort = () => {
    const next = getNextSortOrder(currentSortOrder);
    onSort?.(
      {
        columnKey: dataIndex,
        field: dataIndex,
        order: next
      },
      sorter
    );
  };

  const resizeAriaLabel = formatTableMessage(
    intl,
    'common.table.resizeColumn',
    'Resize column'
  );

  return (
    <div
      style={style}
      className={classNames('table-header', {
        'table-header-left': align === 'left',
        'table-header-center': align === 'center',
        'table-header-right': align === 'right',
        'table-header-first': firstCell,
        'table-header-last': lastCell,
        'table-header-has-settings': lastCell && hasColumnSettings,
        'table-header-sorter': sorter,
        'table-header-resizable': resizable,
        'table-header-resizing': resizing
      })}
    >
      {sorter ? (
        <span className="sorter-header" onClick={handleOnSort}>
          <AutoTooltip ghost>
            <span className="table-header-cell">{title}</span>
          </AutoTooltip>
          <span className="sorter">
            <CaretUpOutlined
              className={classNames('sorter-up', {
                'sorter-active': currentSortOrder === 'ascend'
              })}
            ></CaretUpOutlined>
            <CaretDownOutlined
              className={classNames('sorter-down', {
                'sorter-active': currentSortOrder === 'descend'
              })}
            ></CaretDownOutlined>
          </span>
        </span>
      ) : (
        <AutoTooltip ghost>
          <span className="table-header-cell">{title}</span>
        </AutoTooltip>
      )}
      {resizable && (
        <div
          role="separator"
          aria-orientation="vertical"
          aria-label={resizeAriaLabel}
          className={classNames('seal-table-resize-handle', {
            'seal-table-resize-handle-active': resizing
          })}
          onPointerDown={(event) => onResizeStart?.(dataIndex, event)}
          onDoubleClick={(event) => {
            event.stopPropagation();
            onResizeReset?.(dataIndex);
          }}
          onClick={(event) => event.stopPropagation()}
        />
      )}
    </div>
  );
};

export default TableHeader;
