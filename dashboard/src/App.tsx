import { lazy, Suspense } from 'react';
import { Spin } from 'antd';

import { useAuth } from './auth/AuthContext';

const AppShell = lazy(() => import('./AppShell'));
const LoginPage = lazy(() => import('./pages/LoginPage'));

function LoadingScreen() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Spin size="large" />
    </div>
  );
}

export default function App() {
  const { user, initializing } = useAuth();

  if (initializing) return <LoadingScreen />;

  return (
    <Suspense fallback={<LoadingScreen />}>
      {user ? <AppShell /> : <LoginPage />}
    </Suspense>
  );
}
