# Manatec Digital — Mobile App Page-by-Page View Scope

This document is the page-by-page scope of the **mobile app** (`mobile/`, Expo SDK 57 /
React Native 0.86): what each screen shows, top to bottom, which permission gates it,
what data it reads, what actions it exposes, and every state it can be in. It is the
mobile companion to `docs/BUILD-LOG.md` and `Manatec-FRS.md`; the backend enforces every
permission, and the app only *hides* controls it cannot use.

- **Platform:** Android, iOS, and web (same codebase).
- **Audience:** plant-floor workers, team leads, department users (Stores, Purchase,
  Planning, HR, security/gate) and administrators.
- **Data contract:** `Module:action` permission grants returned with the session; server
  is the source of truth (`mobile/src/auth/permissions.ts`).

---

## 1. Navigation shell

The app boots into one of four root states, decided in `RootNavigator.tsx`:

| Root state | When | View |
| --- | --- | --- |
| **Splash** | Session is initialising | Dark logo splash + spinner |
| **Offline gate** | Stored session exists but API is unreachable | Logo, error banner, **Retry** / **Sign in with a different account** |
| **Login** | No valid session | `LoginScreen` inside a safe-area shell |
| **Main tabs** | Authenticated | Bottom tab navigator |

### Bottom tabs (4)

| Tab | Title | Screen | Notes |
| --- | --- | --- | --- |
| Home | `Home` | `HomeScreen` (+ nested service screens) | Personal cockpit + day services |
| Tasks | `My Tasks` | `TasksScreen` (+ nested service screens) | Assigned work + work services |
| Alerts | `Alerts` | `NotificationsScreen` (+ nested service screens) | Unread badge; notices/helpdesk/chat |
| Profile | `Profile` | `ProfileScreen` (+ nested service screens) | Account/language/push + self-service |

There is no separate Work tab. Services are distributed across the four tabs (see `mobile/src/navigation/services.ts` / `RootNavigator.tsx`).

### Service stacks

Each tab owns a native stack: a root screen plus permission-gated service screens.
`ServicesScreen` is available as a grouped services view in the mobile codebase; the
primary navigation is the 4-tab layout. Deep links route into the matching tab stack.
### Deep links (`manatec://` / `https://manatec.app`)

`home`, `tasks`, `notifications`, `profile`, `biometric`, `chat`, `documents`,
`work/attendance`, `work/leave`, `work/visits`, `work/guests`, `work/notices`,
`work/directory`, `work/expenses`, `work/helpdesk`, `work/holidays`, `work/overtime`,
`work/shifts`, `work/training-feedback`. (Web shell also maps `home/*` service paths.) Login is not deep-linkable.

---

## 2. Design system reference

Every screen is built from one token set (`mobile/src/theme.ts`) and one component
library (`mobile/src/components/ui.tsx`), so the app reads as a single system.

### Colour roles

- **Brand:** `primary #1d4ed8`, `primaryDark #1e3a8a`, `primaryDeep #172554` (dark hero),
  `primarySoft #dbeafe`.
- **Surfaces:** `bg #f1f5f9`, `card #ffffff`, `cardSoft/bgSoft #f8fafc`.
- **Lines:** `border #e2e8f0`, `borderStrong #cbd5e1`, `controlBorder #8e959e` (3:1 on
  card, outlines interactive controls only).
- **Text:** `text #0f172a`, `muted #617187`, `textLight #66707f`.
- **Status:** `danger`, `warn` (+`warnOnDark #fbbf24` for dark panels), `ok`, `info`,
  `violet`, `teal`, `orange`, `pink`, each with a matching `*Soft` tint.
- **Utility:** `overlay`, `skeleton`, `focusRing`.
  All foreground/background pairs are WCAG 2.1 AA checked; do not "restore" stock values.

### Scales

- **Spacing:** `xs 2 · sm 4 · md 8 · lg 16 · xl 24 · xxl 32`.
- **Radius (one scale):** `lg 14` cards/stat tiles · `md 10` controls/inputs/buttons ·
  `sm 6` mini-badges · `xl 20` hero panel · `pill 999` chips/badges/meters.
