import { Button, Checkbox } from 'antd';
import classNames from 'classnames';
import _ from 'lodash';
import React from 'react';
import AutoTooltip from '../../../../lib/components/auto-tooltip';
import IconFont from '../../../../lib/components/icon-font';
import { useIntl } from '../../../../lib/hooks/useIntl';
import { formatTableMessage } from '../preferences';

interface HeaderPrefixProps {
  expandable?: boolean | React.ReactNode;
  enableSelection?: boolean;
  showRowNumber?: boolean;
  rowNumberWidth?: number;
  onSelectAll?: (e: any) => void;
  onExpandAll?: (e: any) => void;
  expandAll?: boolean;
  indeterminate?: boolean;
  selectAll?: boolean;
  hasColumns?: boolean;
  disabled?: boolean;
  prefixWidth?: number;
}

const HeaderPrefix: React.FC<HeaderPrefixProps> = (props) => {
  const {
    hasColumns,
    expandable,
    enableSelection,
    showRowNumber,
    rowNumberWidth,
    onSelectAll,
    onExpandAll,
    indeterminate,
    selectAll,
    expandAll,
    disabled,
    prefixWidth
  } = props;

  const intl = useIntl();
  const hasControls = Boolean(expandable || enableSelection);

  if (!hasColumns || (!hasControls && !showRowNumber)) {
    return null;
  }

  // Fixed gutter shared with body/child rows; padding-left comes from the
  // `.header-row-prefix-wrapper` less rule (same token as the row prefix) when
  // expand/select controls are present.
  const wrapperStyle: React.CSSProperties = {
    width: prefixWidth,
    boxSizing: 'border-box',
    flex: '0 0 auto'
  };

  const handleToggleExpand = () => {
    onExpandAll?.(!expandAll);
  };

  const rowNumberTitle = formatTableMessage(
    intl,
    'common.table.rowNumber',
    'No.'
  );

  return (
    <div
      className={classNames('header-row-prefix-wrapper', {
        'flex-center': Boolean(expandable),
        'header-row-prefix-only-row-number': !hasControls && showRowNumber
      })}
      style={wrapperStyle}
    >
      {expandable && (
        <span style={{ marginRight: 5 }}>
          {_.isBoolean(expandable) ? (
            <Button
              type="text"
              size="small"
              onClick={handleToggleExpand}
              style={{ paddingInline: 6 }}
              aria-label={intl.formatMessage({
                id: expandAll
                  ? 'common.button.collapse'
                  : 'common.button.expand'
              })}
            >
              {expandAll ? (
                <IconFont
                  type="icon-collapse_all"
                  className="font-size-16"
                ></IconFont>
              ) : (
                <IconFont
                  type="icon-uncollapse_all"
                  className="font-size-16"
                ></IconFont>
              )}
            </Button>
          ) : (
            expandable
          )}
        </span>
      )}
      {enableSelection && (
        <span className="seal-table-prefix-checkbox">
          <Checkbox
            onChange={onSelectAll}
            indeterminate={indeterminate}
            checked={selectAll}
            disabled={disabled}
          ></Checkbox>
        </span>
      )}
      {showRowNumber && (
        <div
          className="table-header seal-table-row-number-header"
          style={{ width: rowNumberWidth }}
        >
          <AutoTooltip ghost>
            <span className="table-header-cell">{rowNumberTitle}</span>
          </AutoTooltip>
        </div>
      )}
    </div>
  );
};

export default HeaderPrefix;
