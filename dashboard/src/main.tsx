import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App as AntApp, ConfigProvider } from 'antd';
import type { ThemeConfig } from 'antd';
import 'antd/dist/reset.css';
import './index.css';

import App from './App';
import { AuthProvider } from './auth/AuthContext';

const dashboardTheme: ThemeConfig = {
  token: {
    colorPrimary: '#0f766e',
    colorInfo: '#155e75',
    colorSuccess: '#15803d',
    colorWarning: '#b45309',
    colorError: '#b91c1c',
    colorBgLayout: '#f5f4f0',
    colorBgContainer: '#ffffff',
    colorText: '#1c1917',
    colorTextSecondary: '#665e55',
    colorBorder: '#e6e1d8',
    colorBorderSecondary: '#e6e1d8',
    colorPrimaryBg: '#ccfbf1',
    borderRadius: 10,
    borderRadiusLG: 14,
    controlHeight: 40,
    fontFamily:
      "'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
  components: {
    Layout: {
      bodyBg: '#f5f4f0',
      headerBg: '#ffffff',
      siderBg: '#ffffff',
    },
    Menu: {
      itemBg: 'transparent',
      itemSelectedBg: '#ccfbf1',
      itemSelectedColor: '#0f766e',
      itemHoverBg: '#faf9f6',
      itemBorderRadius: 10,
      itemHeight: 42,
      itemMarginInline: 8,
      groupTitleColor: '#665e55',
    },
    Card: { borderRadiusLG: 14 },
    Table: {
      headerBg: '#faf9f6',
      headerColor: '#665e55',
      rowHoverBg: '#faf9f6',
    },
  },
};

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { retry: 1, staleTime: 30_000 },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ConfigProvider theme={dashboardTheme}>
      <QueryClientProvider client={queryClient}>
        <AntApp>
          <AuthProvider>
            <App />
          </AuthProvider>
        </AntApp>
      </QueryClientProvider>
    </ConfigProvider>
  </StrictMode>,
);
