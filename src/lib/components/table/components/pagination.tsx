import { Pagination, type PaginationProps } from 'antd';
import classNames from 'classnames';
import React, { useMemo } from 'react';
import { useIntl } from '../../../hooks/useIntl';
import { isPaginationHidden } from '../hooks/use-sticky-pagination';
import '../styles/pagination.less';

export interface TablePaginationProps extends PaginationProps {
  /**
   * Removes vertical margin and spans full width (`pagination-wrapper-sticky`),
   * matching sticky page footers and drawer footers.
   */
  sticky?: boolean;
}

const TablePagination: React.FC<TablePaginationProps> = (props) => {
  const { sticky = false, className, style, ...paginationProps } = props;
  const intl = useIntl();

  const defaultShowTotal = useMemo<PaginationProps['showTotal']>(
    () => (total) => {
      const formatted = total.toLocaleString();
      try {
        const message = intl.formatMessage(
          { id: 'common.table.total' },
          { total: formatted }
        );
        if (message && message !== 'common.table.total') {
          return message;
        }
      } catch {
        // Fall back when host locale does not define `common.table.total`.
      }
      return intl.locale?.toLowerCase().startsWith('zh')
        ? `共 ${formatted} 条`
        : `Total ${formatted}`;
    },
    [intl]
  );

  if (isPaginationHidden(paginationProps)) {
    return null;
  }

  const showTotal =
    'showTotal' in paginationProps
      ? paginationProps.showTotal
      : defaultShowTotal;

  return (
    <div
      className={classNames(
        'pagination-wrapper',
        {
          'pagination-wrapper-sticky': sticky
        },
        className
      )}
      style={style}
    >
      <Pagination {...paginationProps} showTotal={showTotal} />
    </div>
  );
};

export default TablePagination;
