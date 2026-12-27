# Manatec Digital — Mobile Application (End-to-End)

This is the end-to-end guide to the **employee mobile app** under `mobile/`: how it is
built, how it boots, how a session lives and dies, how it talks to the API, how it
survives a dropped LAN, how it is tested and shipped, and how to debug it.

It is the companion to:

| Document | Covers |
| --- | --- |
| **this file** | architecture, setup, auth/session, data layer, offline, testing, build, troubleshooting |
| `docs/mobile-app-pages.md` | page-by-page view scope (every screen, top to bottom) and the design system reference |
| `docs/backend.md` | full backend API + feature reference (every router, endpoint, permission, model, workflow) |
| `docs/BUILD-LOG.md` | the chronological build history and *why* each decision was made |
| `Manatec-FRS.md` | the product requirement specification |
| `AGENT.md` | repo-wide architecture + backend contract (`Module:action`, error envelope) |

- **App name:** `Manatec Digital` (`mobile/app.json`), slug `manatec-digital`, v1.0.0.
- **Platforms:** Android, iOS primary; web supported as preview/dev shell (not hardened for production token storage).
- **Audience:** plant-floor workers, team leads, department users (Stores, Purchase,
  Planning, HR, security/gate) and administrators — plus the developers maintaining it.

---

## 1. Stack

| Layer | Choice | Version |
| --- | --- | --- |
| Framework | Expo (managed) | `~57.0.34` |
| Runtime | React Native | `0.86.3` |
| UI | React | `19.2.3` |
| Language | TypeScript | `~6.0.3` |
| Navigation | React Navigation (native-stack + bottom-tabs) | `v7.x` |
| Server state | TanStack React Query (+ persist-client) | `^5.104` |
| On-device storage | `expo-secure-store` (tokens), `@react-native-async-storage/async-storage` 2.2.0 (profile + query cache) | — |
| Icons | `@expo/vector-icons` (Ionicons only) | `^15.0.2` |
| Notifications / files | `expo-notifications`, `expo-document-picker`, `expo-file-system`, `expo-sharing` | SDK 57 |
| Tests | Jest via `jest-expo` | `~29.7.0` / `~57.0.6` |

No animation/gesture libraries are used. Motion is hand-rolled on the RN `Animated`
API in `src/motion.ts` (see §12). The UI is deliberately one component library + one
token set so the app reads as a single system.

> **Expo version pinning.** `mobile/AGENTS.md` requires reading the exact versioned
> docs at <https://docs.expo.dev/versions/v57.0.0/> before writing any Expo-API code.
> SDK 57 moved several APIs; do not rely on memory.

---

## 2. Prerequisites

- **Node** 20+ and npm.
- **Expo Go** app on a physical device, or an Android emulator / iOS simulator.
- The **backend running on port 8099** (see repo root `Makefile` / `README`):
  `uvicorn app.main:app --host 0.0.0.0 --port 8099 --reload`.
- Phone and dev machine on the **same Wi-Fi LAN** (the app derives the API host from
  Metro — see §5).

---

## 3. Repository layout

```
mobile/
├── App.tsx                     # providers + i18n + navigator
├── index.ts                    # registerRootComponent(App)
├── app.json                    # Expo config (name, icons, plugins, EAS placeholders)
├── eas.json                    # EAS build profiles
├── package.json                # deps/scripts
├── tsconfig.json
├── scripts/check-openapi.mjs   # client path <-> backend OpenAPI contract check
├── __tests__/                  # Jest unit tests (6 suites, 41 tests)
└── src/
    ├── config.ts               # API base resolution
    ├── theme.ts                # tokens + formatters
    ├── motion.ts               # reduced-motion-aware animation helpers
    ├── unread.ts               # unread badge store
    ├── i18n.tsx                # English/Tamil strings + provider
    ├── push.ts                 # Expo push registration/response handling
    ├── telemetry.ts            # optional Sentry bootstrap (no hard dep)
    ├── api/                    # client/types/hooks/queryClient/persister/download
    ├── auth/                   # AuthContext, session, storage, permissions, profileCache
    ├── components/             # ui.tsx + AppErrorBoundary
    ├── hooks/                  # useRefreshOnFocus
    ├── navigation/             # RootNavigator + services registry + WebShell
    └── screens/                # 21 screen files (see docs/mobile-app-pages.md)
```

---

