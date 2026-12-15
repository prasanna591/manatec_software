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
    colorPrimary: '#1d4ed8',
    colorInfo: '#0369a1',
    colorSuccess: '#15803d',
    colorWarning: '#b45309',
    colorError: '#ca2323',
    colorBgLayout: '#f1f5f9',
    colorBgContainer: '#ffffff',
    colorText: '#0f172a',
    colorTextSecondary: '#617187',
    colorBorder: '#e2e8f0',
    colorBorderSecondary: '#e2e8f0',
    colorPrimaryBg: '#dbeafe',
    borderRadius: 10,
    borderRadiusLG: 14,
    controlHeight: 38,
    fontFamily:
      "'Outfit', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
  },
  components: {
    Layout: {
      bodyBg: '#f1f5f9',
      headerBg: '#ffffff',
      siderBg: '#ffffff',
    },
    Menu: {
      itemBg: 'transparent',
      itemSelectedBg: '#dbeafe',
      itemSelectedColor: '#1d4ed8',
      itemHoverBg: '#f8fafc',
      itemBorderRadius: 10,
      itemHeight: 40,
      itemMarginInline: 8,
      groupTitleColor: '#617187',
    },
    Card: { borderRadiusLG: 14 },
    Table: {
      headerBg: '#f8fafc',
      headerColor: '#475569',
      rowHoverBg: '#f8fafc',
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
