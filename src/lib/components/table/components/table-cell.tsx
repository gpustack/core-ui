import classNames from 'classnames';
import React from 'react';
import styled from 'styled-components';
import { type ColumnProps } from '../types';
import CellContent from './cell-content';

const CellWrapper = styled.div`
  padding: var(--ant-table-cell-padding-block)
    var(--ant-table-cell-padding-inline);
  display: flex;
  align-items: center;
  justify-content: flex-start;
  min-height: var(--seal-table-row-min-height, 52px);
  word-break: break-word;
  min-width: 20px;
  overflow: hidden;
  color: var(--ant-color-text-secondary);
  font-variant-numeric: tabular-nums;

  &.cell-mono {
    font-family: var(
      --ant-font-family-code,
      ui-monospace,
      SFMono-Regular,
      Menlo,
      Monaco,
      Consolas,
      monospace
    );
  }

  &.left {
    justify-content: flex-start;
  }

  &.right {
    justify-content: flex-end;
  }

  &.center {
    justify-content: center;
  }
`;

const TableCell: React.FC<ColumnProps> = (props) => {
  const { dataIndex, render, align, editable, dataField, mono } = props;

  return (
    <CellWrapper
      className={classNames('cell', {
        left: align === 'left',
        center: align === 'center',
        right: align === 'right',
        'cell-mono': Boolean(mono)
      })}
    >
      <CellContent
        dataIndex={dataField || dataIndex}
        render={render}
        editable={editable}
      ></CellContent>
    </CellWrapper>
  );
};

export default TableCell;
