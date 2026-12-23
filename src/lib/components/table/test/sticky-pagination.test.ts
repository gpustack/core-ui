// @vitest-environment jsdom

import { ConfigProvider } from 'antd';
import { act, createElement } from 'react';
import { createPortal } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  HeaderSlotContext,
  type HeaderSlotContextValue
} from '../../page-container/header-slot';
import { isPaginationHidden } from '../hooks/use-sticky-pagination';
import Table from '../index';

vi.mock('../../../hooks/useIntl', () => {
  const useIntl = () => ({
    formatMessage: ({ id }: { id: string }) => id,
    locale: 'en-US'
  });
  return { useIntl, default: useIntl };
});

vi.mock('../../../hooks/useCoreUIContext', () => ({
  default: () => ({
    localStore: undefined,
    config: {}
  })
}));

describe('isPaginationHidden', () => {
  it('returns true when pagination is omitted', () => {
    expect(isPaginationHidden(undefined)).toBe(true);
  });

  it('returns false when hideOnSinglePage is falsy', () => {
    expect(isPaginationHidden({ total: 0, pageSize: 10 })).toBe(false);
    expect(
      isPaginationHidden({ total: 5, pageSize: 10, hideOnSinglePage: false })
    ).toBe(false);
  });

  it('hides single-page pagination using pageSize, defaultPageSize, or default 10', () => {
    expect(
      isPaginationHidden({ total: 10, pageSize: 10, hideOnSinglePage: true })
    ).toBe(true);
    expect(
      isPaginationHidden({
        total: 20,
        defaultPageSize: 20,
        hideOnSinglePage: true
      })
    ).toBe(true);
    expect(isPaginationHidden({ total: 8, hideOnSinglePage: true })).toBe(true);
    expect(isPaginationHidden({ hideOnSinglePage: true })).toBe(true);
  });

  it('returns false when total exceeds pageSize under hideOnSinglePage', () => {
    expect(
      isPaginationHidden({ total: 11, pageSize: 10, hideOnSinglePage: true })
    ).toBe(false);
  });
});

