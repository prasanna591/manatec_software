import { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Form, Input, InputNumber, Modal, Select, Space, Table, Tag, Typography } from 'antd';
import type { TableProps } from 'antd';

import { api } from '../api/client';
import { isSessionExpired, useAuth } from '../auth/AuthContext';
import type { ExpenseClaim } from '../api/types';

const STATUS: Record<string, string> = { pending: 'gold', approved: 'green', rejected: 'red', cancelled: 'default' };
const CATS = ['travel', 'food', 'medical', 'office', 'fuel', 'other'];

function localIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function ExpensesPage() {
  const { message } = App.useApp();
  const { signOut } = useAuth();
  const [mine, setMine] = useState<ExpenseClaim[]>([]);
  const [queue, setQueue] = useState<ExpenseClaim[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form] = Form.useForm();

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [m, q] = await Promise.all([api.expensesMe(), api.expensesApprovals().catch(() => [] as ExpenseClaim[])]);
      setMine(m);
      setQueue(q);
    } catch (e) {
      if (isSessionExpired(e)) return void signOut();
      message.error(e instanceof Error ? e.message : 'Failed to load expenses');
    } finally {
      setLoading(false);
    }
  }, [message, signOut]);

  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    const v = await form.validateFields();
    try {
      await api.expenseCreate({
        category: v.category,
        amount: Number(v.amount),
        expense_date: v.expense_date,
        description: v.description,
      });
      message.success('Claim submitted');
      setOpen(false);
      form.resetFields();
      void load();
    } catch (e) {
      if (isSessionExpired(e)) return void signOut();
      message.error(e instanceof Error ? e.message : 'Could not submit claim');
    }
  };

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    try { await fn(); message.success(ok); void load(); }
    catch (e) { if (isSessionExpired(e)) return void signOut(); message.error(e instanceof Error ? e.message : 'Action failed'); }
  };

  const cols = (showEmployee: boolean): NonNullable<TableProps<ExpenseClaim>['columns']> => [
    { title: 'Claim', dataIndex: 'claim_no', width: 110 },
    ...(showEmployee ? [{ title: 'Employee', dataIndex: 'employee_name', render: (v: string | null) => v || '—' }] : []),
    { title: 'Category', dataIndex: 'category', width: 100, render: (v: string) => v.toUpperCase() },
    { title: 'Date', dataIndex: 'expense_date', width: 110 },
    { title: 'Amount', dataIndex: 'amount', width: 110, align: 'right', render: (v: number) => `₹${v.toLocaleString('en-IN')}` },
    { title: 'Description', dataIndex: 'description', ellipsis: true },
    { title: 'Status', dataIndex: 'status', width: 120, render: (s: string, r) => <Tag color={STATUS[s] ?? 'default'}>{r.status_label}</Tag> },
  ];

  const myCols: TableProps<ExpenseClaim>['columns'] = [
    ...cols(false),
    {
      title: 'Action', width: 110, render: (_, r) => r.status === 'pending'
        ? <Button size="small" onClick={() => void act(() => api.expenseCancel(r.id), 'Claim withdrawn')}>Withdraw</Button>
        : <Typography.Text type="secondary">—</Typography.Text>,
    },
  ];

  const qCols: TableProps<ExpenseClaim>['columns'] = [
    ...cols(true),
    {
      title: 'Action', width: 180, render: (_, r) => (
        <Space>
          <Button size="small" type="primary" ghost onClick={() => void act(() => api.expenseApprove(r.id), 'Approved')}>Approve</Button>
          <Button size="small" danger onClick={() => void act(() => api.expenseReject(r.id, 'Not approved'), 'Rejected')}>Reject</Button>
        </Space>
      ),
    },
  ];

  const approved = mine.filter((c) => c.status === 'approved').reduce((s, c) => s + c.amount, 0);

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Card
        title="My expense claims"
        extra={<Space><Typography.Text type="secondary">Approved: ₹{approved.toLocaleString('en-IN')}</Typography.Text><Button type="primary" onClick={() => setOpen(true)}>New claim</Button></Space>}
      >
        <Table<ExpenseClaim> rowKey="id" columns={myCols} dataSource={mine} loading={loading} pagination={{ pageSize: 8 }} size="middle" />
      </Card>

      {queue.length > 0 ? (
        <Card title={`Approvals (${queue.length})`}>
          <Table<ExpenseClaim> rowKey="id" columns={qCols} dataSource={queue} loading={loading} pagination={{ pageSize: 8 }} size="middle" />
        </Card>
      ) : null}

      <Modal title="New expense claim" open={open} onCancel={() => setOpen(false)} onOk={() => void create()} okText="Submit claim">
        <Form form={form} layout="vertical" initialValues={{ category: 'travel', expense_date: localIso() }}>
          <Form.Item name="category" label="Category" rules={[{ required: true }]}><Select options={CATS.map((c) => ({ value: c, label: c.toUpperCase() }))} /></Form.Item>
          <Form.Item name="amount" label="Amount (INR)" rules={[{ required: true }]}><InputNumber min={1} style={{ width: '100%' }} /></Form.Item>
          <Form.Item name="expense_date" label="Expense date (YYYY-MM-DD)" rules={[{ required: true, pattern: /^\d{4}-\d{2}-\d{2}$/, message: 'Use YYYY-MM-DD' }]}><Input placeholder="YYYY-MM-DD" /></Form.Item>
          <Form.Item name="description" label="Description" rules={[{ required: true }]}><Input placeholder="What was this for?" /></Form.Item>
        </Form>
      </Modal>
    </Space>
  );
}
