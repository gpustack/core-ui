import { useMemoizedFn } from 'ahooks';
import _ from 'lodash';
import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef
} from 'react';
import styled from 'styled-components';
import SegmentLine from '../../../lib/components/segment-line';
import { useColumnWrapperContext } from '../column-wrapper/use-column-wrapper-context';
import useFieldScroll from './use-field-scroll';
import useScrollSpy from './use-scroll-spy';

const SegmentedHeader = styled.div<{ $top?: number }>`
  position: sticky;
  top: ${(props) => props.$top || 0}px;
  z-index: 10;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--ant-color-split);
  background-color: var(--ant-color-bg-elevated);
`;

/**
 * ScrollSpyTabs component
 * defaultTarget: The default active target tab in uncontrolled mode
 * value: The active target tab in controlled mode
 * onChange: Called when a tab is clicked or handleTargetChange is invoked
 * onScrollChange: Called when scrolling syncs the active tab (falls back to onChange in controlled mode)
 * scrollSpy: Whether scrolling the content automatically syncs the active tab (default: true)
 * scrollOffset: Extra gap (in px) below the sticky tabs bar when clicking a tab (default: 16)
 * segmentedTop: { // Mostlty, It's always a constants.
 *   top: number; // The top offset for the sticky header
 *   offsetTop: number; // The offset top for the target
 * }
 * getScrollElementScrollableHeight: function to get the scrollable height of the scroll element
 * segmentOptions.field: The target data-field={segmentOptions.field} to scroll to
 * activeKey: The current active keys for collapsible sections
 * setActiveKey: The function to set active keys for collapsible sections
 */
interface ScrollSpyTabsProps {
  ref?: any;
  children?: React.ReactNode;
  defaultTarget?: string;
  value?: string;
  onChange?: (value: string) => void;
  onScrollChange?: (value: string) => void;
  scrollSpy?: boolean;
  scrollOffset?: number;
  segmentedTop: {
    top: number;
    offsetTop: number;
  };
  activeKey: string[];
  setActiveKey: (keys: string[]) => void;
  getScrollElementScrollableHeight?: () => {
    scrollHeight: number;
    scrollTop: number;
  };
  segmentOptions: {
    label: string;
    value: string;
    icon?: React.ReactNode;
    field: string;
  }[];
}

const ScrollSpyTabs: React.FC<ScrollSpyTabsProps> = forwardRef(
  (
    {
      getScrollElementScrollableHeight,
      segmentedTop,
      segmentOptions,
      defaultTarget,
      value,
      onChange,
      onScrollChange,
      scrollSpy = true,
      scrollOffset,
      activeKey,
      setActiveKey,
      children
    },
    ref
  ) => {
    const [target, setTarget] = React.useState<string>(
      defaultTarget || segmentOptions[0]?.value || ''
    );
    const selectedTarget = value ?? target;
    const requestedTargetRef = useRef<string>();
    const lastScrollSyncedRef = useRef<string | undefined>(undefined);
    const prevValueRef = useRef<string | undefined>(value);
    const headerRef = useRef<HTMLDivElement>(null);
    const { viewportElement } = useColumnWrapperContext();

    const scrollCommitRef = useRef<
      | ((info: {
          target: string;
          expectedTop: number;
          viewport: HTMLElement;
        }) => void)
      | null
    >(null);
    const scrollAbortRef = useRef<((info: { target: string }) => void) | null>(
      null
    );

    const { scrollToSegment, holderHeight, containerRef, holderRef } =
      useFieldScroll({
        activeKey,
        setActiveKey,
        segmentOptions,
        segmentedTop: segmentedTop,
        headerRef,
        scrollOffset,
        getScrollElementScrollableHeight: getScrollElementScrollableHeight,
        onScrollCommit: (info) => scrollCommitRef.current?.(info),
        onScrollAbort: (info) => scrollAbortRef.current?.(info)
      });

    const handleScrollSync = useMemoizedFn((nextTarget: string) => {
      if (nextTarget === selectedTarget) {
        return;
      }
      requestedTargetRef.current = undefined;
      lastScrollSyncedRef.current = nextTarget;
      if (value === undefined) {
        setTarget(nextTarget);
        onScrollChange?.(nextTarget);
        return;
      }
      if (onScrollChange) {
        onScrollChange(nextTarget);
      } else {
        onChange?.(nextTarget);
      }
    });

    const {
      lockForNavigation,
      notifyScrollCommit,
      notifyScrollAbort,
      pinTarget,
      releaseLock
    } = useScrollSpy({
      enabled: scrollSpy,
      containerRef,
      headerRef,
      viewportElement,
      segmentOptions,
      segmentedTop,
      activeTarget: selectedTarget,
      onSyncTarget: handleScrollSync
    });
    scrollCommitRef.current = notifyScrollCommit;
    scrollAbortRef.current = notifyScrollAbort;

    const scrollToTarget = useMemoizedFn((val: string) => {
      if (value === undefined) {
        setTarget(val);
      }
      scrollToSegment(val, { offsetTop: segmentedTop.offsetTop });
    });
    // Keep legacy uncontrolled selection in sync with throttled scrolling.
    const [throttleScrollToSegment] = React.useState(() =>
      _.throttle(scrollToTarget, 500, { trailing: true })
    );

    // A parent selection or removed option supersedes queued navigation.
    useEffect(() => {
      const requestedTarget = requestedTargetRef.current;
      if (
        requestedTarget !== undefined &&
        ((value !== undefined && value !== requestedTarget) ||
          !segmentOptions.some((option) => option.value === requestedTarget))
      ) {
        throttleScrollToSegment.cancel();
        requestedTargetRef.current = undefined;
        releaseLock();
      }

      if (value !== undefined && value !== prevValueRef.current) {
        if (value === lastScrollSyncedRef.current) {
          lastScrollSyncedRef.current = undefined;
        } else if (value !== requestedTargetRef.current) {
          pinTarget(value);
        }
      }
      prevValueRef.current = value;
    }, [
      value,
      segmentOptions,
      throttleScrollToSegment,
      releaseLock,
      pinTarget
    ]);

    useEffect(
      () => () => throttleScrollToSegment.cancel(),
      [throttleScrollToSegment]
    );

    const handleTargetChange = (val: string) => {
      requestedTargetRef.current = val;
      lastScrollSyncedRef.current = undefined;
      lockForNavigation(val);
      onChange?.(val);
      throttleScrollToSegment(val);
    };

    useImperativeHandle(ref, () => ({
      handleTargetChange
    }));

    return (
      <div ref={containerRef}>
        {segmentOptions.length > 0 && (
          <SegmentedHeader ref={headerRef} $top={segmentedTop.top}>
            <SegmentLine
              theme={'light'}
              value={selectedTarget}
              onChange={(val) => handleTargetChange(String(val))}
              options={segmentOptions}
            />
          </SegmentedHeader>
        )}
        {children}
        <div
          ref={holderRef}
          className="holder"
          style={{ height: holderHeight }}
        ></div>
      </div>
    );
  }
);

export default ScrollSpyTabs;