- **Touch:** `min 44` (default), `compact 36` (secondary control in a dense row).
- **Type:** `display 28/800` · `title 21/700` · `section 17/700` · `body 14` ·
  `bodyMuted 14` · `caption 12` · `overline 11/700` · `amount` (tabular) · `metric 20/800`.

### Shared components (`ui.tsx`)

`Card` (levels 1–3) · `SectionHeader` · `Button` (primary/secondary/danger, `compact`,
`icon`, `loading`) · `Badge` · `PriorityChip` · `Monogram` · `StatTile` · `Meter` ·
`KeyValue` · `Row` · `Divider` · `Chip` (selectable, optional `icon`) · `OptionRow` ·
`Stepper` · `Field` / `TextField` · `EmptyState` · `ErrorBanner` · `SuccessBanner` ·
`AccessDenied` · `Skeleton` / `ScreenSkeleton` / `ListSkeleton` / `DetailSkeleton` ·
`Loading`.

### Common states on every data screen

| State | Render |
| --- | --- |
| Loading | `*Skeleton` placeholders shaped like the real content |
| Empty | `EmptyState` with a title + one-line hint |
| Error | `ErrorBanner` with **Retry** |
| Forbidden | `AccessDenied` (module + action) |
| Success | `SuccessBanner` flash (per mutation) |
| Refreshing | Pull-to-refresh (`RefreshControl`, primary tint) |

### Motion & accessibility

Motion is meaning-only (`mobile/src/motion.ts`): `ripple` (Android), `usePressFeedback`
(90 ms scale dip), `useEnter` (banner fade). All respect the OS **Reduce Motion** setting
via `useReducedMotion`. Controls carry `accessibilityRole`, `accessibilityLabel`, and
hints; toggles expose `accessibilityState`.

### Formatters (`theme.ts`)

- `formatDate` / `formatDateTime` render **Asia/Kolkata (IST)**, normalising the
  backend's naive UTC strings so every device shows the same time.
- `formatCurrency` → `₹` with Indian grouping; `NOT_SET` → the word "Not set".
- `accentFor(seed)` picks a stable accent from `ACCENTS` so list rows differ by entity.

---

## 3. Screen inventory

| # | Screen | Route / file | Where | Permission gate |
| --- | --- | --- | --- | --- |
| 1 | Splash | `RootNavigator` | root | — |
| 2 | Offline gate | `RootNavigator` | root | stored session |
| 3 | Login | `LoginScreen` | root | — |
| 4 | Home | `HomeScreen` | Home tab | any; pulse reader vs `Dashboard:export` |
| 5 | My Tasks | `TasksScreen` | Tasks tab | own assignments (attachments allowed for assignee/creator/manager) |
| 6 | Attendance | `AttendanceScreen` | service | all |
| 7 | Leave | `LeaveScreen` | service | all (approve if `Leave:approve`) |
| 8 | My shift | `ShiftsScreen` | service | all |
| 9 | Holiday calendar | `HolidaysScreen` | service | all (manage gated by permission) |
| 10 | Visits | `VisitsScreen` | service | `Visits:view` |
| 11 | Guest visits | `GuestScreen` | service | `Guests:view` |
| 12 | Company notices | `NoticesScreen` | service | `Notifications:view` (post `Notifications:create`) |
| 13 | Training feedback | `TrainingFeedbackScreen` | service | `Training:view/create` as applicable |
| 14 | Expenses | `ExpensesScreen` | service | `Expenses:view/create/approve` |
| 15 | Overtime | `OvertimeScreen` | service | `Overtime:view/create/approve` |
| 16 | Helpdesk | `HelpdeskScreen` | service | `Helpdesk:view/create` |
| 17 | Directory | `DirectoryScreen` | service | `Directory:view` |
| 18 | Documents | `DocumentsScreen` | service | authenticated (upload gated by UI/action) |
| 19 | Messages / Chat | `ChatScreen` | service | authenticated active users |
| 20 | Alerts | `NotificationsScreen` | Alerts tab | all |
| 21 | Profile | `ProfileScreen` | Profile tab | all (language, push toggle, sessions) |
| 22 | Biometric | `BiometricScreen` | standalone route | — |

Out of scope / removed from mobile: Catalog, Inventory, Material requests, Procurement, Production, Quality, Machines, Quotations and the related mobile screens/routes/hooks.

## 4. Page-by-page views

### 1 · Splash