## 4. Setup & running

```bash
# from the repo root
make backend            # or: cd backend && uvicorn app.main:app --host 0.0.0.0 --port 8099 --reload

# in another terminal
cd mobile
npm install             # first time only
npx expo start --host lan   # LAN mode so a phone can derive the API host
```

Then open the QR in Expo Go, or press `a` for the Android emulator / `i` for iOS.

### Scripts (`mobile/package.json`)

| Script | Command | Use |
| --- | --- | --- |
| `start` | `expo start` | dev server |
| `android` | `expo start --android` | dev server + emulator |
| `ios` | `expo start --ios` | dev server + simulator |
| `web` | `expo start --web` | browser preview |
| `test` | `jest` | unit tests |
| `test:watch` | `jest --watch` | watch mode |
| `typecheck` | `tsc --noEmit` | type gate |
| `check:api` | `node scripts/check-openapi.mjs` | client/OpenAPI contract check |

### Environment override

Set `EXPO_PUBLIC_API_URL` to force the API base (wins over all auto-detection):

```bash
EXPO_PUBLIC_API_URL=http://192.168.1.20:8099/api/v1 npx expo start --host lan
```

### A note on port 8099

This repository binds the backend to **8099** (`make backend`, default config). The
port is hard-coded into the mobile resolution fallbacks and the web default in
`src/config.ts:28,36,42,52`; if you move the backend, update those (or set
`EXPO_PUBLIC_API_URL`).

---

## 5. Configuration & API resolution

`mobile/src/config.ts` resolves the API base **at module load** into `API_BASE`, which
`client.ts` prefixes onto every request path.

Resolution order (`resolveApiBase()`, config.ts:24):

| # | Condition | Result |
|---|---|---|
| 1 | `EXPO_PUBLIC_API_URL` set | that value (trailing slash stripped) |
| 2 | Web dev (`__DEV__`) | `http://localhost:8099/api/v1` |
| 2b | Web prod bundle (same-origin) | `${origin}/api/v1` (or `/api/v1`) |
| 3 | Metro host derivable | `http://<metro-host>:8099/api/v1` in dev, `https://...` in production builds |
| 4 | Android emulator, no host (dev) | `http://10.0.2.2:8099/api/v1` |
| 5 | Fallback | `http://127.0.0.1:8099/api/v1` in dev (warns) |

The Metro host is read from `Constants.expoConfig?.hostUri` → `Constants.platform?.hostUri`
→ `Constants.linkingUri` → `Constants.experienceUrl`, via `hostFromUri()` (config.ts:13),
which strips the scheme, takes the host before `:` or `/`, handles bracketed IPv6, and
returns `null` for loopback/`localhost`/`::1` (pointless on a device).

**Why:** on a real device `127.0.0.1` is the device itself, so the physical LAN IP must
be used. `--host lan` makes Metro advertise that IP in `hostUri`; the app swaps Metro's
port for 8099. On web, `hostUri` points at the Metro dev server, *not* the API, so web is
special-cased to `localhost`.

**HTTPS enforcement:** In production builds (`__DEV__ === false`), `EXPO_PUBLIC_API_URL`
must use `https://` — `resolveApiBase()` throws otherwise. Dev builds allow `http://` for
LAN testing.

**Certificate pinning:** Production builds must use valid TLS certificates. If the
backend uses self-signed certificates, they must be pinned via native modules
(OkHttp on Android, NSURLSession on iOS). See `src/config.ts` `CERTIFICATE_PINNING_NOTE`
for details.

`hostFromUri` and `resolveApiBase` are exported so `__tests__/config.test.ts` can pin the
behaviour.

---

## 6. Application bootstrap & architecture

Entry: `index.ts` → `registerRootComponent(App)`.

`App.tsx:9` nests providers in a deliberate order:

```
AppErrorBoundary          # crashes anywhere below never brick the device
└── SafeAreaProvider      # notch / status-bar insets
    └── QueryProvider     # React Query + disk persistence (PersistQueryClientProvider)
        └── AuthProvider  # session lifecycle, RBAC, offline flag
            ├── RootNavigator
            └── StatusBar
```

- **`AppErrorBoundary`** (`components/AppErrorBoundary.tsx`) catches render-time throws,
  shows a branded "RUNTIME ERROR" screen with the component stack in `__DEV__`, and a
  **Reload app** button. It never swallows an error silently.
