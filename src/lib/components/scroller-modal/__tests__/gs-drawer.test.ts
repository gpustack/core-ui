// @vitest-environment jsdom

import { ConfigProvider } from 'antd';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SubDrawer from '../../sub-drawer';
import GSDrawer from '../gs-drawer';

vi.mock('../../../hooks/useIntl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id })
}));

let container: HTMLDivElement;
let root: Root;

const renderDrawer = (props: React.ComponentProps<typeof GSDrawer>) => {
  act(() => {
    root.render(
      createElement(
        ConfigProvider,
        null,
        createElement(GSDrawer, {
          open: true,
          title: 'Test Drawer',
          getContainer: false,
          ...props
        })
      )
    );
  });
};

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  if (!window.matchMedia) {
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
});

describe('GSDrawer floating mode', () => {
  it('applies 8px floating inset and modal radius by default', () => {
    renderDrawer({ children: createElement('div', null, 'body') });

    const wrapper = container.querySelector<HTMLElement>(
      '.ant-drawer-content-wrapper'
    );
    const section = container.querySelector<HTMLElement>('.ant-drawer-section');

    expect(wrapper?.style.padding).toBe('8px 8px 8px 0px');
    expect(wrapper?.style.background).toBe('transparent');
    expect(section?.style.borderRadius).toBe(
      'var(--border-radius-modal, 12px)'
    );
    expect(section?.style.overflow).toBe('hidden');
  });

  it('restores docked drawer styling when floating is false', () => {
    renderDrawer({
      floating: false,
      children: createElement('div', null, 'body')
    });

    const wrapper = container.querySelector<HTMLElement>(
      '.ant-drawer-content-wrapper'
    );
    const section = container.querySelector<HTMLElement>('.ant-drawer-section');

    expect(wrapper?.style.padding).toBe('');
    expect(section?.style.borderRadius).toBe('6px 0 0 6px');
  });
});

describe('SubDrawer floating mode', () => {
  it('applies floating class by default and omits it when floating is false', () => {
    const portalHost = document.createElement('div');
    document.body.appendChild(portalHost);

    act(() => {
      root.render(
        createElement(
          ConfigProvider,
          null,
          createElement(SubDrawer, {
            open: true,
            title: 'Sub',
            getContainer: () => portalHost
          })
        )
      );
    });

    const floatingDialog =
      portalHost.querySelector<HTMLElement>('[role="dialog"]');
    expect(floatingDialog?.className).toContain('overlayFloating');

    act(() => {
      root.render(
        createElement(
          ConfigProvider,
          null,
          createElement(SubDrawer, {
            open: true,
            title: 'Sub',
            floating: false,
            getContainer: () => portalHost
          })
        )
      );
    });

    const dockedDialog =
      portalHost.querySelector<HTMLElement>('[role="dialog"]');
    expect(dockedDialog?.className).not.toContain('overlayFloating');

    portalHost.remove();
  });
});
