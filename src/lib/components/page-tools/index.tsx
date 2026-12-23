import {
  CloseCircleFilled,
  DeleteOutlined,
  DownOutlined,
  PlusOutlined,
  SearchOutlined,
  SyncOutlined
} from '@ant-design/icons';
import type { ButtonProps, InputProps, SelectProps, SpaceProps } from 'antd';
import { Button, ConfigProvider, Input, Space } from 'antd';
import classNames from 'classnames';
import React, { useMemo } from 'react';
import DropDownActions from '../../../lib/components/drop-down-actions';
import { useIntl } from '../../../lib/hooks/useIntl';
import BaseSelect from '../form/base/select';
import IconFont from '../icon-font';
import filtersButtonCss from './filters-button.module.less';
import pageToolsCss from './index.module.less';

export type PageToolsSemanticName = 'root' | 'left' | 'right';
export type PageToolsClassNames = Partial<
  Record<PageToolsSemanticName, string>
>;
export type PageToolsStyles = Partial<
  Record<PageToolsSemanticName, React.CSSProperties>
>;

export type PageToolsProps = {
  left?: React.ReactNode;
  right?: React.ReactNode;
  marginBottom?: number;
  marginTop?: number;
  style?: React.CSSProperties;
  /** Optional semantic slots; defaults preserve existing layouts. */
  classNames?: PageToolsClassNames;
  styles?: PageToolsStyles;
};

export const FiltersButton = ({
  onClick,
  onClear,
  count
}: {
  onClick: () => void;
  onClear: () => void;
  count?: number;
}) => {
  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    onClear();
  };
  const intl = useIntl();

  return (
    <div className={filtersButtonCss.buttonWrapper}>
      <Button
        onClick={onClick}
        style={{
          color: 'var(--ant-color-text-tertiary)'
        }}
        icon={
          <IconFont type="icon-filter-list" style={{ fontSize: 14 }}></IconFont>
        }
      >
        <span className={filtersButtonCss.wrapper}>
          <span>{intl.formatMessage({ id: 'common.filter.label' })}</span>
          {!!count && <span className={filtersButtonCss.count}>{count}</span>}
          {!!count && (
            <span
              className={filtersButtonCss['close-btn']}
              onClick={handleClear}
            >
              <CloseCircleFilled />
            </span>
          )}
        </span>
      </Button>
    </div>
  );
};

const PAGE_TOOLS_THEME = {
  token: {
    controlHeightLG: 36
  }
};

const PageTools: React.FC<PageToolsProps> = (props) => {
  const {
    left,
    right,
    marginBottom = 0,
    marginTop = 30,
    style: pageStyle,
    classNames: customClassNames,
    styles
  } = props;

  const newStyle: React.CSSProperties = useMemo(() => {
    const style: React.CSSProperties = {};
    style.marginBottom = `${marginBottom}px`;
    style.marginTop = `${marginTop}px`;
    if (pageStyle) {
      Object.assign(style, pageStyle);
    }
    return style;
  }, [marginBottom, marginTop, pageStyle]);

  return (
    <ConfigProvider theme={PAGE_TOOLS_THEME}>
      <div
        className={classNames(
          pageToolsCss['page-tools'],
          customClassNames?.root
        )}
        style={
          {
            '--ant-control-height-lg': '36px',
            ...newStyle,
            ...styles?.root
          } as React.CSSProperties
        }
      >
        <div
          className={classNames(pageToolsCss.left, customClassNames?.left)}
          style={styles?.left}
        >
          {left}
        </div>
        <div
          className={classNames(pageToolsCss.right, customClassNames?.right)}
          style={styles?.right}
        >
          {right}
        </div>
      </div>
    </ConfigProvider>
  );
};

interface ActionItem {
  label: string;
  locale: boolean;
  value: string;
  key: string;
  icon: React.ReactNode;
  [key: string]: any;
}

export interface FilterBarProps {
  classNames?: PageToolsClassNames;
  styles?: PageToolsStyles;
  inputProps?: Omit<InputProps, 'onChange'>;
  selectProps?: Omit<SelectProps, 'onChange' | 'options'>;
  refreshButtonProps?: Omit<ButtonProps, 'onClick'>;
  leftSpaceProps?: SpaceProps;
  handleInputChange: (e: React.ChangeEvent<HTMLInputElement>) => void;
  handleSelectChange?: (value: any) => void;
  handleSearch: () => void;
  handleDeleteByBatch?: () => void;
  handleClickPrimary?: (item: any) => void;
  rowSelection?: any;
  actionItems?: ActionItem[];
  selectOptions?: Global.BaseOption<string | number>[];
  showSelect?: boolean;
  buttonText?: string;
  buttonIcon?: React.ReactNode;
  /**
   * Gap to the table below. Defaults to 16 and every page should take that
   * default — 34 call sites used to pass 22, which is off the 4px grid and
   * loosened the one thing that binds the filter row to the table it controls.
   * Only override for a layout that genuinely is not a filter-over-table.
   */
  marginBottom?: number;
  inputHolder?: string;
  selectHolder?: string;
  actionType?: 'dropdown' | 'button';
  showPrimaryButton?: boolean;
  showDeleteButton?: boolean;
  right?: React.ReactNode;
  left?: React.ReactNode;
  filtersButtonProps?: {
    show: boolean;
    count: number;
    onClick: () => void;
    onClear: () => void;
  };
  select?: {
    showSearch?: SelectProps['showSearch'];
  };
  widths?: {
    input?: number;
    select?: number;
  };
}

