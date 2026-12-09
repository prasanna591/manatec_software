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

### Bottom tabs (5)

| Tab | Title | Screen | Notes |
| --- | --- | --- | --- |
| Home | `Home` | `HomeScreen` | Personal cockpit |
| Tasks | `My Tasks` | `TasksScreen` | Assigned work |
| Work | `Work` (no header) | `ServicesStack` | Module hub + all sub-screens |
| Alerts | `Alerts` | `NotificationsScreen` | Unread badge on the tab |
| Profile | `Profile` | `ProfileScreen` | Account, grants, devices |

### Work stack

`ServicesStack` hosts the hub (`WorkIndex`) plus one sub-screen per module. Sub-screens
are **only mounted when the role holds the matching `view` grant** (see the gate column
below); stack routes that the role cannot use do not exist. Each sub-screen gets the
standard header: white bar, no shadow, primary back chevron.

### Deep links (`manatec://` / `https://manatec.app`)

`home`, `tasks`, `work`, `work/attendance`, `work/leave`, `work/visits`, `work/guests`,
`work/notices`, `work/catalog`, `work/inventory`, `work/procurement`, `work/production`,
`work/quality`, `work/machines`, `work/material-requests`, `work/quotes`,
`notifications`, `profile`. Login is not deep-linkable.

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
| 5 | My Tasks | `TasksScreen` | Tasks tab | own assignments |
| 6 | Work hub | `ServicesScreen` | Work`/WorkIndex` | composes per-module grants |
| 7 | Attendance | `AttendanceScreen` | `Work/Attendance` | all |
| 8 | Leave | `LeaveScreen` | `Work/Leave` | all (approve if `Leave:approve`) |
| 9 | Visits | `VisitsScreen` | `Work/Visits` | `Visits:view` |
| 10 | Guest visits | `GuestScreen` | `Work/Guests` | `Guests:view` (gate actions `Guests:approve`) |
| 11 | Company notices | `NoticesScreen` | `Work/Notices` | `Notifications:view` (post `Notifications:create`) |
| 12 | Catalogue | `CatalogScreen` | `Work/Catalog` | `Catalog:view` |
| 13 | Inventory | `StockScreen` | `Work/Stock` | `Inventory:view` (adjust `Inventory:edit`) |
| 14 | Material requests | `MaterialRequestsScreen` | `Work/MaterialReq` | `MaterialReq:view` (`create`/`edit`) |
| 15 | Procurement | `ProcurementScreen` | `Work/Procurement` | `Purchase:view` (`create`/`edit`/`approve`) |
| 16 | Production | `ProductionScreen` | `Work/Production` | `Production:view` (`create`) |
| 17 | Quality | `QualityScreen` | `Work/Quality` | `Quality:view` (`create`/`edit`) |
| 18 | Machine shop | `MachineShopScreen` | `Work/Machines` | `Machines:view` (`create`/`edit`) |
| 19 | Quotations | `QuotesScreen` | `Work/Quotes` | `Quotations:view` (`create`/`approve`) |
| 20 | Alerts | `NotificationsScreen` | Alerts tab | all |
| 21 | Profile | `ProfileScreen` | Profile tab | all |
| 22 | Biometric | `BiometricScreen` | standalone (Profile → biometric) | — |
| 23 | Directory | `DirectoryScreen` | `Work/Directory` | `Directory:view` |
| 24 | Expenses | `ExpensesScreen` | `Work/Expenses` | `Expenses` (`create`/`approve`) |
| 25 | Helpdesk | `HelpdeskScreen` | `Work/Helpdesk` | `Helpdesk` |
| 26 | Holidays | `HolidaysScreen` | `Work/Holidays` | all (create/delete gated) |
| 27 | Overtime | `OvertimeScreen` | `Work/Overtime` | `Overtime` (`create`/`approve`) |
| 28 | Shifts | `ShiftsScreen` | `Work/Shifts` | all |
| 29 | Training Feedback | `TrainingFeedbackScreen` | `Work/TrainingFeedback` | `Training:view` (create feedback `Training:create`) |

---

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

### 6 · Work hub (`WorkIndex`)

