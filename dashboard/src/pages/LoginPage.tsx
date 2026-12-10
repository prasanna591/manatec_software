import { useState } from 'react';
import { Alert, Button, Card, Form, Input, Typography } from 'antd';
import { CheckCircleFilled, LockOutlined, UserOutlined } from '@ant-design/icons';

import { ApiError } from '../api/client';
import { useAuth } from '../auth/AuthContext';

interface LoginValues {
  username: string;
  password: string;
}

const HIGHLIGHTS = [
  'Tasks, attendance and approvals in one workspace',
  'Role-based access for every department',
  'Live plant data from the same API as the apps',
];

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
    <div className="login-page">
      <aside className="login-aside">
        <div className="login-mark" aria-hidden>
          M
        </div>
        <h1>Manatec Digital</h1>
        <p>Plant operations, all in one place.</p>
        <ul className="login-points">
          {HIGHLIGHTS.map((point) => (
            <li key={point}>
              <CheckCircleFilled style={{ color: 'rgba(255,255,255,.8)' }} />
              {point}
            </li>
          ))}
        </ul>
        <span className="login-aside-foot">Secure access for authorised plant staff.</span>
      </aside>

      <main className="login-main">
        <Card className="login-card" styles={{ body: { padding: 32 } }}>
          <Typography.Title
            level={3}
            style={{ margin: 0, fontSize: 24, letterSpacing: '-0.02em' }}
          >
            Sign in
          </Typography.Title>
          <Typography.Paragraph
            type="secondary"
            style={{ margin: '6px 0 20px', fontSize: 14 }}
          >
            Use your plant credentials to continue.
          </Typography.Paragraph>

          {error ? <Alert type="error" message={error} showIcon style={{ marginBottom: 20 }} /> : null}

          <Form<LoginValues>
            onFinish={onFinish}
            layout="vertical"
            requiredMark={false}
          >
            <Form.Item
              name="username"
              label="Username or employee code"
              rules={[{ required: true, message: 'Enter your username or employee code' }]}
            >
              <Input
                prefix={<UserOutlined />}
                autoComplete="username"
                placeholder="Enter your username"
                size="large"
                autoFocus
              />
            </Form.Item>
            <Form.Item
              name="password"
              label="Password"
              rules={[{ required: true, message: 'Enter your password' }]}
            >
              <Input.Password
                prefix={<LockOutlined />}
                autoComplete="current-password"
                placeholder="Enter your password"
                size="large"
              />
            </Form.Item>
            <Form.Item style={{ marginBottom: 0 }}>
              <Button type="primary" htmlType="submit" block size="large" loading={busy}>
                Sign in
              </Button>
            </Form.Item>
          </Form>

          <Typography.Text
            type="secondary"
            style={{ display: 'block', textAlign: 'center', marginTop: 20, fontSize: 12 }}
          >
            Need access? Contact your administrator.
          </Typography.Text>
        </Card>
      </main>
    </div>
  );
}
