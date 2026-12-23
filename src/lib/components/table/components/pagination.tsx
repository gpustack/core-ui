import { Pagination, type PaginationProps } from 'antd';
import { useMemo } from 'react';
import { useIntl } from '../../../hooks/useIntl';

const PaginationComponent: React.FC<PaginationProps> = (props) => {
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

  const showTotal = 'showTotal' in props ? props.showTotal : defaultShowTotal;

  return <Pagination {...props} showTotal={showTotal} />;
};

export default PaginationComponent;
