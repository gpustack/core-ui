import { useMemoizedFn } from 'ahooks';
import { Button, Tag } from 'antd';
import classNames from 'classnames';
import React from 'react';
import { createPortal } from 'react-dom';
import ColumnWrapper from '../column-wrapper';
import IconFont from '../icon-font';
import overlayStyles from './styles.module.less';

export type SubDrawerProps = {
  title: React.ReactNode;
  open: boolean;
  onCancel?: () => void;
  children?: React.ReactNode;
  onSubmit?: () => void;
  footer?: React.ReactNode;
  subTitle?: React.ReactNode;
  width?: number | string;
  className?: string;
  style?: React.CSSProperties;
  maskClosable?: boolean;
  /**
   * Renders the sub-drawer as a floating surface inset 8px from viewport edges.
   * Defaults to true; set to false for a flush docked sub-drawer.
   */
  floating?: boolean;
  getContainer: () => HTMLElement | null | undefined;
  styles?: {
    mask?: React.CSSProperties;
    overlay?: React.CSSProperties;
    header?: React.CSSProperties;
    title?: React.CSSProperties;
    subTitle?: React.CSSProperties;
    container?: React.CSSProperties;
  };
};

const DEFAULT_FLOATING = true;

const SubDrawer: React.FC<SubDrawerProps> = ({
  title,
  open,
  onCancel,
  onSubmit,
  children,
  subTitle,
  footer,
  width = 600,
  className,
  style,
  maskClosable = false,
  floating = DEFAULT_FLOATING,
  styles,
  getContainer
}) => {
  const [container, setContainer] = React.useState<HTMLElement | null>(null);
  const [mounted, setMounted] = React.useState(false);
  const [active, setActive] = React.useState(false);

  const getOverlayContainer = useMemoizedFn(() => {
    const containers = document.querySelectorAll<HTMLElement>(
      '.ant-layout-content'
    );

    return containers[containers.length - 1] ?? null;
  });

  React.useEffect(() => {
    if (open) {
      setContainer(getContainer?.() ?? getOverlayContainer());
      setMounted(true);
      return;
    }

    setActive(false);
  }, [getContainer, getOverlayContainer, open]);

  React.useEffect(() => {
    if (!mounted || !container) {
      return;
    }

    const id = requestAnimationFrame(() => setActive(true));
    return () => cancelAnimationFrame(id);
  }, [mounted, container]);

  const handleTransitionEnd = (e: React.TransitionEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.propertyName !== 'transform') {
      return;
    }
    if (!open && !active) {
      setMounted(false);
      setContainer(null);
    }
  };

  if (!mounted || !container) {
    return null;
  }

  return createPortal(
    <>
      <div
        className={classNames(
          overlayStyles.mask,
          active && overlayStyles.maskOpen
        )}
        style={styles?.mask}
        onClick={maskClosable ? onCancel : undefined}
      />
      <div
        className={classNames(
          overlayStyles.overlay,
          floating && overlayStyles.overlayFloating,
          active && overlayStyles.overlayOpen,
          className
        )}
        style={{ width, ...style, ...styles?.overlay }}
        role="dialog"
        aria-modal="true"
        onTransitionEnd={handleTransitionEnd}
      >
        <div className={overlayStyles.header} style={styles?.header}>
          <Button
            type="text"
            size="small"
            style={{ fontWeight: 600, fontSize: 16 }}
            icon={<IconFont type="icon-down2" rotate={90} />}
            onClick={onCancel}
          />
          <div className={overlayStyles.title} style={styles?.title}>
            {title}
            {subTitle && (
              <Tag
                variant="outlined"
                className={overlayStyles.subTitle}
                style={styles?.subTitle}
              >
                {subTitle}
              </Tag>
            )}
          </div>
        </div>
        <ColumnWrapper
          styles={{
            container: { paddingBlock: 16, ...styles?.container }
          }}
          footer={footer}
        >
          {children}
        </ColumnWrapper>
      </div>
    </>,
    container
  );
};

export default SubDrawer;
