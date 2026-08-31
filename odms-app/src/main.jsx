import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp } from 'antd';
import enUS from 'antd/locale/en_US';
import App from './App.jsx';
import ThemedConfigProvider from './components/common/ThemedConfigProvider.jsx';
import './index.css';

// Override AntD Table column-filter button labels app-wide.
// Default "OK" reads ambiguously in a filter dropdown — "Apply" is clearer.
const antdLocale = {
  ...enUS,
  Table: {
    ...enUS.Table,
    filterConfirm: 'Apply',
  },
};

// Custom required mark: asterisk (*) displayed after the label name with no gap
const customRequiredMark = (labelNode, { required }) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 0 }}>
    {labelNode}
    {required && <span style={{ color: '#ff4d4f' }}>*</span>}
  </span>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      staleTime: 5 * 60 * 1000,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <QueryClientProvider client={queryClient}>
        <ThemedConfigProvider
          locale={antdLocale}
          theme={{
            token: {
              // colorPrimary is NOT set here — it's owned by themeStore so the
              // header's dashboard-colour picker can drive it. The default
              // ('#1890ff', "Default Blue") lives in COLOR_THEMES.
              borderRadius: 6,
            },
          }}
          form={{ requiredMark: customRequiredMark }}
          // NOTE: AntD's Table does NOT read `showSorterTooltip` from
          // ConfigProvider context (it only honours className/style/expandable
          // there), and the prop defaults to `{ target: 'full-header' }`. So the
          // sorter-tooltip scope canNOT be set globally here — every sortable
          // <Table> must pass `showSorterTooltip={{ target: 'sorter-icon' }}`
          // itself to keep the tooltip on the sort icon rather than the whole
          // column header. (A previous global `table={{ showSorterTooltip }}`
          // setting lived here but was silently ignored by AntD.)
        >
          <AntApp>
            <App />
          </AntApp>
        </ThemedConfigProvider>
      </QueryClientProvider>
    </BrowserRouter>
  </React.StrictMode>
);
