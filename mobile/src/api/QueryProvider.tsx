import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { asyncPersister, CACHE_BUSTER } from './persister';
import { CACHE_MAX_AGE, queryClient } from './queryClient';

/**
 * Devtools are web-only (they touch `document`/`window` and pull in
 * react-dom). Importing `@tanstack/react-query-devtools` unconditionally
 * ships that DOM code into the native Hermes bundle and can blank/crash
 * Expo Go on Android/iOS. Use the browser devtools when running
 * `expo start --web` instead.
 *
 * `PersistQueryClientProvider` restores the disk cache on launch and writes it
 * back on change, so screens keep showing last-known data while the API is
 * unreachable.
 */
export function QueryProvider({ children }: { children: React.ReactNode }) {
  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: asyncPersister,
        maxAge: CACHE_MAX_AGE,
        buster: CACHE_BUSTER,
      }}
    >
      {children}
    </PersistQueryClientProvider>
  );
}