- **Purpose:** the module launcher, scoped to the signed-in role. **Layout (scroll):**
  1. **Hero card** level 2 with a role-coloured top stripe (`accentFor(role)`): overline
     **SIGNED IN AS** → role (`display`) → name · code → two chips: coloured "{n}
     department modules · {n} common" and neutral "{n} permissions".
  2. **For everyone** — Attendance, Leave, Visits (only if `Visits:view`), Company
     notices.
  3. **Gate & security** — Guest visits (only if `Guests:view`).
  4. **Your department** — Catalogue (`Catalog:view`), Inventory (`Inventory:view`),
     Material requests (`MaterialReq:view`), Procurement (`Purchase:view`), Production
     (`Production:view`), Quality (`Quality:view`), Machine shop (`Machines:view`),
     Quotations (`Quotations:view`) — each shown only when granted.
  5. If no department modules are granted, an explanatory hint.
- **Service row:** a 44 px **tinted icon tile** (module accent at 13% alpha, 22 px
  Ionicons glyph) → title + subtitle (×2) → chevron disc (accent at 12%). Whole row is one
  pressable with a press-scale; opens the module. Glyphs: Attendance `finger-print`,
  Leave `calendar`, Visits `walk`, Guests `people`, Notices `megaphone`, Catalogue
  `pricetags`, Inventory `cube`, Material requests `file-tray-stacked`, Procurement
  `cart`, Production `construct`, Quality `shield-checkmark`, Machine shop `hardware-chip`,
  Quotations `document-text`.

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

### 12 · Catalogue (`Catalog:view`)

- **Purpose:** browse products and prices. **Layout (list, refresh):** a search field
  (placeholder "Search products, model codes…", 300 ms debounce) → optional error banner →
  a summary line ("{n} products · avg ₹…") → product cards.
- **Product card:** image (or a cube placeholder), name (×2), `model · category · family`
  caption, price (primary, uses `price_raw` when present) with a status badge when not
  `active`. **Tapping expands inline** to `DetailRow`s: Family, Category, Status, Slug.
- **Create:** none — the app is view-only here; without `Catalog:create` a footer note
  reads "Catalogue maintenance rights are required to add products."
- **States:** loading skeleton, empty (search-aware "Nothing matches “{q}”."), error,
  denied.

### 13 · Inventory (`Inventory:view`)

