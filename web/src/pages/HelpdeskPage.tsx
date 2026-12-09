import { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Form, Input, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import type { TableProps } from 'antd';

import { api } from '../api/client';
import { isSessionExpired, useAuth } from '../auth/AuthContext';
import type { HelpdeskTicket } from '../api/types';

const STATUS: Record<string, string> = { open: 'gold', in_progress: 'blue', resolved: 'green', closed: 'default' };
const PRI: Record<string, string> = { urgent: 'red', high: 'orange', normal: 'default', low: 'default' };
const CATS = ['it', 'hr', 'facilities', 'admin', 'other'];
const PRIS = ['low', 'normal', 'high', 'urgent'];

export default function HelpdeskPage() {
  const { message } = App.useApp();
  const { signOut } = useAuth();
  const [mine, setMine] = useState<HelpdeskTicket[]>([]);
  const [queue, setQueue] = useState<HelpdeskTicket[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [resolveId, setResolveId] = useState<number | null>(null);
  const [form] = Form.useForm();
  const [resForm] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, q] = await Promise.all([api.helpdeskMe(), api.helpdeskQueue().catch(() => [] as HelpdeskTicket[])]);
      setMine(m); setQueue(q);
    } catch (e) { if (isSessionExpired(e)) return void signOut(); message.error(e instanceof Error ? e.message : 'Failed to load helpdesk'); }
    finally { setLoading(false); }
  }, [message, signOut]);

  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    const v = await form.validateFields();
    try {
      await api.helpdeskCreate({ category: v.category, priority: v.priority, subject: v.subject, description: v.description || '' });
      message.success('Ticket raised'); setOpen(false); form.resetFields(); void load();
    } catch (e) { if (isSessionExpired(e)) return void signOut(); message.error(e instanceof Error ? e.message : 'Could not submit ticket'); }
  };

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); message.success(ok); void load(); }
    catch (e) { if (isSessionExpired(e)) return void signOut(); message.error(e instanceof Error ? e.message : 'Action failed'); }
  };

  const doResolve = async () => {
    if (resolveId == null) return;
    const v = await resForm.validateFields();
    await act(() => api.helpdeskResolve(resolveId, v.resolution), 'Ticket resolved');
    setResolveId(null); resForm.resetFields();
  };

  const cols = (showEmployee: boolean): NonNullable<TableProps<HelpdeskTicket>['columns']> => [
    { title: 'Ticket', dataIndex: 'ticket_no', width: 100 },
    { title: 'Subject', dataIndex: 'subject', ellipsis: true },
    ...(showEmployee ? [{ title: 'Raised by', dataIndex: 'employee_name', width: 140, render: (v: string | null) => v || '—' }] : []),
    { title: 'Category', dataIndex: 'category', width: 100, render: (v: string) => v.toUpperCase() },
    { title: 'Priority', dataIndex: 'priority', width: 90, render: (v: string) => <Tag color={PRI[v] ?? 'default'}>{v.toUpperCase()}</Tag> },
    { title: 'Status', dataIndex: 'status', width: 120, render: (s: string, r) => <Tag color={STATUS[s] ?? 'default'}>{r.status_label}</Tag> },
  ];

  const myCols: TableProps<HelpdeskTicket>['columns'] = [
    ...cols(false),
    { title: 'Action', width: 120, render: (_, r) => r.status === 'resolved'
      ? <Button size="small" onClick={() => void act(() => api.helpdeskClose(r.id), 'Ticket closed')}>Close</Button>
      : <Typography.Text type="secondary">{r.assigned_name ? `By ${r.assigned_name}` : '—'}</Typography.Text> },
  ];

  const qCols: TableProps<HelpdeskTicket>['columns'] = [
    ...cols(true),
    { title: 'Action', width: 180, render: (_, r) => (
      <Space>
        {r.status === 'open' ? <Button size="small" onClick={() => void act(() => api.helpdeskStart(r.id), 'Ticket taken')}>Take</Button> : null}
        <Button size="small" type="primary" ghost onClick={() => { setResolveId(r.id); resForm.resetFields(); }}>Resolve</Button>
      </Space>
    ) },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card title="My helpdesk tickets" extra={<Button type="primary" onClick={() => setOpen(true)}>Raise ticket</Button>}>
        <Table<HelpdeskTicket> rowKey="id" columns={myCols} dataSource={mine} loading={loading} pagination={{ pageSize: 8 }} size="middle"
          expandable={{ expandedRowRender: (r) => <div><div>{r.description || <Typography.Text type="secondary">No description</Typography.Text>}</div>{r.resolution ? <div style={{ marginTop: 8, color: '#15803d' }}><b>Resolution:</b> {r.resolution}</div> : null}</div> }} />
      </Card>
      {queue.length > 0 ? (
        <Card title={`Support queue (${queue.length})`}>
          <Table<HelpdeskTicket> rowKey="id" columns={qCols} dataSource={queue} loading={loading} pagination={{ pageSize: 8 }} size="middle"
            expandable={{ expandedRowRender: (r) => <div>{r.description || <Typography.Text type="secondary">No description</Typography.Text>}</div> }} />
        </Card>
      ) : null}

      <Modal title="Raise a support ticket" open={open} onCancel={() => setOpen(false)} onOk={() => void create()} okText="Submit ticket">
        <Form form={form} layout="vertical" initialValues={{ category: 'it', priority: 'normal' }}>
          <Form.Item name="category" label="Category" rules={[{ required: true }]}><Select options={CATS.map((c) => ({ value: c, label: c.toUpperCase() }))} /></Form.Item>
          <Form.Item name="priority" label="Priority" rules={[{ required: true }]}><Select options={PRIS.map((p) => ({ value: p, label: p.toUpperCase() }))} /></Form.Item>
          <Form.Item name="subject" label="Subject" rules={[{ required: true }]}><Input placeholder="One-line summary" /></Form.Item>
          <Form.Item name="description" label="Description"><Input.TextArea rows={3} placeholder="What is happening, and where?" /></Form.Item>
        </Form>
      </Modal>

      <Modal title="Resolve ticket" open={resolveId != null} onCancel={() => setResolveId(null)} onOk={() => void doResolve()} okText="Mark resolved">
        <Form form={resForm} layout="vertical">
          <Form.Item name="resolution" label="Resolution" rules={[{ required: true, message: 'Describe how it was fixed' }]}><Input.TextArea rows={3} placeholder="How was it fixed?" /></Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
