import { Button, Checkbox } from 'antd';
import classNames from 'classnames';
import _ from 'lodash';
import React, { useMemo } from 'react';
import styled from 'styled-components';
import IconFont from '../../../../lib/components/icon-font';
import { useIntl } from '../../../../lib/hooks/useIntl';

const ButtonWrapper = styled.div`
  width: 30px;
  margin-right: 5px;
  &.disable-expand {
    .ant-btn {
      display: none;
    }
  }
`;

interface RowPrefixProps {
  expandable?: boolean | React.ReactNode;
  enableSelection?: boolean;
  showRowNumber?: boolean;
  rowNumber?: number;
  rowNumberWidth?: number;
  expanded?: boolean;
  checked?: boolean;
  disableExpand?: boolean;
  prefixWidth?: number;
  handleRowExpand?: () => void;
  handleSelectChange?: (e: any) => void;
}

const RowPrefix: React.FC<RowPrefixProps> = (props) => {
  const {
    expandable,
    enableSelection,
    showRowNumber,
    rowNumber,
    rowNumberWidth,
    expanded,
    checked,
    disableExpand,
    prefixWidth,
    handleRowExpand,
    handleSelectChange
  } = props;
  const intl = useIntl();
  const expandLabel = intl.formatMessage({
    id: expanded ? 'common.button.collapse' : 'common.button.expand'
  });

  const isExpanded = useMemo(() => {
    return expanded;
  }, [expanded]);

  const hasControls = Boolean(expandable || enableSelection);
  if (!hasControls && !showRowNumber) {
    return null;
  }

  // Fixed gutter shared with the header prefix and expanded child rows.
  const wrapperStyle: React.CSSProperties = {
    width: prefixWidth,
    boxSizing: 'border-box',
    flex: '0 0 auto'
  };

  return (
    <div
      className={classNames('row-prefix-wrapper', {
        'row-prefix-only-row-number': !hasControls && showRowNumber
      })}
      style={wrapperStyle}
    >
      {expandable && (
        <ButtonWrapper
          className={classNames({ 'disable-expand': disableExpand })}
        >
          {_.isBoolean(expandable) ? (
            <Button
              type="text"
              size="small"
              onClick={handleRowExpand}
              disabled={!enableSelection && disableExpand}
              aria-label={expandLabel}
            >
              <IconFont
                type="icon-down"
                rotate={isExpanded ? 0 : -90}
                style={{ fontSize: '12px' }}
              ></IconFont>
            </Button>
          ) : (
            expandable
          )}
        </ButtonWrapper>
      )}
      {enableSelection && (
        <span className="seal-table-prefix-checkbox">
          <Checkbox onChange={handleSelectChange} checked={checked}></Checkbox>
        </span>
      )}
      {showRowNumber && (
        <div
          className="seal-table-row-number-cell"
          style={{ width: rowNumberWidth }}
        >
          {rowNumber}
        </div>
      )}
    </div>
  );
};

export default RowPrefix;
