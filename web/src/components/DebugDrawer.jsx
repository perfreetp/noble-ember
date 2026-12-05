/**
 * 调试抽屉：把请求层与缓存层的内部行为实时可视化，
 * 并提供演示开关（模拟断网 / 立即令 access token 过期 / 调整缓存失效时间）。
 */
import { useEffect, useRef, useState } from 'react';
import {
  Badge,
  Button,
  Divider,
  Drawer,
  InputNumber,
  Segmented,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import { ClearOutlined, ReloadOutlined } from '@ant-design/icons';
import { eventLog } from '../lib/events';
import { httpClient, networkSim } from '../lib/httpClient';
import { queryClient } from '../lib/queryClient';
import { getDrafts } from '../lib/offlineQueue';

const TYPE_COLOR = {
  'request:send': 'default',
  'request:done': 'green',
  'request:token-expired': 'orange',
  'request:network-error': 'red',
  'request:network-blocked': 'red',
  'refresh:start': 'gold',
  'refresh:success': 'lime',
  'refresh:failed': 'red',
  'queue:enqueue': 'orange',
  'queue:replay': 'geekblue',
  'queue:reject-all': 'red',
  'query:fetch': 'blue',
  'query:dedup': 'purple',
  'query:cache-hit': 'cyan',
  'query:cached': 'green',
  'query:invalidate': 'volcano',
  'query:error': 'red',
  'draft:enqueue': 'orange',
  'draft:syncing': 'gold',
  'draft:synced': 'green',
  'draft:conflict': 'red',
  'draft:wait-network': 'orange',
  'network:offline': 'red',
  'network:online': 'green',
  'auth:session-event': 'magenta',
};

const FILTERS = [
  { label: '全部', value: 'all' },
  { label: '请求/令牌', value: 'http' },
  { label: '查询缓存', value: 'query' },
  { label: '离线草稿', value: 'draft' },
  { label: '会话', value: 'auth' },
];

function matchFilter(type, filter) {
  if (filter === 'all') return true;
  if (filter === 'http') return type.startsWith('request:') || type.startsWith('refresh:') || type.startsWith('queue:') || type.startsWith('sim:');
  if (filter === 'query') return type.startsWith('query:');
  if (filter === 'draft') return type.startsWith('draft:') || type.startsWith('network:');
  if (filter === 'auth') return type.startsWith('auth:');
  return true;
}

export default function DebugDrawer({ trigger }) {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState(() => eventLog.list());
  const [filter, setFilter] = useState('all');
  const [offline, setOffline] = useState(networkSim.isOffline());
  const [staleSec, setStaleSec] = useState(Math.round(queryClient.DEFAULT_STALE_MS / 1000));
  const [tick, setTick] = useState(0);
  const listRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const unsub = eventLog.subscribe(() => setEvents(eventLog.list()));
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => {
      unsub();
      clearInterval(timer);
    };
  }, [open]);

  const rows = events
    .filter((e) => matchFilter(e.type, filter))
    .slice(-80)
    .reverse();

  return (
    <>
      <span onClick={() => setOpen(true)}>{trigger}</span>
      <Drawer
        title="请求层 / 缓存层 调试面板"
        width={760}
        open={open}
        onClose={() => setOpen(false)}
        extra={<Button size="small" icon={<ClearOutlined />} onClick={() => { eventLog.clear(); setEvents([]); }}>清空</Button>}
      >
        <Space wrap size="large" style={{ marginBottom: 8 }}>
          <Space>
            <Typography.Text strong>模拟断网</Typography.Text>
            <Switch
              checked={offline}
              onChange={(v) => {
                networkSim.setOffline(v);
                setOffline(v);
              }}
              checkedChildren="离线"
              unCheckedChildren="在线"
            />
          </Space>
          <Space>
            <Typography.Text strong>令 access token 立即过期</Typography.Text>
            <Tooltip title="抹掉本地访问令牌（保留刷新令牌），下一次请求将 401 → 排队 → 刷新 → 按序重放">
              <Button
                size="small"
                onClick={() => {
                  networkSim.expireAccessToken();
                  setTick((t) => t + 1);
                }}
              >
                模拟过期
              </Button>
            </Tooltip>
          </Space>
          <Space>
            <Typography.Text strong>缓存失效时间(秒)</Typography.Text>
            <InputNumber
              min={0}
              max={3600}
              value={staleSec}
              onChange={(v) => {
                setStaleSec(v ?? 30);
                queryClient.setStaleTime('*', (v ?? 30) * 1000);
              }}
            />
            <Button size="small" icon={<ReloadOutlined />} onClick={() => queryClient.clearAll()}>
              清空缓存
            </Button>
          </Space>
        </Space>

        <Space wrap style={{ marginBottom: 8 }}>
          <Badge status={httpClient.isRefreshing() ? 'processing' : 'default'} text={httpClient.isRefreshing() ? '刷新令牌进行中' : '无刷新任务'} />
          <Tag>等待队列 {httpClient.queueLength()}</Tag>
          <Tag color="orange">本地草稿 {getDrafts().length}</Tag>
          <Tag color="blue">缓存条目 {queryClient && events.filter((e) => e.type === 'query:cached').length}</Tag>
        </Space>
        <Divider style={{ margin: '8px 0' }} />

        <Segmented options={FILTERS} value={filter} onChange={setFilter} size="small" style={{ marginBottom: 8 }} />

        <Table
          ref={listRef}
          rowKey="id"
          size="small"
          pagination={false}
          scroll={{ y: 420 }}
          dataSource={rows}
          columns={[
            {
              title: '时间',
              dataIndex: 'time',
              width: 92,
              render: (t) => new Date(t).toLocaleTimeString('zh-CN', { hour12: false }),
            },
            {
              title: '事件',
              dataIndex: 'type',
              width: 170,
              render: (t) => <Tag color={TYPE_COLOR[t] || 'default'} style={{ marginInlineEnd: 0 }}>{t}</Tag>,
            },
            {
              title: '详情',
              dataIndex: 'detail',
              render: (d) => (
                <Typography.Text code style={{ fontSize: 12, whiteSpace: 'pre-wrap' }}>
                  {JSON.stringify(d, null, 0)}
                </Typography.Text>
              ),
            },
          ]}
        />
        <Typography.Paragraph type="secondary" style={{ marginTop: 12, fontSize: 12 }}>
          提示：先点「模拟过期」，再同时打开两个会发请求的页面或刷新列表，可观察多个请求入队、
          刷新成功后按 order 1..n 串行重放；点「模拟断网」后提交打卡会生成草稿，恢复在线自动补传。
          <span style={{ display: 'none' }}>{tick}</span>
        </Typography.Paragraph>
      </Drawer>
    </>
  );
}
