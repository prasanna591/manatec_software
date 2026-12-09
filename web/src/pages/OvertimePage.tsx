import { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Form, Input, InputNumber, Modal, Space, Table, Tag, Typography } from 'antd';
import type { TableProps } from 'antd';

import { api } from '../api/client';
import { isSessionExpired, useAuth } from '../auth/AuthContext';
import type { OvertimeRequestRow } from '../api/types';

const STATUS: Record<string, string> = { pending: 'gold', approved: 'green', rejected: 'red', cancelled: 'default' };
const dur = (m: number) => { const h = Math.floor(m / 60), mm = m % 60; return h ? (mm ? `${h}h ${mm}m` : `${h}h`) : `${mm}m`; };

function localIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function OvertimePage() {
  const { message } = App.useApp();
  const { signOut } = useAuth();
  const [mine, setMine] = useState<OvertimeRequestRow[]>([]);
  const [queue, setQueue] = useState<OvertimeRequestRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, q] = await Promise.all([api.overtimeMe(), api.overtimeApprovals().catch(() => [] as OvertimeRequestRow[])]);
      setMine(m); setQueue(q);
    } catch (e) { if (isSessionExpired(e)) return void signOut(); message.error(e instanceof Error ? e.message : 'Failed to load overtime'); }
    finally { setLoading(false); }
  }, [message, signOut]);

  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    const v = await form.validateFields();
    try {
      await api.overtimeCreate({ work_date: v.work_date, minutes: Number(v.minutes), reason: v.reason });
      message.success('Overtime request submitted'); setOpen(false); form.resetFields(); void load();
    } catch (e) { if (isSessionExpired(e)) return void signOut(); message.error(e instanceof Error ? e.message : 'Could not submit'); }
  };

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); message.success(ok); void load(); }
    catch (e) { if (isSessionExpired(e)) return void signOut(); message.error(e instanceof Error ? e.message : 'Action failed'); }
  };

  const cols = (showEmployee: boolean): NonNullable<TableProps<OvertimeRequestRow>['columns']> => [
    { title: 'Request', dataIndex: 'req_no', width: 110 },
    ...(showEmployee ? [{ title: 'Employee', dataIndex: 'employee_name', render: (v: string | null) => v || '—' }] : []),
    { title: 'Work date', dataIndex: 'work_date', width: 120 },
    { title: 'Duration', dataIndex: 'minutes', width: 100, render: (m: number) => dur(m) },
    { title: 'Reason', dataIndex: 'reason', ellipsis: true },
    { title: 'Status', dataIndex: 'status', width: 130, render: (s: string, r) => <Tag color={STATUS[s] ?? 'default'}>{r.status_label}</Tag> },
  ];

  const myCols: TableProps<OvertimeRequestRow>['columns'] = [
    ...cols(false),
    { title: 'Action', width: 110, render: (_, r) => r.status === 'pending'
      ? <Button size="small" onClick={() => void act(() => api.overtimeCancel(r.id), 'Request withdrawn')}>Withdraw</Button>
      : <Typography.Text type="secondary">—</Typography.Text> },
  ];

  const qCols: TableProps<OvertimeRequestRow>['columns'] = [
    ...cols(true),
    { title: 'Action', width: 180, render: (_, r) => (
      <Space>
        <Button size="small" type="primary" ghost onClick={() => void act(() => api.overtimeApprove(r.id), 'Approved')}>Approve</Button>
        <Button size="small" danger onClick={() => void act(() => api.overtimeReject(r.id, 'Not approved'), 'Rejected')}>Reject</Button>
      </Space>
    ) },
  ];

  const month = localIso().slice(0, 7);
  const monthMin = mine.filter((r) => r.status === 'approved' && r.work_date.startsWith(month)).reduce((s, r) => s + r.minutes, 0);

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card title="My overtime" extra={<Space><Typography.Text type="secondary">Approved this month: {dur(monthMin)}</Typography.Text><Button type="primary" onClick={() => setOpen(true)}>New OT request</Button></Space>}>
        <Table<OvertimeRequestRow> rowKey="id" columns={myCols} dataSource={mine} loading={loading} pagination={{ pageSize: 8 }} size="middle" />
      </Card>
      {queue.length > 0 ? (
        <Card title={`Approvals (${queue.length})`}>
          <Table<OvertimeRequestRow> rowKey="id" columns={qCols} dataSource={queue} loading={loading} pagination={{ pageSize: 8 }} size="middle" />
        </Card>
      ) : null}
      <Modal title="New overtime request" open={open} onCancel={() => setOpen(false)} onOk={() => void create()} okText="Submit request">
        <Form form={form} layout="vertical" initialValues={{ work_date: localIso() }}>
          <Form.Item name="work_date" label="Work date (YYYY-MM-DD)" rules={[{ required: true, pattern: /^\d{4}-\d{2}-\d{2}$/, message: 'Use YYYY-MM-DD' }]}><Input placeholder="YYYY-MM-DD" /></Form.Item>
          <Form.Item name="minutes" label="Minutes" rules={[{ required: true }]} extra="Minimum 15 minutes"><InputNumber min={15} max={720} style={{ width: '100%' }} /></Form.Item>
          <Form.Item name="reason" label="Reason" rules={[{ required: true }]}><Input.TextArea rows={3} placeholder="Why was overtime needed?" /></Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
