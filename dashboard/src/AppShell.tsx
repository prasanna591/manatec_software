import { lazy, Suspense, useCallback, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';
import {
  Avatar,
  Badge,
  Button,
  Drawer,
  Dropdown,
  Input,
  Layout,
  List,
  Menu,
  Popover,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { MenuProps } from 'antd';
import {
  AppstoreOutlined,
  AuditOutlined,
  BellOutlined,
  ContactsOutlined,
  CustomerServiceOutlined,
  DashboardOutlined,
  ExperimentOutlined,
  FieldTimeOutlined,
  FileTextOutlined,
  InboxOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuOutlined,
  MenuUnfoldOutlined,
  OrderedListOutlined,
  PartitionOutlined,
  ShoppingCartOutlined,
  TeamOutlined,
  ToolOutlined,
  UserOutlined,
  WalletOutlined,
} from '@ant-design/icons';

import { api } from './api/client';
import type { SearchResult } from './api/types';
import { isSessionExpired, useAuth } from './auth/AuthContext';
import { getUnread, setUnread, subscribeUnread } from './unread';

const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const TasksPage = lazy(() => import('./pages/TasksPage'));
const NotificationsPage = lazy(() => import('./pages/NotificationsPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const AuditPage = lazy(() => import('./pages/AuditPage'));
const CatalogPage = lazy(() => import('./pages/CatalogPage'));
const InventoryPage = lazy(() => import('./pages/InventoryPage'));
const BOMPage = lazy(() => import('./pages/BOMPage'));
const ProcurementPage = lazy(() => import('./pages/ProcurementPage'));
const ProductionPage = lazy(() => import('./pages/ProductionPage'));
const QuotesPage = lazy(() => import('./pages/QuotesPage'));
const AnalyzerPage = lazy(() => import('./pages/AnalyzerPage'));
const ExpensesPage = lazy(() => import('./pages/ExpensesPage'));
const OvertimePage = lazy(() => import('./pages/OvertimePage'));
const HelpdeskPage = lazy(() => import('./pages/HelpdeskPage'));
const DirectoryPage = lazy(() => import('./pages/DirectoryPage'));
const TrainingPage = lazy(() => import('./pages/TrainingPage'));

const { Header, Sider, Content } = Layout;

type Page =
  | 'dashboard'
  | 'tasks'
  | 'notifications'
  | 'catalog'
  | 'inventory'
  | 'bom'
  | 'procurement'
  | 'production'
  | 'quotes'
  | 'analyzer'
  | 'expenses'
  | 'overtime'
  | 'helpdesk'
  | 'directory'
  | 'admin'
  | 'audit'
  | 'training';

type NavGroup = 'Overview' | 'Operations' | 'People' | 'Administration';

const NAV_GROUPS: NavGroup[] = ['Overview', 'Operations', 'People', 'Administration'];

const NAV: {
  key: Page;
  icon: ReactNode;
  label: string;
  perm: string;
  group: NavGroup;
}[] = [
  { key: 'dashboard', icon: <DashboardOutlined />, label: 'Dashboard', perm: 'Dashboard', group: 'Overview' },
  { key: 'tasks', icon: <OrderedListOutlined />, label: 'My Tasks', perm: 'Dashboard', group: 'Overview' },
  { key: 'notifications', icon: <BellOutlined />, label: 'Notifications', perm: 'Notifications', group: 'Overview' },
  { key: 'catalog', icon: <AppstoreOutlined />, label: 'Catalog', perm: 'Catalog', group: 'Operations' },
  { key: 'inventory', icon: <InboxOutlined />, label: 'Inventory', perm: 'Inventory', group: 'Operations' },
  { key: 'bom', icon: <PartitionOutlined />, label: 'BOM & ATP', perm: 'BOM', group: 'Operations' },
  { key: 'procurement', icon: <ShoppingCartOutlined />, label: 'Procurement', perm: 'Purchase', group: 'Operations' },
  { key: 'production', icon: <ToolOutlined />, label: 'Production', perm: 'Production', group: 'Operations' },
  { key: 'quotes', icon: <FileTextOutlined />, label: 'Quotes', perm: 'Quotations', group: 'Operations' },
  { key: 'analyzer', icon: <ExperimentOutlined />, label: 'BOM Analyzer', perm: 'Reports', group: 'Operations' },
  { key: 'expenses', icon: <WalletOutlined />, label: 'Expense claims', perm: 'Expenses', group: 'People' },
  { key: 'overtime', icon: <FieldTimeOutlined />, label: 'Overtime', perm: 'Overtime', group: 'People' },
  { key: 'helpdesk', icon: <CustomerServiceOutlined />, label: 'Helpdesk', perm: 'Helpdesk', group: 'People' },
  { key: 'directory', icon: <ContactsOutlined />, label: 'Directory', perm: 'Directory', group: 'People' },
  { key: 'training', icon: <UserOutlined />, label: 'Training', perm: 'Training', group: 'People' },
  { key: 'admin', icon: <TeamOutlined />, label: 'Administration', perm: 'Employees', group: 'Administration' },
  { key: 'audit', icon: <AuditOutlined />, label: 'Audit log', perm: 'Admin', group: 'Administration' },
];

const PAGE_PERM: Record<Page, string> = NAV.reduce(
  (acc, item) => ({ ...acc, [item.key]: item.perm }),
  {} as Record<Page, string>,
);

const PAGE_COMPONENTS: Record<Page, ComponentType> = {
  dashboard: DashboardPage,
  tasks: TasksPage,
  notifications: NotificationsPage,
  catalog: CatalogPage,
  inventory: InventoryPage,
  bom: BOMPage,
  procurement: ProcurementPage,
  production: ProductionPage,
  quotes: QuotesPage,
  analyzer: AnalyzerPage,
  expenses: ExpensesPage,
  overtime: OvertimePage,
  helpdesk: HelpdeskPage,
  directory: DirectoryPage,
  training: TrainingPage,
  admin: AdminPage,
  audit: AuditPage,
};

const PAGE_KEYS = new Set<Page>(NAV.map((item) => item.key));

function pageFromHash(): Page {
  const raw = window.location.hash.replace(/^#\/?/, '');
  return PAGE_KEYS.has(raw as Page) ? (raw as Page) : 'dashboard';
}

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`app-brand${compact ? ' app-brand-compact' : ''}`}>
      <div className="app-brand-mark" aria-hidden>
        M
      </div>
      {compact ? null : (
        <div className="app-brand-copy">
          <strong>Manatec Digital</strong>
          <span>Plant operations</span>
        </div>
      )}
    </div>
  );
}

export default function AppShell() {
  const { user, signOut } = useAuth();
  const [page, setPage] = useState<Page>(pageFromHash);
  const [unread, setUnreadState] = useState(getUnread());
  const [collapsed, setCollapsed] = useState(
    () => window.localStorage.getItem('manatec.nav.collapsed') === '1',
  );
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);

  const permKey = (user?.permissions ?? []).join(',');
  const perms = useMemo(() => new Set(permKey ? permKey.split(',') : []), [permKey]);
  const has = useCallback(
    (module: string) => {
      const prefix = `${module}:`;
      for (const p of perms) if (p.startsWith(prefix)) return true;
      return false;
    },
    [perms],
  );
  const visibleNav = useMemo(() => NAV.filter((n) => has(n.perm)), [has]);

  useEffect(() => subscribeUnread(() => setUnreadState(getUnread())), []);

  useEffect(() => {
    const onHashChange = () => {
      setPage(pageFromHash());
      setMobileNavOpen(false);
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const firstAllowed = visibleNav[0]?.key;
  const resolvedPage = visibleNav.some((n) => n.key === page)
    ? page
    : (firstAllowed ?? page);

  useEffect(() => {
    const target = `#/${resolvedPage}`;
    if (window.location.hash !== target) window.location.hash = target;
  }, [resolvedPage]);

  useEffect(() => {
    window.localStorage.setItem('manatec.nav.collapsed', collapsed ? '1' : '0');
  }, [collapsed]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let active = true;
    const timer = window.setTimeout(async () => {
      if (!active) return;
      setSearchLoading(true);
      try {
        const res = await api.search(q);
        if (!active) return;
        setResults(
          res.results.filter((r) => {
            const perm = PAGE_PERM[r.page];
            return !perm || has(perm);
          }),
        );
      } catch (e) {
        if (active && !isSessionExpired(e)) setResults([]);
      } finally {
        if (active) setSearchLoading(false);
      }
    }, 300);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, has]);

  useEffect(() => {
    let timer: number | undefined;
    const poll = async () => {
      try {
        const { unread: n } = await api.unreadCount();
        setUnread(n);
      } catch (e) {
        if (isSessionExpired(e) && timer) {
          window.clearInterval(timer);
          timer = undefined;
        }
      }
    };
    void poll();
    timer = window.setInterval(() => void poll(), 30000);
    return () => {
      if (timer) window.clearInterval(timer);
    };
  }, []);

  const openResult = (r: SearchResult) => {
    setPage(r.page);
    setSearchOpen(false);
    setQuery('');
  };

  const menuItems: MenuProps['items'] = NAV_GROUPS.map((group) => {
    const children = visibleNav
      .filter((item) => item.group === group)
      .map(({ key, icon, label }) => ({ key, icon, label }));
    if (children.length === 0) return null;
    return { key: group, type: 'group' as const, label: group, children };
  }).filter(Boolean) as MenuProps['items'];

  const userMenu: MenuProps['items'] = [
    {
      key: 'signout',
      icon: <LogoutOutlined />,
      label: 'Sign out',
      onClick: () => void signOut(),
    },
  ];

  const name = user?.employee?.name ?? user?.username ?? '';
  const code = user?.employee?.code ?? user?.username ?? '';
  const current = NAV.find((item) => item.key === resolvedPage);
  const CurrentPage = PAGE_COMPONENTS[resolvedPage];
  const trimmedQuery = query.trim();
  const searching = trimmedQuery.length >= 2;
  const shownResults = searching ? results : [];
  const shownLoading = searching && searchLoading;

  const navMenu = (onSelect?: () => void) => (
    <Menu
      mode="inline"
      selectedKeys={[resolvedPage]}
      items={menuItems}
      onClick={({ key }) => {
        setPage(key as Page);
        onSelect?.();
      }}
      style={{ borderInlineEnd: 0, paddingBottom: 16 }}
    />
  );

  const searchPopover = (
    <Popover
      open={searchOpen}
      onOpenChange={setSearchOpen}
      trigger={['click']}
      placement="bottom"
      styles={{ content: { padding: 8, width: 'min(380px, 90vw)', maxHeight: 340, overflow: 'auto' } }}
      content={
        shownLoading ? (
          <Typography.Text type="secondary">Searching…</Typography.Text>
        ) : shownResults.length === 0 ? (
          searching ? (
            <Typography.Text type="secondary">No matches for “{trimmedQuery}”</Typography.Text>
          ) : (
            <Typography.Text type="secondary">Type at least 2 characters</Typography.Text>
          )
        ) : (
          <List
            size="small"
            dataSource={shownResults}
            renderItem={(r) => (
              <List.Item
                onClick={() => openResult(r)}
                style={{ cursor: 'pointer', paddingInline: 8 }}
              >
                <List.Item.Meta
                  title={
                    <Typography.Text>
                      <Tag style={{ marginRight: 8 }}>{r.kind}</Tag>
                      {r.label}
                    </Typography.Text>
                  }
                />
              </List.Item>
            )}
          />
        )
      }
    >
      <Input.Search
        className="app-search-input"
        placeholder="Search orders, products, customers, employees…"
        allowClear
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onFocus={() => setSearchOpen(true)}
        aria-label="Search the system"
      />
    </Popover>
  );

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider
        className="app-sider"
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        trigger={null}
        width={260}
        collapsedWidth={72}
        theme="light"
      >
        <Brand compact={collapsed} />
        {navMenu()}
      </Sider>

      <Drawer
        open={mobileNavOpen}
        onClose={() => setMobileNavOpen(false)}
        placement="left"
        width={286}
        closable={false}
        styles={{ body: { padding: 0 } }}
      >
        <Brand />
        {navMenu(() => setMobileNavOpen(false))}
      </Drawer>

      <Layout>
        <Header className="app-header">
          <Button
            className="app-mobile-toggle"
            type="text"
            icon={<MenuOutlined />}
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation"
          />
          <Button
            className="app-desktop-toggle"
            type="text"
            icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
            onClick={() => setCollapsed((value) => !value)}
            aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
          />
          <div className="app-header-title">
            <Typography.Text strong className="app-header-title-text">
              {current?.label ?? 'Dashboard'}
            </Typography.Text>
            <span className="app-header-group">{current?.group ?? 'Overview'}</span>
          </div>
          <div className="app-header-search">{searchPopover}</div>
          <div className="app-header-spacer" />
          <Tooltip title="Notifications">
            <Badge count={unread} size="small" offset={[-2, 2]}>
              <Button
                shape="circle"
                icon={<BellOutlined />}
                onClick={() => setPage('notifications')}
                aria-label="Open notifications"
              />
            </Badge>
          </Tooltip>
          <Dropdown menu={{ items: userMenu }} placement="bottomRight" trigger={['click']}>
            <Space className="app-user">
              <Avatar icon={<UserOutlined />} style={{ background: 'var(--color-accent)' }} />
              <span className="app-user-text">
                <span className="app-user-name">{name}</span>
                <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                  {code} · {user?.role}
                </Typography.Text>
              </span>
            </Space>
          </Dropdown>
        </Header>

        <Content className="app-content">
          <div className="app-page">
            <Suspense
              fallback={
                <div style={{ display: 'grid', placeItems: 'center', minHeight: 240 }}>
                  <Spin size="large" />
                </div>
              }
            >
              <CurrentPage />
            </Suspense>
          </div>
        </Content>
      </Layout>
    </Layout>
  );
}