describe('Table stickyPagination', () => {
  let root: Root;
  let host: HTMLDivElement;
  let contentEl: HTMLDivElement;
  let footerEl: HTMLDivElement;
  let modalEl: HTMLDivElement;

  const baseColumns = [{ title: 'Name', dataIndex: 'name', key: 'name' }];
  const baseRows = [{ id: 1, name: 'alpha' }];
  const basePagination = {
    current: 1,
    pageSize: 10,
    total: 50
  };

  const makeSlotValue = (
    overrides: Partial<HeaderSlotContextValue> = {}
  ): HeaderSlotContextValue => ({
    leftEl: null,
    rightEl: null,
    footerEl,
    contentEl,
    setContentStyle: () => () => {},
    registerSlot: () => () => {},
    ...overrides
  });

  const renderInContent = (
    node: React.ReactNode,
    slotValue: HeaderSlotContextValue | null = makeSlotValue()
  ) => {
    act(() => {
      root.render(
        createElement(
          ConfigProvider,
          { theme: { token: { motion: false } } },
          slotValue
            ? createElement(
                HeaderSlotContext.Provider,
                { value: slotValue },
                node
              )
            : node
        )
      );
    });
  };

  beforeEach(() => {
    // React 18 act environment flag
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    if (typeof globalThis.ResizeObserver === 'undefined') {
      (globalThis as any).ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      };
    }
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
    host = document.createElement('div');
    contentEl = document.createElement('div');
    footerEl = document.createElement('div');
    modalEl = document.createElement('div');
    host.appendChild(contentEl);
    host.appendChild(footerEl);
    document.body.appendChild(host);
    document.body.appendChild(modalEl);
    root = createRoot(contentEl);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    modalEl.remove();
  });

  it('portals pagination into footerEl by default when inside contentEl', () => {
    renderInContent(
      createElement(Table, {
        rowKey: 'id',
        columns: baseColumns,
        dataSource: baseRows,
        pagination: basePagination
      })
    );

    const stickyWrapper = footerEl.querySelector('.pagination-wrapper-sticky');
    expect(stickyWrapper).not.toBeNull();
    expect(stickyWrapper?.querySelector('.ant-pagination')).not.toBeNull();
    expect(contentEl.querySelector('.pagination-wrapper')).toBeNull();
  });

  it('keeps pagination inline when stickyPagination is false', () => {
    renderInContent(
      createElement(Table, {
        rowKey: 'id',
        columns: baseColumns,
        dataSource: baseRows,
        pagination: basePagination,
        stickyPagination: false
      })
    );

    expect(footerEl.childNodes.length).toBe(0);
    const inlineWrapper = contentEl.querySelector('.pagination-wrapper');
    expect(inlineWrapper).not.toBeNull();
    expect(inlineWrapper?.classList.contains('pagination-wrapper-sticky')).toBe(
      false
    );
  });

  it('keeps pagination inline when HeaderSlotContext has no footerEl', () => {
    renderInContent(
      createElement(Table, {
        rowKey: 'id',
        columns: baseColumns,
        dataSource: baseRows,
        pagination: basePagination
      }),
      makeSlotValue({ footerEl: null })
    );

    expect(footerEl.childNodes.length).toBe(0);
    expect(contentEl.querySelector('.pagination-wrapper')).not.toBeNull();
  });

  it('keeps pagination inline for tables rendered outside contentEl (e.g. Modal)', () => {
    renderInContent(
      createPortal(
        createElement(Table, {
          rowKey: 'id',
          columns: baseColumns,
          dataSource: baseRows,
          pagination: basePagination
        }),
        modalEl
      )
    );

    expect(footerEl.childNodes.length).toBe(0);
    expect(modalEl.querySelector('.pagination-wrapper')).not.toBeNull();
  });

  it('leaves footerEl empty when hideOnSinglePage hides pagination', () => {
    renderInContent(
      createElement(Table, {
        rowKey: 'id',
        columns: baseColumns,
        dataSource: baseRows,
        pagination: {
          current: 1,
          pageSize: 10,
          total: 5,
          hideOnSinglePage: true
        }
      })
    );

    expect(footerEl.childNodes.length).toBe(0);
    expect(contentEl.querySelector('.pagination-wrapper')).toBeNull();
  });

  it('only portals the active visible tab when keep-alive tabs toggle', async () => {
    const renderTabs = (active: 'a' | 'b') =>
      renderInContent(
        createElement(
          'div',
          null,
          createElement(
            'div',
            {
              'data-testid': 'pane-a',
              className:
                active === 'a'
                  ? 'ant-tabs-tabpane'
                  : 'ant-tabs-tabpane ant-tabs-tabpane-hidden',
              style: active === 'a' ? undefined : { display: 'none' }
            },
            createElement(Table, {
              rowKey: 'id',
              columns: baseColumns,
              dataSource: baseRows,
              pagination: { current: 1, pageSize: 10, total: 25 }
            })
          ),
          createElement(
            'div',
            {
              'data-testid': 'pane-b',
              className:
                active === 'b'
                  ? 'ant-tabs-tabpane'
                  : 'ant-tabs-tabpane ant-tabs-tabpane-hidden',
              style: active === 'b' ? undefined : { display: 'none' }
            },
            createElement(Table, {
              rowKey: 'id',
              columns: baseColumns,
              dataSource: baseRows,
              pagination: { current: 2, pageSize: 10, total: 90 }
            })
          )
        )
      );

    renderTabs('a');

    // Only tab A's pagination should live in footerEl (total 25 -> 3 pages)
    expect(footerEl.querySelectorAll('.pagination-wrapper').length).toBe(1);
    expect(footerEl.textContent).toContain('3');
    expect(footerEl.textContent).not.toContain('9');

    // Switch to tab B; MutationObserver updates visibility asynchronously
    renderTabs('b');
    await act(async () => {
      await Promise.resolve();
    });

    expect(footerEl.querySelectorAll('.pagination-wrapper').length).toBe(1);
    expect(footerEl.textContent).toContain('9');
  });

  it('renders a default total count and allows callers to override or hide it', () => {
    renderInContent(
      createElement(Table, {
        rowKey: 'id',
        columns: baseColumns,
        dataSource: baseRows,
        pagination: { current: 1, pageSize: 20, total: 45 }
      })
    );

    expect(
      footerEl.querySelector('.ant-pagination-total-text')?.textContent
    ).toBe('Total 45');

    renderInContent(
      createElement(Table, {
        rowKey: 'id',
        columns: baseColumns,
        dataSource: baseRows,
        pagination: {
          current: 1,
          pageSize: 20,
          total: 45,
          showTotal: (t) => `Custom ${t}`
        }
      })
    );

    expect(
      footerEl.querySelector('.ant-pagination-total-text')?.textContent
    ).toBe('Custom 45');

    renderInContent(
      createElement(Table, {
        rowKey: 'id',
        columns: baseColumns,
        dataSource: baseRows,
        pagination: {
          current: 1,
          pageSize: 20,
          total: 45,
          showTotal: undefined
        }
      })
    );

    expect(footerEl.querySelector('.ant-pagination-total-text')).toBeNull();
  });
});