- **Purpose:** stock on hand, alerts, movements. **Layout (list, refresh):** item list
  with on-hand qty and low-stock signals; an item detail shows movements (ledger). With
  `Inventory:edit`, an **adjustment** sheet: **Quantity delta** + **Reason** →
  **Cancel** / **Save adjustment**. Movements list has its own loading/empty ("Nothing has
  been posted against this item yet.") and a **Close** action.
- **States:** loading, empty, error, denied, busy.

### 14 · Material requests (`MaterialReq:view`)

- **Purpose:** raise requests against stores and track fulfilment. **Layout:** **{n} open
  requests** section → **Closed** section. With `MaterialReq:create`, a **Request
  material** form (Against…, **Items** picker, quantities) → submit. With `MaterialReq:edit`,
  a request can be **Fulfil from stores** or **Cancel**.
- **States:** loading, empty, error, denied.

### 15 · Procurement (`Purchase:view`)

- **Purpose:** buy-list computation and purchase orders. **Layout:** two tab chips
  **BUY-LIST / Orders**.
  - **Buy-list:** **1 · Select product** (chips/list) → **2 · Quantity** → **Compute
    buy-list** → catalogue suggestions showed as rows.
  - **Orders:** PO cards with supplier, **Expected** date, **Value** (`formatCurrency`),
    and an **OVERDUE** badge; `Purchase:edit`/`approve` gate **Cancel**, **Issue to
    supplier**, **Cancel order**; receiving flows through **Confirm receipt** (qty) with
    **Cancel**.
- **States:** loading, empty ("Seed the catalogue to plan buys." / "Raise one from the
  buy-list tab."), error, denied.

### 16 · Production (`Production:view`)

- **Purpose:** manufacturing orders. **Layout (list, refresh):** a **Plan manufacturing
  order** form (**Select product** → **Quantity** → submit, with `Production:create`);
  order cards show product, progress, **Due** date, **Material pending**, and **From
  quote** when raised off a quote. Status transitions available per grant.
- **States:** loading, empty, error, denied.

### 17 · Quality (`Quality:view`)

- **Purpose:** inspections, checklists and NCRs. **Layout:** tab chips **Inspections /
  NCRs**.
  - **Inspections:** summary `StatTile`s (Pending, Failed, Open NCRs) → alert `Badge`s
    (OVERDUE / CRITICAL / awaiting verification) → kind chips (Incoming / In process /
    Final) → inspection cards; opening one shows the **Checklist** (line items with
    pass/fail/rework/pending), with **Remarks** and submit gated on `Quality:edit`.
    `Quality:create` opens **New inspection** (Reference, Product, Serial, Quantity,
    **Severity**) → **Create inspection**.
  - **NCRs:** **{n} NCRs** list; a card shows issue, detected time, reference, qty,
    root cause, corrective/preventive action, verification. With `Quality:edit`, **To move
    this forward** captures Root cause, Corrective action, Verification evidence.
- **States:** loading, empty ("A failed inspection raises an NCR automatically."), error,
  denied.

### 18 · Machine shop (`Machines:view`)

- **Purpose:** machine status, jobs, downtime. **Layout:** tab chips **Machines /
  Downtime**.
  - **Machines:** **{n} machines** list with status tones (running/idle/setup/
    maintenance/down/offline). A machine expands to **Report downtime** (reason codes),
    **Start a job**, and **Set status** (`Machines:edit`/`create`).
  - **Downtime:** two `StatTile`s **Stops (30d)** and **Lost hours** → **Why machines
    stopped** (reason breakdown with `Meter`s) → **Recent stops** and **Per machine**
    tables; an open stop offers **Clear the stop**.
- **States:** loading, empty ("Nothing has stopped in the last 30 days." / "No machines
  registered"), error, denied.

### 19 · Quotations (`Quotations:view`)

- **Purpose:** sales quotes. **Layout (list, refresh):** with `Quotations:create`, an
  **Add product** → **Product**, **Customer** (name + contact), **Quantity & price**
  (quantity + unit price) → **Create quote**. Quote cards show unit price, total,
  promised date, **Buildable now**, and (with `Quotations:approve`) **Confirm → production
  order**.
- **States:** loading, empty, error, denied.

### 20 · Alerts (`Notifications` tab)

- **Purpose:** the notification inbox. **Layout:** tab chips **All (n) / Unread (n)** →
  optional error banner → notification list.
- **Notification card:** coloured priority rail, unread dot when unread, title (×2),
  priority chip, body, and a meta line (`entity_type entity_ref · timestamp`). Unread
  cards get a primary border and a 5% primary tint. **Tapping marks it read** and updates
  the tab badge.
- **States:** loading, empty ("You are all caught up" / "No notifications"), error,
  refreshing.

### 21 · Profile

- **Purpose:** account, access, devices, sign-out. **Layout (scroll):**
  1. **Hero** (centred): Monogram (initials, 72) → display name → `username` or "platform
     account" → primary role chip with a shield glyph.
  2. **Account** card: Employee code, Username, Department (`#id`), Permission grants
     (count).
  3. **Access by module (n)** card: each module row lists its granted actions as chips
     (readable labels from `ACTIONS`); footnote: *"Access is enforced by the server.
     Hiding a control never grants a permission."*
  4. **Active devices (n)** card: each session shows device/user-agent, IP, and last-used
     time (or "current"); a helper line when empty.
  5. **Sign out** (danger) and **Sign out of all devices** (secondary); both with icons.
- **States:** sessions are best-effort (refetched on focus; failures degrade to an empty
  list, never block the screen).

### 22 · Biometric

- **Purpose:** biometric re-auth convenience (Face ID / fingerprint). **Layout:** full-screen
  prompt → `expo-local-authentication` result → on success, extends the 24h biometric
  window; on failure, falls back to password sign-in.
- **Gate:** not in the Work stack — opened from ProfileScreen's biometric toggle.
- **States:** idle, authenticating, success, fallback-to-password.

### 23 · Directory

- **Purpose:** employee directory lookup. **Layout (list, refresh):** search field →
  employee cards (Monogram, name, code, department, role, email, phone).
- **Gate:** `Directory:view`.
- **States:** loading, empty ("No employees found."), error, denied.

### 24 · Expenses

- **Purpose:** expense claims + approvals. **Layout (scroll, refresh):**
  1. **My claims** — list with status badges (`pending`, `approved`, `rejected`,
     `cancelled`), amount (INR), date, category.
  2. **Create claim** — toggled form: category (chips) → amount → expense date →
     description → submit.
  3. **Approvals (n)** — only with `Expenses:approve`: claim cards with **Approve** /
     **Reject**.
- **States:** loading, empty, error, denied, busy.

### 25 · Helpdesk

- **Purpose:** support tickets — raise, track, resolve. **Layout (scroll, refresh):**
  1. **My tickets** — list with category, priority, status tags.
  2. **Create ticket** — form: category → subject → description → submit.
  3. **Queue (n)** — only with `Helpdesk` approve/edit: tickets to take/resolve/close.
- **States:** loading, empty, error, denied, busy.

### 26 · Holidays

- **Purpose:** plant holiday calendar. **Layout (list, refresh):**
  1. **Next holiday** card (date, name, kind).
  2. **Month-grouped listing** — past/future styling, holiday cards (name, date, kind
     badge, note).
  3. **Add holiday** — only with permission: name → date → kind → note → submit.
  4. **Delete holiday** — permission-gated action on each past/future row.
- **States:** loading, empty, error, denied, busy.

### 27 · Overtime

- **Purpose:** overtime requests + approvals. **Layout (scroll, refresh):**
  1. **My requests** — list with work date, minutes, reason, status badge.
  2. **Create request** — form: work date → minutes (15–720) → reason → submit.
  3. **Approvals (n)** — only with `Overtime:approve`: request cards with **Approve** /
     **Reject**.
- **States:** loading, empty, error, denied, busy.

### 28 · Shifts

- **Purpose:** 14-day personal shift roster. **Layout (scroll, refresh):**
  1. **Today hero card** — shift name + window + check-in status.
  2. **Next 14 days** — day/date chips, shift labels, OFF/holiday markers.
  3. **Attendance overlay** — check-in/check-out times from the same-day attendance row.
- **States:** loading, empty, error.

### 29 · Training Feedback (`Training:view`)

- **Purpose:** submit post-training feedback for sessions the employee attended.
- **Gate:** `AccessDenied` without `Training:view`. **Layout (list, refresh):**
  1. **Pending forms** — list of feedback forms published for sessions the employee
     attended but has not yet responded to. Each card shows form title, session title
     and topic, session date, instructions, and questions (rating stars, boolean,
     choice, or text inputs).
  2. **Submit** — tapping "Submit Feedback" sends answers to the server. Required
     questions must be answered first. On success, the form is removed from the list
     and a "Submitted" badge is shown.
- **States:** loading, empty ("No pending feedback"), error, busy.

---

## 5. Cross-cutting behaviour

- **Session & tokens:** access token refreshed in the background (single-flight, proactive
  renewal before expiry); a hard failure routes to the offline gate, not login.
- **Unread badge:** a tiny store (`unread.ts`) is updated by the Home and Alerts screens
  and drives the Alerts tab badge.
- **Refresh model:** focus-driven (`useFocusEffect` / `useRefreshOnFocus`) plus
  pull-to-refresh on list screens; React Query screens (`TasksScreen`) refetch on focus.
- **Permissions:** `can(module, action)` is the only gate. Screens render `AccessDenied`
  when a `view` grant is missing; mutating controls are hidden/disabled without the
  matching action. The server still enforces every call.
- **Time:** all datetimes render in Asia/Kolkata via the shared formatters.
- **Empty / negative numerics:** missing fields render `NOT_SET` ("Not set"); alert
  metrics only turn `danger` when non-zero.

---

*Source of truth for behaviour is the code under `mobile/src/`. This document mirrors it;
update both together.*
