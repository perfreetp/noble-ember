import { Alert, Button, Card, Form, Input, Typography, App as AntApp } from 'antd';
import { ExperimentOutlined, LockOutlined, UserOutlined } from '@ant-design/icons';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { ApiError } from '../lib/httpClient';

const REASON_TEXT = {
  'refresh-failed': '登录已过期或在别处退出，请重新登录',
  'external-clear': '另一个页签已退出登录，本页签已同步退出',
  logout: '你已退出登录',
  switch: '另一个页签切换了账号，请重新登录',
};

export default function LoginPage() {
  const { login, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { message } = AntApp.useApp();
  const [loading, setLoading] = useState(false);

  const redirectTo = location.state?.from || '/patients';
  const reason = location.state?.reason;
  useEffect(() => {
    if (reason && REASON_TEXT[reason]) message.warning(REASON_TEXT[reason]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reason]);

  if (isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  const onFinish = async (values) => {
    setLoading(true);
    try {
      const user = await login(values.username.trim(), values.password);
      message.success(`欢迎回来，${user.name}`);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        message.error('用户名或密码错误，请重试');
      } else if (err.isNetwork) {
        message.error('网络不可用，请检查连接后再登录');
      } else {
        message.error(err.message || '登录失败');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #e6f4ff 0%, #f0f5ff 50%, #f9f0ff 100%)',
        padding: 16,
      }}
    >
      <Card style={{ width: 400, boxShadow: '0 10px 40px rgba(0,45,110,.12)' }} bordered={false}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <ExperimentOutlined style={{ fontSize: 40, color: '#1677ff' }} />
          <Typography.Title level={3} style={{ marginTop: 12, marginBottom: 4 }}>
            运动损伤康复打卡系统
          </Typography.Title>
          <Typography.Text type="secondary">训练师工作台 · 登录</Typography.Text>
        </div>
        <Form
          layout="vertical"
          initialValues={{ username: 'trainer', password: '123456' }}
          onFinish={onFinish}
          size="large"
        >
          <Form.Item
            name="username"
            label="账号"
            rules={[{ required: true, message: '请输入账号' }]}
          >
            <Input prefix={<UserOutlined />} placeholder="trainer" autoComplete="username" />
          </Form.Item>
          <Form.Item
            name="password"
            label="密码"
            rules={[{ required: true, message: '请输入密码' }]}
          >
            <Input.Password prefix={<LockOutlined />} placeholder="••••••" autoComplete="current-password" />
          </Form.Item>
          <Form.Item style={{ marginBottom: 8 }}>
            <Button type="primary" htmlType="submit" block loading={loading}>
              登录
            </Button>
          </Form.Item>
        </Form>
        <Typography.Paragraph type="secondary" style={{ fontSize: 12, textAlign: 'center', marginBottom: 0 }}>
          演示账号 trainer / 123456（访问令牌 15 分钟过期，可用调试面板模拟）
        </Typography.Paragraph>
      </Card>
    </div>
  );
}
