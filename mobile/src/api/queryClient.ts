import { QueryClient } from '@tanstack/react-query';

/**
 * How long a cached response stays in memory *and* on disk. Must be >= the
 * persister's `maxAge` (see `persister.ts`) or restored data is garbage
 * collected before it can be shown offline.
 */
export const CACHE_MAX_AGE = 24 * 60 * 60 * 1000; // 24 hours

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000, // 30 seconds
      gcTime: CACHE_MAX_AGE,
      retry: 1,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
    },
  },
});