- **Purpose:** cover session restore. **Layout:** `primaryDark` full-bleed; centred logo
  (96 px, r24), wordmark "Manatec Digital" (18/800 white), spinner. **States:** only.

### 2 · Offline gate

- **Purpose:** keep a stored session alive across a network blip instead of dumping the
  user to login. **Layout (centred):** logo 72 (r18) → title "Can't reach the server" →
  `ErrorBanner` → primary **RETRY** → text link **Sign in with a different account**.
- **Actions:** Retry (`reconnect`), Sign out (`signOut`). **Gate:** shown only when a
  session exists but the API call failed.

### 3 · Login

- **Purpose:** authenticating a plant user. **Layout:** dark `primaryDark` hero (two
  translucent blobs, logo 68 r18 bordered, "Manatec Digital", "Plant operations, in your
  pocket") → rounded white sheet (`xl` corners, pulled up over the hero, keyboard-aware).
- **Sheet, top→bottom:** "Sign in" (`title`) + hint → `ErrorBanner` (auth or local) →
  **Username** field → **Password** field with a `SHOW`/`HIDE` toggle → primary **Sign in**
  (`loading` while signing in) → *dev only* **DEMO ACCOUNTS** grid (admin, manager,
  stores, purchase, planner, hr) that fills credentials.
- **Validation:** both fields required (local error). **States:** idle, submitting,
  server error.

### 4 · Home

- **Purpose:** the personal cockpit — "what is mine today". **Layout (scroll, refresh):**
  1. **Hero** (`primaryDeep`, `xl`, overflow hidden, two faint white orbs):
     meta row **MANATEC DIGITAL** + today's date → greeting ("Good morning/afternoon/
     evening, {first name}") → `ROLE · employee code` → **three KPI tiles**
     (`Open tasks`, `Approvals`, `Unread`), each an icon disc + big tabular number +
     label; tiles with a pending value turn `warnOnDark` and press-scale. Tapping a tile
     goes to Tasks or Alerts.
  2. **In progress / Your work** — the single current/in-progress task (title,
     priority chip, description, status badge, source ref, **Update progress** → Tasks),
     or an all-clear row when nothing is assigned.
  3. **Urgent (n)** — only if present: a list of urgent notices (dot + title + ref).
  4. **Plant pulse** — labelled metrics with `Meter`s (production completion, inventory
     health) and rows (open orders, delayed orders, material alerts; delayed/alerts turn
     `danger`). Non-managers see **"Plant pulse (read-only)"** plus an informational note;
     managers (`Dashboard:export`) can drill in.
- **Data:** my tasks, notifications, plant KPIs. **States:** loading, error, empty,
  read-only pulse.

### 5 · My Tasks

- **Purpose:** everything assigned to me. **Layout:** filter chips **Active (n) / All (n) /
  Done (n)** → optional `ErrorBanner` → list of task `Card`s.
- **Task card:** title (×2) + right-aligned priority chip and status badge (open / in
  progress / done / cancelled tones) → description (×3) → meta row (`type · source_ref ·
  Due/Overdue {date}`, overdue in `danger`) → actions: **Start** (→ in_progress, unless
  in progress/done) and **Complete** (→ done) or **Reopen** (→ open). Busy row disables
  its buttons.
- **States:** loading skeleton, empty ("Nothing outstanding. Enjoy the calm."), error +
  retry, refreshing. Refetches on tab focus.

### 7 · Attendance

- **Purpose:** daily check-in/out + team roster. **Layout (list, refresh):**
  1. **Today** `Card` (dark): date (`title`, white) + hours worked/`No hours logged yet`
     → status `Badge` (tone by status) → check-in → check-out `TimeBox` row with an arrow
     → contextual button: **Check in** (absent), **Check out** (present), or "Day closed.
     See you tomorrow." (checked_out).
  2. **Roster** card (when returned): department presence.
  3. **History** — one row per day: status dot, date, `in → out · duration`, right-aligned
     status text (checked_out shows "Done").
- **States:** loading, empty ("Your check-ins will appear here."), error.

### 8 · Leave

- **Purpose:** balances, apply, approvals. **Layout (scroll, refresh):**
  1. **Balances** — per leave type (casual/sick/earned/other) with used vs available.
  2. **Apply** — toggled form: leave **type** (chips) → **from/to** dates → **reason** →
     submit. Validation: valid range with "to" ≥ "from".
  3. **Awaiting your approval (n)** — only when you have `Leave:approve`: request cards
     with **Approve** / **Reject**.
  4. **My requests (& approvals)** — my requests with status badges (`PENDING DEPT`,
     `PENDING HR`, `APPROVED`, `REJECTED`, `CANCELLED`).
- **States:** loading, empty ("Apply above to book time off."), error, busy.

### 9 · Visits (`Visits:view`)

- **Purpose:** raise, track, host and close supplier/buyer visits.
- **Gate:** `AccessDenied` without `Visits:view`. **Layout (list, refresh):**
  1. **Summary tiles** (`StatTile` row) from `visitSummary`.
  2. **Scope chips** **Open / Mine / All**.
  3. **Raise a visit** — toggled form (type via `TYPE_LABEL`, visitor, company, dates,
     purpose, hospitality flags).
  4. **Visit cards** — status-coloured; expand to reveal `KeyValue` details and the
     actions the API already offered in `valid_transitions` (move to the next status, e.g.
     confirmed → on_the_way → arrived → meeting → follow_up → completed).
  5. **Close** — opens a close form: **Hospitality** section + **Outcome of the meeting**
     (required by the API before completion). Close is gated on
     `visit.can_close && (Visits:edit || Visits:approve)`; notes gated on `Visits:edit`.
  6. Buyer tracking info only where `BuyerTracking:view`.
- **States:** loading, empty, error, success flash.

### 10 · Guest visits (`Guests:view`)

- **Purpose:** gate/security visitor log. **Layout (list, refresh):**
  1. A **+ Register visitor / Cancel** button (toggles form).
  2. **Visitor details** card (level 2): Visitor name (required) · Contact number ·
     Purpose · Host → **Register visit**.
  3. Status filter chips **All / Pending / On site / Left**.
  4. **"{n} visits · {n} awaiting gate"** header + visitor cards (Monogram, name, status
     badge, time). Security (`Guests:approve`) gets **Admit at gate** (pending) and
     **Check out** (admitted) actions; others see the log read-only.
- **States:** loading, empty ("Nothing matches this filter right now."), error, busy.

### 11 · Company notices (`Notifications:view`)

- **Purpose:** official announcements. **Layout (list, refresh):**
  1. Error banner + **+ Post announcement / Cancel** (only with `Notifications:create`).
  2. **New announcement** composer card (level 2): Title (required, ≥2 chars) · Message
     (multiline) → **Publish** (everyone is notified).
  3. **Company · {n} posted** header + notice cards (accent rail, title, body, date).
- **States:** loading, empty (post-first hint differs for posters), error, busy.


### 12 - Documents (`DocumentsScreen`)
- **Purpose:** company/personal document vault with download/share.
- **Layout:** list grouped by metadata (title/category/size/date) + upload action (file picker) and open/share.
- **Data:** `/api/v1/documents`, upload multipart, download endpoint.

### 13 - Messages / Chat (`ChatScreen`)
- **Purpose:** direct employee messaging.
- **Layout:** conversation list (latest message/unread) + thread view + composer.
- **Data:** `/api/v1/chat/contacts|conversations|messages`.

### 14 - Tasks attachments (inside `TasksScreen`)
- **Purpose:** photo/file evidence on assigned work.
- **Layout:** per-task attachments list, upload (camera/file picker) and download/share.
- **Data:** `/api/v1/tasks/{id}/attachments` (+ download).

### 15 - Alerts (`NotificationsScreen`)
- **Purpose:** in-app notifications.
- **Layout:** list with unread styling and mark-read; includes shortcuts (e.g. Messages).

### 16 - Profile (`ProfileScreen`)
- **Purpose:** account/session and device settings.
- **Layout:** profile card, permission summary, language switch (English/Tamil), push notification toggle, sessions/sign-out, biometric entry where available.

## 5. Notes
- Removed from mobile scope (screens/routes/hooks): Catalogue, Inventory, Material Requests, Procurement, Production, Quality, Machines/Spare parts, Quotations.
- Permission enforcement is server-side; UI hides/disables gated actions.
- New common-app features delivered: push notifications, documents vault, team chat, English/Tamil UI, task photo/attachments.
