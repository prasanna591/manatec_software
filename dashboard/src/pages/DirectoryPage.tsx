import { useCallback, useEffect, useRef, useState } from 'react';
import { App, Avatar, Card, Input, Space, Table, Tag, Typography } from 'antd';
import type { TableProps } from 'antd';
import { UserOutlined } from '@ant-design/icons';

import { api } from '../api/client';
import { isSessionExpired, useAuth } from '../auth/AuthContext';
import type { DirectoryEntry } from '../api/types';

export default function DirectoryPage() {
  const { message } = App.useApp();
  const { signOut } = useAuth();
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<DirectoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const requestId = useRef(0);

  const load = useCallback(async (query: string) => {
    const id = ++requestId.current;
    setLoading(true);
    try {
      const data = await api.directory(query);
      if (id === requestId.current) setRows(data);
    } catch (e) {
      if (isSessionExpired(e)) return void signOut();
      if (id === requestId.current) {
        message.error(e instanceof Error ? e.message : 'Failed to load directory');
      }
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [message, signOut]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(q.trim()), q ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [q, load]);

  const columns: TableProps<DirectoryEntry>['columns'] = [
    {
      title: 'Name',
      key: 'name',
      render: (_, r) => (
        <Space>
          <Avatar size="small" icon={<UserOutlined />} style={{ background: 'var(--color-accent)' }} />
          <div>
            <div style={{ fontWeight: 600 }}>{r.name}</div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.code}</Typography.Text>
          </div>
        </Space>
      ),
    },
    { title: 'Department', dataIndex: 'department_name', render: (v: string | null) => v || '—' },
    { title: 'Role', dataIndex: 'role', width: 100, render: (v: string | null) => v ? <Tag>{v}</Tag> : '—' },
    { title: 'Email', dataIndex: 'email', render: (v: string | null) => v || '—' },
    { title: 'Phone', dataIndex: 'phone', render: (v: string | null) => v || '—' },
    { title: 'Username', dataIndex: 'username', render: (v: string | null) => v ? `@${v}` : '—' },
  ];

  return (
    <Card title="Employee directory" extra={<Typography.Text type="secondary">{rows.length} people</Typography.Text>}>
      <Input.Search
        placeholder="Search name, code or email"
        allowClear
        value={q}
        onChange={(e) => setQ(e.target.value)}
        style={{ maxWidth: 360, marginBottom: 16 }}
      />
      <Table<DirectoryEntry>
        rowKey="employee_id"
        columns={columns}
        dataSource={rows}
        loading={loading}
        pagination={{ pageSize: 12, showSizeChanger: false }}
        size="middle"
      />
    </Card>
  );
}
