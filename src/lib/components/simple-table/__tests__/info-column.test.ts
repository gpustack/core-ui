// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import InfoColumn from '../info-column';

vi.mock('../../../hooks/useIntl', () => ({
  useIntl: () => ({ formatMessage: ({ id }: { id: string }) => id })
}));

let root: Root;
let container: HTMLDivElement;

const fieldList = [
  { label: 'resources.table.total', key: 'total', locale: true },
  {
    label: 'Used',
    key: 'used',
    render: (val: unknown) => `${val ?? 0} B`
  }
];

beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT;
});

describe('InfoColumn', () => {
  it('returns null without crashing when data is null or undefined', () => {
    for (const data of [null, undefined]) {
      act(() => {
        root.render(createElement(InfoColumn, { fieldList, data }));
      });
      expect(container.innerHTML).toBe('');
    }
  });

  it('returns null when fieldList is empty', () => {
    act(() => {
      root.render(
        createElement(InfoColumn, { fieldList: [], data: { total: 100 } })
      );
    });
    expect(container.innerHTML).toBe('');
  });

  it('renders labels, custom renderers, and dividers for valid data', () => {
    act(() => {
      root.render(
        createElement(InfoColumn, {
          fieldList,
          data: { total: 1024, used: 256 }
        })
      );
    });
    expect(container.textContent).toContain('resources.table.total');
    expect(container.textContent).toContain('1024');
    expect(container.textContent).toContain('Used');
    expect(container.textContent).toContain('256 B');
    expect(container.querySelectorAll('.ant-divider').length).toBe(1);
  });
});