- **`QueryProvider`** (`api/QueryProvider.tsx`) wraps `PersistQueryClientProvider` with the
  shared `queryClient` and `asyncPersister`, so the disk cache hydrates on launch (§9).
- **`AuthProvider`** (`auth/AuthContext.tsx`) owns tokens, `user`, `initializing`,
  `authError`, `offline`, and the RBAC helpers; it also registers the client's 401 and
  token-refresh callbacks.
- **`RootNavigator`** (`navigation/RootNavigator.tsx`) picks one of four root states
  (§10) from `useAuth()`.

---

## 7. Authentication & session lifecycle

### 7.1 Token storage

| Data | Store | Key |
| --- | --- | --- |
| access token | SecureStore (native) / localStorage (web) | `manatec.access_token` |
| refresh token | SecureStore (native) / localStorage (web) | `manatec.refresh_token` |
| last good profile | AsyncStorage | `manatec.cached_profile` |
| React Query disk cache | AsyncStorage | `manatec.query-cache` |

`auth/storage.ts` uses SecureStore on native. Web preview falls back to `localStorage` for tokens (XSS-exposed; use only for local preview, not production web auth). Profile cache lives in AsyncStorage (not SecureStore) because long permission lists can exceed SecureStore's per-value size ceiling.

### 7.2 Login

`signIn(username, password)` → `api.login` (`client.ts:312`) sends an
`application/x-www-form-urlencoded` `POST /auth/login` with `grant_type=password`. On
success the provider stores both tokens, caches the profile, sets `user`, and clears
`offline`. A failure surfaces `authError` and re-throws (the login screen shows it).

### 7.3 Access-token refresh (rotation-safe)

The backend issues short-lived access tokens plus a **rotating** refresh token: every
`POST /auth/refresh` returns a *new* refresh token and retires the old one (reuse is
detected server-side). The client therefore **must persist the new pair on every
refresh** — `setTokenRefreshHandler` (registered in `AuthContext.tsx:202`) writes them
back to storage.

`refreshAccessToken()` (`client.ts:201`) is:

- **single-flight** — concurrent callers share one in-flight promise (`refreshInFlight`),
  so a screen with 5 parallel queries triggers exactly one refresh;
- **one-shot per failure** — a failure is not retried internally, so a dead refresh token
  cannot loop;
- **classified** — it records *why* it failed in `lastRefreshFailure` (`'network'` vs
  `'auth'`), which the bootstrap uses to tell an offline blip from a dead token.

### 7.4 Request-time renewal

`request()` (`client.ts:283`) renews **proactively** and **reactively**:

- **Proactive:** if the access token expires within `REFRESH_LEEWAY_SECONDS = 120`, it
  refreshes *before* sending, so a request never races the clock (using a
  dependency-free JWT decode, `secondsUntilExpiry`, since Hermes has no universal `atob`).
- **Reactive:** if the server answers `401` despite that (token revoked before its `exp`),
  it refreshes once and replays the request (`isRetry`).
- If it still gets a `401`, it calls the registered `onUnauthorized` handler, which the
  provider wires to `invalidate()` — dropping straight to the login screen exactly once.

### 7.5 Bootstrap states

On launch, `bootstrap()` (`AuthContext.tsx:70`) restores tokens and decides the root state
under a `BOOTSTRAP_TIMEOUT_MS = 10000` guard:

| Situation | Result |
| --- | --- |
| No stored tokens | `user = null` → **Login** |
| Refresh succeeds → `me` loads | `user`, profile cached → **Main tabs** |
| Refresh fails, failure is `'network'`, cached profile exists | hydrate cached `user`, `offline = true` → **Main tabs (offline)** |
| Refresh fails, failure is `'auth'` | clear session → **Login** |
| Bootstrap times out / `ApiError status 0`, cached profile exists | cached `user`, `offline = true` → **Main tabs (offline)** |
| Bootstrap times out / network error, no cached profile | `authError` → **Offline gate** |
| Any other error | clear session → **Login** |

The cached session only affects what is **shown**; every mutation still has to reach the
server, so a stale cache can never widen what a role is *allowed* to do.

### 7.6 Sign-out paths

