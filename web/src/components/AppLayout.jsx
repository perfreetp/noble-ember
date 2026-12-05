import { Avatar, Badge, Button, Layout, Menu, Space, Tag, Tooltip, Typography } from 'antd';
import {
  CalendarOutlined,
  ExperimentOutlined,
  LogoutOutlined,
  TeamOutlined,
  WifiOutlined,
  DisconnectOutlined,
  BugOutlined,
} from '@ant-design/icons';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import DebugDrawer from './DebugDrawer';
import { useDrafts, useOnline } from './hooks';

const { Header, Sider, Content } = Layout;

export default function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const online = useOnline();
  const drafts = useDrafts();
  const pendingCount = drafts.filter((d) => d.status !== 'synced').length;
  const selectedKey = location.pathname.startsWith('/checkin') ? '/checkin' : '/patients';

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Sider theme="dark" width={210} breakpoint="lg" collapsedWidth="0">
        <div style={{ height: 56, display: 'flex', alignItems: 'center', gap: 8, padding: '0 20px' }}>
          <ExperimentOutlined style={{ fontSize: 22, color: '#69b1ff' }} />
          <Typography.Text strong style={{ color: '#fff', fontSize: 15 }}>
            康复打卡系统
          </Typography.Text>
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[selectedKey]}
          onClick={({ key }) => navigate(key)}
          items={[
            { key: '/patients', icon: <TeamOutlined />, label: '患者疗程' },
            {
              key: '/checkin',
              icon: <CalendarOutlined />,
              label: (
                <Badge count={pendingCount} size="small" offset={[10, -2]}>
                  本周训练打卡
                </Badge>
              ),
            },
          ]}
        />
      </Sider>
      <Layout>
        <Header
          style={{
            background: '#fff',
            padding: '0 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            boxShadow: '0 1px 4px rgba(0,21,41,.08)',
          }}
        >
          <Space size="middle">
            <Tag
              icon={online ? <WifiOutlined /> : <DisconnectOutlined />}
              color={online ? 'success' : 'default'}
              style={{ marginInlineEnd: 0 }}
            >
              {online ? '在线' : '离线（未同步将进入草稿）'}
            </Tag>
            {pendingCount > 0 && (
              <Tooltip title="在「本周训练打卡」页查看未同步草稿">
                <Tag color="processing">未同步草稿 {pendingCount}</Tag>
              </Tooltip>
            )}
          </Space>
          <Space size="middle">
            <DebugDrawer
              trigger={(
                <Button type="text" icon={<BugOutlined />}>
                  调试面板
                </Button>
              )}
            />
            <Avatar style={{ backgroundColor: '#1677ff' }}>
              {user?.name?.slice(0, 1) || 'T'}
            </Avatar>
            <div style={{ lineHeight: 1.2 }}>
              <div style={{ fontWeight: 600 }}>{user?.name}</div>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {user?.title}
              </Typography.Text>
            </div>
            <Button danger type="primary" ghost icon={<LogoutOutlined />} onClick={logout}>
              退出登录
            </Button>
          </Space>
        </Header>
        <Content style={{ margin: 16 }}>
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
