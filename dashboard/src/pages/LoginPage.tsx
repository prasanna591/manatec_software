import { useState } from 'react';
import { Alert, Button, Card, Form, Input, Typography } from 'antd';
import { LockOutlined, UserOutlined } from '@ant-design/icons';

import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';

interface LoginValues {
  username: string;
  password: string;
}

export default function LoginPage() {
  const { signIn } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFinish(values: LoginValues) {
    setBusy(true);
    setError(null);
    try {
      await signIn(values.username, values.password);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Sign in failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--color-bg)' }}>
      <Card
        style={{ width: 360 }}
        styles={{ body: { padding: 32 } }}
      >
        <Typography.Title level={3} style={{ margin: 0, textAlign: 'center', fontSize: 24, letterSpacing: '-0.01em' }}>
          Manatec Digital
        </Typography.Title>
        <Typography.Paragraph type="secondary" style={{ textAlign: 'center', marginTop: 8, fontSize: 14, color: 'var(--color-text-muted)' }}>
          Plant operations — sign in to your account
        </Typography.Paragraph>

        {error ? <Alert type="error" message={error} showIcon style={{ marginBottom: 20 }} /> : null}

        <Form<LoginValues> onFinish={onFinish} layout="vertical" requiredMark={false} style={{ marginTop: 16 }}>
          <Form.Item
            name="username"
            label="Employee code"
            rules={[{ required: true, message: 'Enter your employee code' }]}
          >
            <Input prefix={<UserOutlined />} autoComplete="username" placeholder="e.g. manager" size="large" />
          </Form.Item>
          <Form.Item
            name="password"
            label="Password"
            rules={[{ required: true, message: 'Enter your password' }]}
          >
            <Input.Password prefix={<LockOutlined />} autoComplete="current-password" placeholder="Password" size="large" />
          </Form.Item>
          <Form.Item style={{ marginBottom: 0 }}>
            <Button type="primary" htmlType="submit" block size="large" loading={busy}>
              Sign in
            </Button>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
}
