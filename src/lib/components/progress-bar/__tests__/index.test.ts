// @vitest-environment jsdom

import { ConfigProvider } from 'antd';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import ProgressBar from '../index';

let root: Root;
let container: HTMLDivElement;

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

describe('ProgressBar', () => {
  it('falls back to 0% instead of rendering NaN% or Infinity% for non-finite percent', () => {
    for (const percent of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      undefined as any
    ]) {
      act(() => {
        root.render(
          createElement(
            ConfigProvider,
            { theme: { token: { motion: false } } },
            createElement(ProgressBar, { percent })
          )
        );
      });
      expect(container.textContent).toBe('0%');
      expect(container.textContent).not.toContain('NaN');
      expect(container.textContent).not.toContain('Infinity');
    }
  });

  it('renders finite percent values unchanged', () => {
    act(() => {
      root.render(
        createElement(
          ConfigProvider,
          { theme: { token: { motion: false } } },
          createElement(ProgressBar, { percent: 65 })
        )
      );
    });
    expect(container.textContent).toBe('65%');
  });
});