| Call | Server call | Local effect |
| --- | --- | --- |
| `signOut()` | `DELETE /push/token` + `POST /auth/logout` (best-effort, parallel) | unregister push token; clear tokens, profile, biometric keys, push-token storage key, query cache (memory + disk), unread badge |
| `signOutAll()` | `DELETE /push/token` + `POST /auth/logout-all` (best-effort) | same, revokes every device |
| `invalidate()` | `DELETE /push/token` (best-effort) | same as `signOut` (used on 401) |

Sign-out never blocks on the server: revocation calls run via `Promise.allSettled`
while `clearSession()` wipes local state immediately. `api.logout` swallows network
errors, and the persisted React Query cache (`manatec.query-cache` via
`asyncPersister.removeClient()`) plus the stored push token are always removed, so
shared-device users can never see the previous session's data.

---

## 8. Authorization (RBAC)

The server is the source of truth. Grants are `Module:action` strings returned with the
session; the app **never** gates on `user.role` (`auth/permissions.ts:61`).

- `Action` = `view | create | edit | approve | export | delete`.
- `MODULES` (`auth/permissions.ts`) mirrors the backend seed list: Home, Dashboard,
  Orders, Orders.Intel, Planning, Logistics, Engineering, Customers, Employees,
  Attendance, Holidays, Expenses, Overtime, Helpdesk, Directory, Approvals,
  Notifications, Reports, Admin, Analytics, Robots, Visits, BuyerTracking, Guests.
- Helpers: `can(user, module, action)`, `canGrant(user, "Module:action")`,
  `hasModule(user, module)`, `anyAction(user, module)`.
- `useAuth()` exposes `can`, `hasModule`, `canAny` bound to the current user.

UI behaviour: a screen without `Module:view` renders `AccessDenied`; mutating controls
are hidden/disabled without the matching action; each tab stack only mounts service
routes the role can reach (`TabStack` filters `SERVICES` by `can(service.perm, 'view')`,
`RootNavigator.tsx:131`). The server still enforces every call, so the UI
can never claim a right the API would deny (and a `403` names the missing grant via
`ApiError.requiredPermission`).

---

## 9. Data layer

### 9.1 HTTP client (`api/client.ts`)

- `fetchWithTimeout` (`client.ts:100`) aborts after `REQUEST_TIMEOUT_MS = 8000`; an abort
  becomes `ApiError(0, …, 'TIMEOUT')`, any other throw becomes `ApiError(0, …, 'NETWORK')`.
  Both messages name the resolved `API_BASE`, which is what makes misconfiguration obvious.
- Every non-`auth/*` call goes through `request<T>()`, which attaches the bearer token,
  renews on the leeway, and parses the error envelope.
- `api.login` and `api.logout` are the two exceptions that use the raw fetch (they run
  before/after a session exists).

### 9.2 Error model

`ApiError` (`client.ts:76`) carries `status`, `code`, optional `requiredPermission`,
`current` (for conflicts), and `retryable`. Codes are mapped from HTTP status
(`STATUS_CODE_MAP`, client.ts:63):

| Status | Code | Meaning |
| --- | --- | --- |
| 0 | `NETWORK` | unreachable (DNS/refused) |
| 0 | `TIMEOUT` | exceeded 8 s |
| 400 / 422 | `VALIDATION` | bad input |
| 401 | `UNAUTH` | session gone → drop to login |
| 403 | `DENIED` | missing grant (carries `requiredPermission`) |
| 404 | `NOT_FOUND` | — |
| 409 | `CONFLICT` | concurrent edit (carries `current`) |
| 429 | `RATE_LIMITED` | back off |
| 500 | `SERVER` | — |
| 503 | `UNAVAILABLE` | — |

`parseError` (client.ts:257) reads the standard envelope `{error:{code,message,
required_permission,current,retryable}}` and falls back to the legacy `{detail}` shape.

`auth/session.ts` turns errors into user-facing intent: `isSessionExpired`, `isOffline`,
`isConflict`, `missingPermission`, and `messageOf` (which special-cases every code).

### 9.3 Endpoint inventory

The `api` object (`client.ts:311`) exposes one typed method per backend endpoint, grouped
by domain:

