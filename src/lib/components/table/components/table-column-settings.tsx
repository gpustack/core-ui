import { SettingOutlined } from '@ant-design/icons';
import { Button, Checkbox, Col, Popover, Row, Tooltip } from 'antd';
import React, { useMemo, useState } from 'react';
import { useIntl } from '../../../hooks/useIntl';
import AutoTooltip from '../../auto-tooltip';
import OverlayScroller from '../../overlay-scroller';
import {
  formatTableMessage,
  isColumnHidden,
  isRowNumberVisible,
  ROW_NUMBER_COLUMN_KEY
} from '../preferences';
import {
  type ColumnProps,
  type TableColumnSettingsConfig,
  type TablePreferences
} from '../types';

export interface TableColumnSettingsProps {
  columns: ColumnProps[];
  prefs: TablePreferences;
  showRowNumberEnabled: boolean;
  config?: TableColumnSettingsConfig;
  onToggleColumn: (columnKey: string, visible: boolean) => void;
  onShowAll: () => void;
  onReset: () => void;
}

const TableColumnSettings: React.FC<TableColumnSettingsProps> = ({
  columns: rawColumns,
  prefs,
  showRowNumberEnabled,
  config,
  onToggleColumn,
  onShowAll,
  onReset
}) => {
  const intl = useIntl();
  const columns = useMemo(
    () => rawColumns.filter((col) => Boolean(col.dataIndex)),
    [rawColumns]
  );
  const [open, setOpen] = useState(false);
  const [tooltipOpen, setTooltipOpen] = useState(false);

  const handlePopoverOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    setTooltipOpen(false);
  };

  const handleTooltipOpenChange = (nextOpen: boolean) => {
    setTooltipOpen(open ? false : nextOpen);
  };

  const groups = config?.groups;
  const isGrouped = Boolean(groups && groups.length > 0);
  const useTwoColumns = isGrouped || columns.length >= 8;
  const panelWidth = config?.width ?? (useTwoColumns ? 380 : 240);
  const maxHeight = config?.maxHeight ?? 360;

  const titleText = formatTableMessage(
    intl,
    'common.table.columnSettings',
    'Column Settings'
  );
  const rowNumberText = formatTableMessage(
    intl,
    'common.table.rowNumber',
    'No.'
  );
  const resetText = formatTableMessage(
    intl,
    'common.button.resetdefault',
    'Reset to Default'
  );
  const allText = formatTableMessage(intl, 'common.checkbox.all', 'Select All');

  const visibleBusinessColumnCount = useMemo(
    () => columns.filter((col) => !isColumnHidden(col, prefs)).length,
    [columns, prefs]
  );

  const rowNumberChecked = isRowNumberVisible(showRowNumberEnabled, prefs);

  const columnMap = useMemo(() => {
    const map = new Map<string, ColumnProps>();
    columns.forEach((col) => {
      if (col.dataIndex) {
        map.set(col.dataIndex, col);
      }
    });
    return map;
  }, [columns]);

  const ungroupedColumns = useMemo(() => {
    if (!isGrouped || !groups) return [];
    const groupedKeys = new Set<string>();
    groups.forEach((group) => {
      group.columnKeys.forEach((key) => groupedKeys.add(key));
    });
    return columns.filter((col) => !groupedKeys.has(col.dataIndex));
  }, [columns, groups, isGrouped]);

  const renderCheckboxItem = (
    columnKey: string,
    label: React.ReactNode,
    checked: boolean,
    disabled: boolean
  ) => (
    <Col key={columnKey} span={useTwoColumns ? 12 : 24}>
      <div className="seal-table-settings-item">
        <Checkbox
          checked={checked}
          disabled={disabled}
          onChange={(e) => onToggleColumn(columnKey, e.target.checked)}
        >
          <span className="seal-table-settings-label">
            <AutoTooltip ghost minWidth={20}>
              <span>{label}</span>
            </AutoTooltip>
          </span>
        </Checkbox>
      </div>
    </Col>
  );

  const renderColumnCheckbox = (col: ColumnProps) => {
    const checked = !isColumnHidden(col, prefs);
    const disabled =
      col.hideable === false || (checked && visibleBusinessColumnCount <= 1);
    const label = col.settingTitle ?? col.title;
    return renderCheckboxItem(col.dataIndex, label, checked, disabled);
  };

  const content = (
    <div
      className="seal-table-settings-popover"
      onClick={(e) => e.stopPropagation()}
    >
      {!isGrouped && (
        <div className="seal-table-settings-title">{titleText}</div>
      )}
      <OverlayScroller
        maxHeight={maxHeight}
        styles={{ wrapper: { paddingInlineStart: 0 } }}
      >
        {isGrouped && groups ? (
          <div className="seal-table-settings-groups">
            {showRowNumberEnabled && (
              <Row gutter={[8, 0]}>
                {renderCheckboxItem(
                  ROW_NUMBER_COLUMN_KEY,
                  rowNumberText,
                  rowNumberChecked,
                  false
                )}
              </Row>
            )}
            {groups.map((group, index) => {
              const groupCols = group.columnKeys
                .map((key) => columnMap.get(key))
                .filter((col): col is ColumnProps => Boolean(col));
              if (!groupCols.length) return null;
              return (
                <div key={index} className="seal-table-settings-group">
                  <div className="seal-table-settings-group-title">
                    {group.title}
                  </div>
                  <Row gutter={[8, 0]}>
                    {groupCols.map((col) => renderColumnCheckbox(col))}
                  </Row>
                </div>
              );
            })}
            {ungroupedColumns.length > 0 && (
              <div className="seal-table-settings-group">
                <Row gutter={[8, 0]}>
                  {ungroupedColumns.map((col) => renderColumnCheckbox(col))}
                </Row>
              </div>
            )}
          </div>
        ) : (
          <Row gutter={[8, 0]}>
            {showRowNumberEnabled &&
              renderCheckboxItem(
                ROW_NUMBER_COLUMN_KEY,
                rowNumberText,
                rowNumberChecked,
                false
              )}
            {columns.map((col) => renderColumnCheckbox(col))}
          </Row>
        )}
      </OverlayScroller>
      <div className="seal-table-settings-footer">
        <Button size="small" onClick={onReset}>
          {resetText}
        </Button>
        <Button size="small" type="link" onClick={onShowAll}>
          {allText}
        </Button>
      </div>
    </div>
  );

  return (
    <Popover
      open={open}
      onOpenChange={handlePopoverOpenChange}
      trigger="click"
      arrow={false}
      placement="bottomRight"
      content={content}
      styles={{ root: { width: panelWidth } }}
    >
      <Tooltip
        title={titleText}
        trigger="hover"
        open={open ? false : tooltipOpen}
        onOpenChange={handleTooltipOpenChange}
      >
        <Button
          type="text"
          size="small"
          className="seal-table-settings-trigger"
          icon={<SettingOutlined />}
          aria-label={titleText}
          onClick={(e) => {
            e.stopPropagation();
            setTooltipOpen(false);
          }}
        />
      </Tooltip>
    </Popover>
  );
};

export default TableColumnSettings;
