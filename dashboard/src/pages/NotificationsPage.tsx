import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Empty, List, Tabs, Tag } from 'antd';

import { api } from '../api/client';
import { isSessionExpired, useAuth } from '../auth/AuthContext';
import type { Notification } from '../api/types';
import { setUnread } from '../unread';

const PRIORITY_COLOR: Record<string, string> = {
  urgent: 'red',
  critical: 'red',
  high: 'orange',
  normal: 'default',
};

const QUERY_KEY = ['notifications', 'mine'] as const;

export default function NotificationsPage() {
  const { message } = App.useApp();
  const { signOut } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'all' | 'unread'>('all');

  const notificationsQuery = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => api.notifications(false),
  });
  const items = notificationsQuery.data ?? [];
  const unreadCount = items.filter((n) => !n.read).length;

  // Keep the shell badge in sync with the cached list.
  useEffect(() => {
    setUnread(unreadCount);
  }, [unreadCount]);

  useEffect(() => {
    if (!notificationsQuery.error) return;
    if (isSessionExpired(notificationsQuery.error)) void signOut();
    else
      message.error(
        notificationsQuery.error instanceof Error
          ? notificationsQuery.error.message
          : 'Failed to load notifications',
      );
  }, [notificationsQuery.error, message, signOut]);

  const markRead = useMutation({
    mutationFn: (id: number) => api.markRead(id),
    onSuccess: (_data, id) => {
      const next = (queryClient.getQueryData<Notification[]>(QUERY_KEY) ?? []).map((n) =>
        n.id === id ? { ...n, read: true } : n,
      );
      queryClient.setQueryData(QUERY_KEY, next);
      setUnread(next.filter((n) => !n.read).length);
    },
    onError: (e) => {
      if (isSessionExpired(e)) return void signOut();
      message.error(e instanceof Error ? e.message : 'Could not mark as read');
    },
  });

  const visible = tab === 'unread' ? items.filter((n) => !n.read) : items;

  return (
    <Tabs
      activeKey={tab}
      onChange={(k) => setTab(k as 'all' | 'unread')}
      items={[
        { key: 'all', label: 'All' },
        { key: 'unread', label: `Unread (${unreadCount})` },
      ]}
    >
      <div style={{ background: '#fff', borderRadius: 8 }}>
        <List<Notification>
          loading={notificationsQuery.isLoading}
          dataSource={visible}
          locale={{ emptyText: <Empty description="No notifications" /> }}
          renderItem={(n) => (
            <List.Item
              style={{ padding: '16px 24px', borderBottom: '1px solid #f0f0f0' }}
              extra={
                !n.read ? (
                  <Button
                    size="small"
                    loading={markRead.isPending}
                    onClick={() => markRead.mutate(n.id)}
                  >
                    Mark read
                  </Button>
                ) : (
                  <Tag color={PRIORITY_COLOR[n.priority] ?? 'default'}>{n.priority}</Tag>
                )
              }
            >
              <List.Item.Meta
                title={
                  <span>
                    {n.title}
                    {!n.read ? <Tag color="blue" style={{ marginLeft: 8 }}>New</Tag> : null}
                  </span>
                }
                description={
                  <>
                    {n.body ? <div>{n.body}</div> : null}
                    <div style={{ fontSize: 12, color: 'rgba(0,0,0,0.45)' }}>
                      {n.entity_type ? `${n.entity_type} ${n.entity_ref ?? ''} · ` : ''}
                      {new Date(n.created_at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                    </div>
                  </>
                }
              />
            </List.Item>
          )}
        />
      </div>
    </Tabs>
  );
}