export const FilterBar: React.FC<FilterBarProps> = (props) => {
  const {
    handleInputChange,
    handleSelectChange,
    handleSearch,
    handleDeleteByBatch = null,
    handleClickPrimary = null,
    rowSelection,
    actionItems = [],
    selectOptions,
    showSelect,
    buttonText,
    buttonIcon,
    actionType = 'button',
    marginBottom = 16,
    inputHolder,
    selectHolder,
    select,
    right,
    left,
    widths,
    filtersButtonProps,
    classNames: customClassNames,
    styles,
    inputProps,
    selectProps,
    refreshButtonProps,
    leftSpaceProps
  } = props;
  const intl = useIntl();

  const renderLeft = () => {
    return (
      <Space {...leftSpaceProps}>
        {filtersButtonProps?.show && (
          <FiltersButton
            onClear={filtersButtonProps.onClear}
            onClick={filtersButtonProps.onClick}
            count={filtersButtonProps.count}
          ></FiltersButton>
        )}
        <Input
          prefix={
            <SearchOutlined
              style={{ color: 'var(--ant-color-text-placeholder)' }}
            ></SearchOutlined>
          }
          placeholder={
            inputHolder ||
            intl.formatMessage({
              id: 'common.filter.name'
            })
          }
          allowClear
          {...inputProps}
          style={{ width: widths?.input || 230, ...inputProps?.style }}
          onChange={handleInputChange}
        ></Input>
        {showSelect && (
          <BaseSelect
            allowClear
            showSearch={select?.showSearch}
            placeholder={selectHolder}
            // No `size` — every other control in this bar (the search input,
            // the refresh button, and the primary / delete buttons on the
            // right) is the default middle size. `size="large"` made the filter
            // select the one 40px control in a row of 32px ones.
            {...selectProps}
            style={{ width: widths?.select || 230, ...selectProps?.style }}
            onChange={handleSelectChange}
            options={selectOptions}
          ></BaseSelect>
        )}
        <Button
          type="text"
          // Icon-only, so it has no accessible name of its own — and this bar
          // is on every list page in the product.
          aria-label={intl.formatMessage({ id: 'common.button.refresh' })}
          title={intl.formatMessage({ id: 'common.button.refresh' })}
          icon={<SyncOutlined></SyncOutlined>}
          {...refreshButtonProps}
          style={{
            color: 'var(--ant-color-text-tertiary)',
            ...refreshButtonProps?.style
          }}
          onClick={handleSearch}
        ></Button>
      </Space>
    );
  };

  const renderRight = () => {
    if (!handleClickPrimary && !handleDeleteByBatch) {
      return null;
    }
    return (
      <Space size={12}>
        {handleClickPrimary ? (
          actionType === 'dropdown' ? (
            <DropDownActions
              styles={{
                root: { minWidth: '140px' }
              }}
              menu={{
                items: actionItems,
                onClick: handleClickPrimary
              }}
            >
              <Button
                icon={<DownOutlined></DownOutlined>}
                type="primary"
                iconPlacement="end"
              >
                {buttonText}
              </Button>
            </DropDownActions>
          ) : (
            <Button
              icon={buttonIcon ?? <PlusOutlined></PlusOutlined>}
              type="primary"
              onClick={handleClickPrimary}
            >
              {buttonText}
            </Button>
          )
        ) : null}
        {handleDeleteByBatch && (
          <Button
            icon={<DeleteOutlined />}
            danger
            onClick={handleDeleteByBatch}
            disabled={!rowSelection?.selectedRowKeys?.length}
          >
            <span>
              {intl?.formatMessage?.({ id: 'common.button.delete' })}
              {rowSelection?.selectedRowKeys?.length > 0 && (
                <span>({rowSelection?.selectedRowKeys?.length})</span>
              )}
            </span>
          </Button>
        )}
      </Space>
    );
  };

  return (
    <PageTools
      classNames={customClassNames}
      styles={styles}
      marginBottom={marginBottom}
      marginTop={0}
      left={left || renderLeft()}
      right={right || renderRight()}
    ></PageTools>
  );
};

export default PageTools;
