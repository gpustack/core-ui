// @vitest-environment jsdom

import { ConfigProvider } from 'antd';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  TablePagination as ExportedTablePagination,
  type TablePaginationProps
} from '../../../../index';
import TablePagination from '../components/pagination';

const intlState = vi.hoisted(() => ({
  locale: 'en-US',
  formatMessage: ({ id }: { id: string }, _values?: Record<string, any>) => id
}));

vi.mock('../../../hooks/useIntl', () => {
  const useIntl = () => ({
    locale: intlState.locale,
    formatMessage: intlState.formatMessage
  });
  return { useIntl, default: useIntl };
});

describe('TablePagination', () => {
  let root: Root;
  let container: HTMLDivElement;

  const renderPagination = (props: TablePaginationProps) => {
    act(() => {
      root.render(
        createElement(
          ConfigProvider,
          { theme: { token: { motion: false } } },
          createElement(TablePagination, props)
        )
      );
    });
  };

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    intlState.locale = 'en-US';
    intlState.formatMessage = ({ id }: { id: string }) => id;

    if (typeof window.matchMedia !== 'function') {
      Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
          matches: false,
          media: query,
          onchange: null,
          addListener: vi.fn(),
          removeListener: vi.fn(),
          addEventListener: vi.fn(),
          removeEventListener: vi.fn(),
          dispatchEvent: vi.fn()
        }))
      });
    }

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
  });

  it('is exported from the package root entry', () => {
    expect(ExportedTablePagination).toBe(TablePagination);
  });

  it('renders inline inside .pagination-wrapper by default', () => {
    renderPagination({ current: 1, pageSize: 10, total: 50 });

    const wrapper = container.querySelector('.pagination-wrapper');
    expect(wrapper).not.toBeNull();
    expect(wrapper?.classList.contains('pagination-wrapper-sticky')).toBe(
      false
    );
    expect(wrapper?.querySelector('.ant-pagination')).not.toBeNull();
  });

  it('applies sticky class, custom className, and inline style to the wrapper', () => {
    renderPagination({
      current: 1,
      pageSize: 10,
      total: 50,
      sticky: true,
      className: 'drawer-footer-pagination',
      style: { paddingInline: 16 }
    });

    const wrapper = container.querySelector(
      '.pagination-wrapper'
    ) as HTMLElement | null;
    expect(wrapper).not.toBeNull();
    expect(wrapper?.classList.contains('pagination-wrapper-sticky')).toBe(true);
    expect(wrapper?.classList.contains('drawer-footer-pagination')).toBe(true);
    expect(wrapper?.style.paddingInline).toBe('16px');

    const antPagination = wrapper?.querySelector('.ant-pagination');
    expect(antPagination?.classList.contains('drawer-footer-pagination')).toBe(
      false
    );
  });

  it('uses localized common.table.total when available and falls back by locale', () => {
    intlState.formatMessage = ({ id }, values) =>
      id === 'common.table.total' ? `${values?.total} items` : id;
    renderPagination({ current: 1, pageSize: 20, total: 1234 });
    expect(
      container.querySelector('.ant-pagination-total-text')?.textContent
    ).toBe(`${(1234).toLocaleString()} items`);

    intlState.formatMessage = ({ id }) => id;
    intlState.locale = 'en-US';
    renderPagination({ current: 1, pageSize: 20, total: 45 });
    expect(
      container.querySelector('.ant-pagination-total-text')?.textContent
    ).toBe('Total 45');

    intlState.locale = 'zh-CN';
    renderPagination({ current: 1, pageSize: 20, total: 45 });
    expect(
      container.querySelector('.ant-pagination-total-text')?.textContent
    ).toBe('共 45 条');

    intlState.formatMessage = () => {
      throw new Error('missing message');
    };
    intlState.locale = 'en-US';
    renderPagination({ current: 1, pageSize: 20, total: 12 });
    expect(
      container.querySelector('.ant-pagination-total-text')?.textContent
    ).toBe('Total 12');
  });

  it('allows callers to override or explicitly hide showTotal', () => {
    renderPagination({
      current: 1,
      pageSize: 10,
      total: 42,
      showTotal: (total) => `Custom ${total}`
    });
    expect(
      container.querySelector('.ant-pagination-total-text')?.textContent
    ).toBe('Custom 42');

    renderPagination({
      current: 1,
      pageSize: 10,
      total: 42,
      showTotal: undefined
    });
    expect(container.querySelector('.ant-pagination-total-text')).toBeNull();
  });

  it('omits the wrapper completely when hideOnSinglePage hides pagination', () => {
    renderPagination({
      current: 1,
      pageSize: 10,
      total: 10,
      hideOnSinglePage: true
    });
    expect(container.querySelector('.pagination-wrapper')).toBeNull();
    expect(container.childNodes.length).toBe(0);

    renderPagination({
      current: 1,
      pageSize: 10,
      total: 11,
      hideOnSinglePage: true
    });
    expect(container.querySelector('.pagination-wrapper')).not.toBeNull();
  });

  it('forwards page change interactions to onChange', () => {
    const onChange = vi.fn();
    renderPagination({
      current: 1,
      pageSize: 10,
      total: 50,
      onChange
    });

    const page2 = container.querySelector(
      '.ant-pagination-item-2'
    ) as HTMLElement | null;
    expect(page2).not.toBeNull();
    act(() => {
      page2?.click();
    });

    expect(onChange).toHaveBeenCalledWith(2, 10);
  });
});