| Domain | Examples |
| --- | --- |
| Auth | `login`, `refresh`, `me`, `sessions`, `logout`, `logoutAll` |
| Dashboard | `dashboardOverview`, `dashboardDepartments`, `dashboardActivities`, `dashboardEmployees` |
| Tasks | `myTasks`, `setTaskStatus` |
| Notifications | `notifications`, `unreadCount`, `markRead` |
| HR | `attendanceToday/Me/Roster`, `attendanceCheckIn/Out`, `leaveBalances/My/Approvals`, `leaveApply/Approve/Reject` |
| Guests | `guests`, `guestRegister`, `guestAdmit`, `guestCheckout` |
| Notices | `notices`, `postNotice` |
| Visits | `visits`, `visitSummary`, `visit`, `createVisit`, `moveVisit`, `addVisitNote`, `closeVisit`, `buyerTracking`, `pingVisitLocation` |
| Training | `trainingSessions`, `trainingSession`, `createTrainingSession`, `setTrainingSessionStatus`, `trainingFeedbackForms`, `createTrainingFeedbackForm`, `publishTrainingFeedbackForm`, `pendingTrainingFeedback`, `submitTrainingFeedback`, `trainingFeedbackResponses` |
| Common | `documents(+upload/download)`, `chat(contacts/conversations/messages)`, `taskAttachments(+upload/download)`, `pushToken(register/revoke)` |
| Removed from mobile scope | catalog/inventory/procurement/purchase reqs/production/quotes/quality/machines/material-requests/stock-search endpoints are not used by the mobile app |
| Search | `search` |

All response/request types live in `api/types.ts`; hooks derive their types from the
client via `ReturnType`/`Parameters` so the layers cannot drift (`hooks.ts:32`).

### 9.4 React Query layer (`api/hooks.ts`, `api/queryClient.ts`)

- **Defaults** (`queryClient.ts:10`): `staleTime 30s`, `gcTime = CACHE_MAX_AGE (24h)`,
  `retry 1`, `refetchOnWindowFocus false`, `refetchOnReconnect true`.
- **Query keys**: one central registry (`queryKeys`, `hooks.ts:42`). Screens must
  invalidate through these keys, never hand-written arrays — a typo would silently leave
  a list stale.
- **Hooks**: a `useXxx` query and `useXxxYyy` mutation per endpoint group. Mutations
  invalidate the affected keys via `queryClient.invalidateQueries`, and some optimistically
  patch list caches (`setQueryData`, e.g. `useSetTaskStatus`, `useMoveVisit`).
- **Gated reads** pass `{ enabled: can(...) }` (or `enabled: id > 0`, or
  `enabled: q.length >= 2` for searches) so a denied/empty input issues no request.
- **Focus refetch**: native has no window focus, so screens call
  `useRefreshOnFocus(refetch)` (`hooks/useRefreshOnFocus.ts`), which skips the first focus
  (the query already fetched on mount) and refetches on every later focus.

### 9.5 Offline persistence

- `persister.ts` writes successful query results to AsyncStorage under `manatec.query-cache`
  with a `CACHE_BUSTER` version. **Bump the buster when a persisted response shape changes**
  so incompatible cache is dropped on upgrade instead of rehydrated.
- `QueryProvider` hydrates that cache on launch (`maxAge = CACHE_MAX_AGE`), so a screen
  that has loaded once shows last-known data even on a cold start with no API.
- Only successful **queries** are persisted; **mutations are never replayed** — writes
  always require the server.
- `HomeScreen` shows an amber "Offline — showing saved data. Tap to retry." strip when
  `useAuth().offline` is set, and suppresses the redundant error banner in that state.

### 9.6 Unread badge store

`unread.ts` is a ~20-line module-level pub/sub (`setUnread`/`getUnread`/`subscribeUnread`)
so any screen that loads notifications can feed the Alerts tab badge without prop drilling.
`RootNavigator` subscribes via `useUnreadBadge()` (`RootNavigator.tsx:54`).

---

## 10. Navigation & deep links

`RootNavigator` picks exactly one root state (`RootNavigator.tsx:290`), in priority order:

1. **Splash** — `initializing` (dark logo + spinner).
2. **Offline gate** — `authError` set (stored session, API unreachable): logo, error
   banner, **Retry** (`reconnect`) and **Sign in with a different account** (`signOut`).
   Renders *without* a `NavigationContainer` (there is no navigator to host yet).
3. **Login** — `!user`: `LoginScreen` inside a `SafeAreaView` shell (so it is never hidden
   behind the notch).
4. **Main tabs** — authenticated: `NavigationContainer` + `MainTabs`.

### Bottom tabs (4)

There is no Work tab — services are distributed across the tab stacks
(`mobile/src/navigation/services.ts`):

