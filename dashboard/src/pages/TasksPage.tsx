import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { App, Button, Card, Select, Space, Table, Tag } from 'antd';
import type { TableProps } from 'antd';

import { api } from '../api/client';
import { isSessionExpired, useAuth } from '../auth/AuthContext';
import type { Task, TaskStatus } from '../api/types';

const PRIORITY_COLOR: Record<string, string> = {
  urgent: 'red',
  critical: 'red',
  high: 'orange',
  normal: 'default',
  low: 'default',
};

const STATUS_COLOR: Record<TaskStatus, string> = {
  open: 'blue',
  in_progress: 'gold',
  done: 'green',
  cancelled: 'default',
};

type Scope = 'mine' | 'all';

export default function TasksPage() {
  const { message } = App.useApp();
  const { user, signOut } = useAuth();
  const queryClient = useQueryClient();
  const [scope, setScope] = useState<Scope>('mine');
  const [statusFilter, setStatusFilter] = useState<'active' | 'done' | 'all'>('active');

  const canAll = user?.permissions.some((p) => p.startsWith('Dashboard:')) ?? false;

  const tasksQuery = useQuery({
    queryKey: ['tasks', scope],
    queryFn: () => (scope === 'all' ? api.allTasks() : api.myTasks()),
  });
  const tasks = tasksQuery.data ?? [];

  useEffect(() => {
    if (!tasksQuery.error) return;
    if (isSessionExpired(tasksQuery.error)) void signOut();
    else message.error(tasksQuery.error instanceof Error ? tasksQuery.error.message : 'Failed to load tasks');
  }, [tasksQuery.error, message, signOut]);

  const changeStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: TaskStatus }) =>
      api.setTaskStatus(id, status),
    onSuccess: (updated) => {
      queryClient.setQueryData<Task[]>(['tasks', scope], (prev) =>
        prev?.map((t) => (t.id === updated.id ? updated : t)),
      );
    },
    onError: (e) => {
      if (isSessionExpired(e)) return void signOut();
      message.error(e instanceof Error ? e.message : 'Update failed');
    },
  });

  const visible = tasks.filter((t) => {
    if (statusFilter === 'active') return t.status === 'open' || t.status === 'in_progress';
    if (statusFilter === 'done') return t.status === 'done';
    return true;
  });

  const columns: TableProps<Task>['columns'] = [
    { title: 'Task', dataIndex: 'title', ellipsis: true },
    {
      title: 'Type',
      dataIndex: 'type',
      width: 160,
      render: (t: string) => <span style={{ textTransform: 'capitalize' }}>{t.replace('_', ' ')}</span>,
    },
    {
      title: 'Priority',
      dataIndex: 'priority',
      width: 110,
      render: (p: string) => <Tag color={PRIORITY_COLOR[p] ?? 'default'}>{p}</Tag>,
    },
    {
      title: 'Status',
      dataIndex: 'status',
      width: 120,
      render: (s: TaskStatus) => <Tag color={STATUS_COLOR[s]}>{s.replace('_', ' ')}</Tag>,
    },
    {
      title: 'Due',
      dataIndex: 'due_date',
      width: 130,
      render: (d: string | null) =>
        d ? new Date(d).toLocaleDateString() : <span style={{ color: '#999' }}>—</span>,
    },
    {
      title: 'Actions',
      key: 'actions',
      width: 220,
      render: (_, task) => (
        <Space>
          {task.status !== 'in_progress' && task.status !== 'done' ? (
            <Button
              size="small"
              type="primary"
              loading={changeStatus.isPending}
              onClick={() => changeStatus.mutate({ id: task.id, status: 'in_progress' })}
            >
              Start
            </Button>
          ) : null}
          {task.status !== 'done' ? (
            <Button
              size="small"
              type="primary"
              ghost
              loading={changeStatus.isPending}
              onClick={() => changeStatus.mutate({ id: task.id, status: 'done' })}
            >
              Complete
            </Button>
          ) : (
            <Button
              size="small"
              loading={changeStatus.isPending}
              onClick={() => changeStatus.mutate({ id: task.id, status: 'open' })}
            >
              Reopen
            </Button>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Card
      title="Tasks"
      extra={
        <Space>
          {canAll ? (
            <Select
              value={scope}
              style={{ width: 140 }}
              onChange={setScope}
              options={[
                { value: 'mine', label: 'Mine' },
                { value: 'all', label: 'Everyone' },
              ]}
            />
          ) : null}
          <Select
            value={statusFilter}
            style={{ width: 140 }}
            onChange={setStatusFilter}
            options={[
              { value: 'active', label: 'Active' },
              { value: 'all', label: 'All' },
              { value: 'done', label: 'Done' },
            ]}
          />
        </Space>
      }
    >
      <Table<Task>
        rowKey="id"
        columns={columns}
        dataSource={visible}
        loading={tasksQuery.isLoading}
        pagination={{ pageSize: 10, showSizeChanger: false }}
      />
    </Card>
  );
}
