import { Progress, Tooltip } from 'antd';
import React, { memo, useEffect, useMemo } from 'react';

const RenderProgress = memo(
  (props: {
    defaultOpen?: boolean;
    percent: number;
    steps?: number;
    download?: boolean;
    label?: React.ReactNode;
    successPercent?: number;
    successColor?: string;
    tooltipStyles?: {
      root?: React.CSSProperties;
      container?: React.CSSProperties;
      arrow?: React.CSSProperties;
    };
  }) => {
    const {
      defaultOpen,
      percent,
      download,
      label,
      successPercent,
      tooltipStyles
    } = props;
    const [open, setOpen] = React.useState(false);

    const safePercent =
      typeof percent === 'number' && Number.isFinite(percent) ? percent : 0;

    const strokeColor = useMemo(() => {
      if (download) {
        return 'var(--ant-color-primary)';
      }

      if (safePercent <= 50) {
        return 'var(--ant-color-success)';
      }
      if (safePercent <= 80) {
        return 'var(--ant-color-warning)';
      }
      return 'var(--ant-color-error)';
    }, [download, safePercent]);

    useEffect(() => {
      setOpen(defaultOpen || false);
    }, [defaultOpen]);

    const renderProgress = useMemo(() => {
      return (
        <Progress
          percentPosition={{ align: 'center', type: 'inner' }}
          size={['', 16]}
          format={() => {
            return (
              <span
                style={{
                  fontSize: 12,
                  color: 'var(--color-progress-text)'
                }}
              >
                {safePercent}%
              </span>
            );
          }}
          percent={safePercent}
          success={{
            percent: successPercent,
            strokeColor: 'var(--ant-geekblue-3)'
          }}
          strokeColor={strokeColor}
        ></Progress>
      );
    }, [safePercent, successPercent, strokeColor]);

    return (
      <>
        {label ? (
          <Tooltip
            title={label}
            open={open}
            onOpenChange={setOpen}
            styles={{
              ...tooltipStyles
            }}
          >
            {renderProgress}
          </Tooltip>
        ) : (
          renderProgress
        )}
      </>
    );
  }
);

export default RenderProgress;