| Tab | Root screen | Service sub-screens (permission-gated) |
| --- | --- | --- |
| Home | `HomeScreen` | Attendance, Leave, Shifts, Holidays, Visits |
| Tasks | `TasksScreen` | TrainingFeedback |
| Alerts | `NotificationsScreen` (unread badge) | Notices, Helpdesk, Chat |
| Profile | `ProfileScreen` | Expenses, Overtime, Directory, Guests, Documents |

Each tab is a native stack (`TabStack`): the root screen plus its service screens,
mounted only when the role holds the matching `view` grant. `ServicesScreen` exists as
a grouped launcher but the primary navigation is the 4-tab layout; on wide web builds
`WebShell` hosts the same screens flat.

### Deep links

Prefixes: `manatec://` and `https://manatec.app` (`linking` in `RootNavigator.tsx`).
Native paths: `home`, `tasks`, `notifications`, `profile`, `chat`, `documents`, and
`work/{attendance,leave,shifts,holidays,visits,training-feedback,notices,helpdesk,
expenses,overtime,directory,guests}`. (Wide-web builds use a flat `webLinking` map.)
Login is intentionally **not** deep-linkable — the login screen renders outside
`NavigationContainer`, so `manatec://login` lands on whatever the session already shows.
`linking` owns URL handling; no second raw `Linking` listener is registered (it would
duplicate navigation and leak).

---

## 11. Design system

The authoritative token/component reference is **`docs/mobile-app-pages.md` §2**. In
brief:

- **Tokens** (`src/theme.ts`): brand blues, surfaces, borders, WCAG-AA-checked text,
  status colours (+ `*Soft` tints), spacing `xs…xxl`, one radius scale, touch sizes,
  typography roles, and helpers (`withAlpha`, `accentFor`, `card`, `elevation`,
  `priorityColor`, `tabularNums`).
- **Formatters** (`theme.ts`): `formatDate`/`formatDateTime` render **Asia/Kolkata (IST)**
  via `timeZone:'Asia/Kolkata'` (normalising naive UTC backend strings so every device
  agrees); `formatCurrency` uses `₹` + Indian grouping; `NOT_SET` renders "Not set".
- **Components** (`components/ui.tsx`): `Card`, `Button`, `Badge`, `PriorityChip`,
  `Monogram`, `StatTile`, `Meter`, `KeyValue`, `Chip`, `OptionRow`, `Stepper`, `Field`/
  `TextField`, `Row`, `Divider`, `EmptyState`, `ErrorBanner`, `SuccessBanner`,
  `AccessDenied`, `Skeleton` families, `Loading`.
- Every screen renders the same six states: loading skeleton, empty, error (retry),
  forbidden, success flash, pull-to-refresh.

---

## 12. Motion & accessibility

Motion lives in `src/motion.ts` and **only ever carries meaning**:

- `useReducedMotion()` mirrors the OS **Reduce Motion** setting (and subscribes to changes).
- `usePressFeedback()` — a 90 ms scale dip on press-in.
- `ripple(color)` — Android-only Material ripple (inert object on iOS so call sites spread
  it unconditionally).
- `useEnter()` — one-shot opacity fade for banners/sheets.

All animation routes through `useReducedMotion`, which falls back to an instant state swap.
Controls carry `accessibilityRole`/`accessibilityLabel`/hints; toggles expose
`accessibilityState`; skeletons are `accessibilityRole="progressbar"`.

---

## 13. Screens

