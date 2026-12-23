import { CloseOutlined } from '@ant-design/icons';
import { Button, Drawer, type DrawerProps } from 'antd';
import React from 'react';
import { useEscHint } from '../../../lib/hooks/use-esc-hint';
import { useIntl } from '../../../lib/hooks/useIntl';

export type GSDrawerProps = DrawerProps & {
  /**
   * Renders the drawer as a floating surface inset 8px from viewport edges.
   * Defaults to true; set to false for a flush docked drawer.
   */
  floating?: boolean;
};

const DEFAULT_FLOATING = true;

const FLOATING_WRAPPER_PADDING: Record<
  NonNullable<DrawerProps['placement']>,
  string
> = {
  right: '8px 8px 8px 0',
  left: '8px 0 8px 8px',
  top: '8px 8px 0 8px',
  bottom: '0 8px 8px 8px'
};

/**
 * use ColumnWrapper to wrap content in Drawer with scroller
 * @param props
 * @returns
 */
const GSDrawer = (props: GSDrawerProps) => {
  const {
    title,
    closable = true,
    mask,
    styles,
    floating = DEFAULT_FLOATING,
    placement = 'right',
    ...restProps
  } = props;
  const intl = useIntl();
  const resolvedStyles = typeof styles === 'function' ? undefined : styles;
  const { EscHint } = useEscHint({
    enabled: !props.keyboard && props.open
  });
  const handleCancel = (e: React.MouseEvent<HTMLElement>) => {
    props.onClose?.(e);
  };

  const wrapperStyle: React.CSSProperties = floating
    ? {
        padding: FLOATING_WRAPPER_PADDING[placement] ?? '8px 8px 8px 0',
        background: 'transparent',
        boxShadow: 'none',
        maxWidth: '100vw',
        ...resolvedStyles?.wrapper
      }
    : {
        ...resolvedStyles?.wrapper
      };

  const sectionStyle: React.CSSProperties = floating
    ? {
        borderRadius: 'var(--border-radius-modal, 12px)',
        border:
          '1px solid var(--color-border-container, var(--ant-color-border-secondary))',
        boxShadow: 'var(--ant-box-shadow-secondary)',
        overflow: 'hidden',
        ...resolvedStyles?.section
      }
    : {
        borderRadius: '6px 0 0 6px',
        ...resolvedStyles?.section
      };

  return (
    <>
      <Drawer
        {...restProps}
        placement={placement}
        styles={{
          wrapper: wrapperStyle,
          root: {
            ...resolvedStyles?.root
          },
          body: {
            flex: 1,
            minHeight: 0,
            height: 'auto',
            paddingBlock: 16,
            paddingInline: 0,
            overflowX: 'hidden',
            ...resolvedStyles?.body
          },
          section: sectionStyle
        }}
        closable={false}
        mask={mask}
        title={
          <div className="flex-between flex-center">
            <span
              style={{
                color: 'var(--ant-color-text)',
                // Title tier is one weight product-wide: page title, drawer
                // title and section title are all `medium`.
                fontWeight: 'var(--font-weight-medium)',
                fontSize: 'var(--font-size-base)'
              }}
            >
              {title}
            </span>
            {closable && (
              <Button
                type="text"
                size="small"
                onClick={handleCancel}
                aria-label={intl.formatMessage({ id: 'common.button.close' })}
              >
                <CloseOutlined></CloseOutlined>
              </Button>
            )}
          </div>
        }
      >
        {restProps.children}
        {EscHint}
      </Drawer>
    </>
  );
};

export default GSDrawer;
