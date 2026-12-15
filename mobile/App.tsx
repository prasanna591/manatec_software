import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AppErrorBoundary } from './src/components/AppErrorBoundary';
import { AuthProvider } from './src/auth/AuthContext';
import { QueryProvider } from './src/api/QueryProvider';
import RootNavigator from './src/navigation/RootNavigator';
import { initTelemetry } from './src/telemetry';

initTelemetry();

export default function App() {
  return (
    <AppErrorBoundary>
      <SafeAreaProvider>
        <QueryProvider>
          <AuthProvider>
            <RootNavigator />
            <StatusBar style="dark" />
          </AuthProvider>
        </QueryProvider>
      </SafeAreaProvider>
    </AppErrorBoundary>
  );
}