There are **21 screen files** under `src/screens/` (some host both a tab and a route, e.g.
`NotificationsScreen` is the Alerts tab, `HomeScreen` the Home tab). Every screen, its
permission gate, layout, data and states are documented page-by-page in
**`docs/mobile-app-pages.md` §3–§5`** — keep that file as the single screen reference and
update it alongside this one when behaviour changes.

Boot/shell screens (`Splash`, `OfflineGate`) and `LoginScreen` are wired by `RootNavigator.tsx`.
Current in-scope screen files include `DocumentsScreen.tsx` (vault) and `ChatScreen.tsx` (team chat);
task photo/attachments are handled inside `TasksScreen.tsx`. Removed from scope: catalog/inventory/procurement/production/quality/machines/material-requests/quotes screens.

---

## 14. Testing

- Framework: **Jest via `jest-expo`** (`"jest": {"preset": "jest-expo"}`). Because
  jest-expo wires its own Babel preset, there is **no `babel.config.js`** — adding one
  breaks the transform.
- Tests live in `mobile/__tests__/`:

| Suite | Covers |
| --- | --- |
| `permissions.test.ts` | `can`/`hasModule`/`anyAction` grant logic |
| `theme.test.ts` | formatters, IST normalisation, colour helpers |
| `config.test.ts` | `hostFromUri` / `resolveApiBase` (mocks `expo-constants` `hostUri`) |
| `profileCache.test.ts` | profile cache read/write/clear (mocks AsyncStorage) |
| `client401.test.ts` | 401 → refresh → replay, dead-token drop-to-login |
| `session.test.ts` | error classification (`auth/session.ts`) |

Run:

```bash
cd mobile
npx jest            # or npm test
npx tsc --noEmit    # type gate
```

41 tests across 6 suites are expected to pass. `tsconfig.json` includes `"types": ["jest"]`
so `describe`/`it` type-check.

---

## 15. Build & release

The project is a managed Expo app (`app.json`), so builds go through **EAS** in production:

```bash
npx expo export --platform android   # local bundle smoke-test (no native build)
npx eas build --platform android     # cloud build (requires an Expo account/eas.json)
npx eas build --platform ios
npx eas submit ...
```

`app.json` config of note: name `Manatec Digital`, portrait, light UI style, iOS
tablet support, Android adaptive icon set, `predictiveBackGestureEnabled: false`, and
plugins `expo-secure-store` + `expo-font`.

`npx expo export --platform android` is the quick verification that the whole module graph
bundles cleanly under Hermes (it reports the module count, e.g. ~958 modules) — run it
after any dependency or import change.

---

## 16. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| App can't reach the API on a physical device | Metro not advertising the LAN IP. Start with `npx expo start --host lan`, or set `EXPO_PUBLIC_API_URL=http://<lan-ip>:8099/api/v1`. Check the device and dev machine share Wi-Fi and the backend is `--host 0.0.0.0`. |
| "Cannot reach the server at …" banner | The message names the resolved `API_BASE`; verify that host/port is reachable (the backend is on **8099**). |
| Requests go to `127.0.0.1` and fail on device | No usable Metro host was derived (see the `[config]` warning). Same fix as above. |
| Web preview requests hit the Metro server | Should not happen — web is special-cased to `localhost:8099/api/v1`. Confirm you are not overriding with `EXPO_PUBLIC_API_URL`. |
| Booted to Login after a cold start despite a stored session | The refresh token was rejected `'auth'` (or no cached profile). This is the correct secure behaviour; the offline path only survives a `'network'` failure with a cached profile. |
| Stuck on the Offline gate | API unreachable and no cached profile. Tap **Retry** once the backend is up, or **Sign in with a different account**. |
| Cached data looks stale after a backend response-shape change | Bump `CACHE_BUSTER` in `api/persister.ts` so the old disk cache is dropped. |
| `expo export` fails after import changes | A native/DOM-only dep leaked into the bundle. Devtools are web-only (see the note in `api/QueryProvider.tsx`); keep `@tanstack/react-query-devtools` out of the native graph. |
| Jest fails to transform | Do **not** add `babel.config.js`; `jest-expo` provides the preset. |

---

## 17. Conventions & where to change things

- **Add an endpoint:** method in `api/client.ts` → type in `api/types.ts` → hook + query
  key in `api/hooks.ts` → consume via `hooks.ts` in the screen. Never call `fetch`
  directly from a screen; only `ProfileScreen` uses the raw client on purpose (live
  session lists must not be cached).
- **Add a screen:** file in `src/screens/` → route in `RootNavigator.tsx` `SERVICE_ROUTES`
  (with its `perm` in `SERVICES`) → deep-link path in `linking`.
- **Change a permission gate:** update `auth/permissions.ts` `MODULES` to match the backend
  seed, then gate with `can(module, action)`.
- **Change a token/refresh rule:** `api/client.ts` (leeway, timeout, failure
  classification) — and mirror any behaviour change in `AuthContext.bootstrap`.
- **Change a cached response shape:** bump `CACHE_BUSTER`.
- **Change design tokens:** `src/theme.ts` only; screens never hard-code brand values.

---

*Source of truth for behaviour is the code under `mobile/src/`. This document mirrors it;
update both together.*
