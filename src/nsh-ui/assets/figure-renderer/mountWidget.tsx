import { Component, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { VisualTable } from './document';
import { VisualStackTrace } from './VisualStackTrace';
import { WidgetI18n, widgetI18n, type WidgetMessages } from './widgetI18n';

declare const FIGURE_WIDGET_STYLE: string;

class WidgetErrorBoundary extends Component<{ message: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    return this.state.failed ? <p role="alert">{this.props.message}</p> : this.props.children;
  }
}

function figureRoot(root: HTMLElement, messages: WidgetMessages, unavailable: string) {
  if (!document.getElementById('openbitfun-figure-widget-style')) {
    const style = document.createElement('style');
    style.id = 'openbitfun-figure-widget-style';
    style.textContent = FIGURE_WIDGET_STYLE;
    document.head.append(style);
  }
  root.classList.add('figure-widget');
  const mounted = createRoot(root);
  const locale = widgetI18n(messages, document.documentElement.lang);
  return {
    render: (children: ReactNode) => mounted.render(
      <WidgetErrorBoundary message={unavailable}>
        <WidgetI18n.Provider value={locale}>{children}</WidgetI18n.Provider>
      </WidgetErrorBoundary>,
    ),
    dispose: () => mounted.unmount(),
  };
}

export function mountLegacyView(root: HTMLElement, props: {
  table: VisualTable;
  messages: WidgetMessages;
  unavailable: string;
  selected: number;
  select: (row: number) => void;
}) {
  const { table, messages, unavailable, selected, select } = props;
  const { render, dispose } = figureRoot(root, messages, unavailable);
  const setSelected = (row: number) => render(
    <div className="visual-answer">
      <VisualStackTrace {...table} selected={row} select={select} />
    </div>,
  );
  setSelected(selected);
  return { dispose, setSelected };
}
