/**
 * 患者疗程页。
 * 页头统计条与患者卡片列表是两个独立组件，却使用同一个 queryKey，
 * 同时挂载时查询层只发出一次网络请求（调试面板可见 query:dedup）。
 */
import {
  Alert,
  Avatar,
  Button,
  Card,
  Col,
  Empty,
  Progress,
  Row,
  Segmented,
  Skeleton,
  Space,
  Statistic,
  Tag,
  Typography,
} from 'antd';
import { CalendarOutlined, ReloadOutlined } from '@ant-design/icons';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import 'dayjs/locale/zh-cn';
import { useQuery } from '../lib/queryClient';
import { patientsApi, queryKeys } from '../lib/api';
import { ApiError } from '../lib/httpClient';
import PainTrend from '../components/PainTrend';

dayjs.extend(relativeTime);
dayjs.locale('zh-cn');

const STALE_MS = 30 * 1000;

/** 组件 A：页头统计（与卡片列表共享同一份缓存） */
function PatientsStatsBar() {
  const { data } = useQuery(queryKeys.patients, () => patientsApi.list(), { staleMs: STALE_MS });
  const patients = data || [];
  const totalWeek = patients.reduce((sum, p) => sum + p.weekCompleted, 0);
  const totalPlan = patients.reduce((sum, p) => sum + p.planPerWeek, 0);
  const recentCount = patients.filter((p) => p.lastCheckinAt && dayjs().diff(dayjs(p.lastCheckinAt), 'day') <= 2).length;

  return (
    <Row gutter={12} style={{ marginBottom: 16 }}>
      <Col span={8}>
        <Card size="small"><Statistic title="在管患者" value={patients.length} suffix="人" loading={!data} /></Card>
      </Col>
      <Col span={8}>
        <Card size="small">
          <Statistic title="本周累计打卡" value={totalWeek} suffix={`/ 计划 ${totalPlan} 次`} loading={!data} />
        </Card>
      </Col>
      <Col span={8}>
        <Card size="small">
          <Statistic title="近 2 天有训练的患者" value={recentCount} suffix={`/ ${patients.length}`} loading={!data} />
        </Card>
      </Col>
    </Row>
  );
}

function PatientCard({ patient }) {
  const navigate = useNavigate();
  const pct = Math.min(100, Math.round((patient.weekCompleted / patient.planPerWeek) * 100));
  return (
    <Card
      size="small"
      hoverable
      onClick={() => navigate(`/checkin/${patient.id}`)}
      actions={[
        <Button
          type="link"
          icon={<CalendarOutlined />}
          onClick={(e) => {
            e.stopPropagation();
            navigate(`/checkin/${patient.id}`);
          }}
        >
          进入本周打卡
        </Button>,
      ]}
    >
      <Space align="start" style={{ width: '100%' }}>
        <Avatar size={44} style={{ backgroundColor: patient.avatarColor, flex: 'none' }}>
          {patient.name.slice(0, 1)}
        </Avatar>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Space size={8} wrap>
            <Typography.Text strong>{patient.name}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              {patient.gender} · {patient.age} 岁
            </Typography.Text>
          </Space>
          <div>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>{patient.injury}</Typography.Text>
          </div>
        </div>
      </Space>

      <div style={{ marginTop: 12 }}>
        <Tag color="blue">{patient.stage}</Tag>
      </div>

      <div style={{ marginTop: 8 }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          本周完成 {patient.weekCompleted} / {patient.planPerWeek} 次
        </Typography.Text>
        <Progress percent={pct} size="small" status={pct >= 100 ? 'success' : 'active'} />
      </div>

      <Row justify="space-between" align="middle" style={{ marginTop: 8 }} gutter={8}>
        <Col style={{ minWidth: 0 }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>最近打卡</Typography.Text>
          <div style={{ fontSize: 13 }}>
            {patient.lastCheckinAt
              ? dayjs(patient.lastCheckinAt).format('MM-DD HH:mm')
              : <Typography.Text type="secondary" style={{ fontSize: 12 }}>暂无记录</Typography.Text>}
          </div>
        </Col>
        <Col style={{ textAlign: 'right' }}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>疼痛趋势</Typography.Text>
          <PainTrend data={patient.painTrend} />
        </Col>
      </Row>
    </Card>
  );
}

/** 组件 B：患者卡片列表（与统计条同 key，合并请求） */
function PatientsGrid({ stageFilter }) {
  const { data, loading, error, refetch, fetching } = useQuery(
    queryKeys.patients,
    () => patientsApi.list(),
    { staleMs: STALE_MS }
  );

  if (loading) {
    return <Row gutter={[12, 12]}>{Array.from({ length: 6 }).map((_, i) => (
      <Col xs={24} sm={12} xl={8} key={i}><Skeleton active paragraph={{ rows: 4 }} /></Col>
    ))}</Row>;
  }

  if (error && !data) {
    return (
      <Alert
        type={error instanceof ApiError && error.isNetwork ? 'warning' : 'error'}
        showIcon
        message={error instanceof ApiError && error.isNetwork ? '网络连接失败，无法加载患者列表' : '加载失败'}
        description={error.message}
        action={<Button size="small" icon={<ReloadOutlined />} onClick={refetch}>重试</Button>}
      />
    );
  }

  const filtered = stageFilter === 'all'
    ? data
    : data.filter((p) => p.stage.startsWith(stageFilter));

  return (
    <>
      {error && (
        <Alert
          style={{ marginBottom: 12 }}
          type="warning"
          showIcon
          message="当前展示的是缓存数据，后台刷新失败"
          description={error.message}
          action={<Button size="small" onClick={refetch}>重试</Button>}
        />
      )}
      <Space style={{ marginBottom: 12 }}>
        <Tag color={fetching ? 'processing' : 'default'}>
          {fetching ? '后台刷新中…' : `缓存 ${STALE_MS / 1000}s 内有效`}
        </Tag>
        <Button size="small" icon={<ReloadOutlined />} onClick={refetch}>手动刷新</Button>
      </Space>
      {filtered.length === 0 ? (
        <Empty description="该阶段暂无患者" />
      ) : (
        <Row gutter={[12, 12]}>
          {filtered.map((p) => (
            <Col xs={24} sm={12} xl={8} key={p.id}>
              <PatientCard patient={p} />
            </Col>
          ))}
        </Row>
      )}
    </>
  );
}

export default function PatientsPage() {
  const [stageFilter, setStageFilter] = useState('all');
  const stages = useMemo(() => [
    { label: '全部阶段', value: 'all' },
    { label: '第一阶段', value: '第一阶段' },
    { label: '第二阶段', value: '第二阶段' },
    { label: '第三阶段', value: '第三阶段' },
    { label: '第四阶段', value: '第四阶段' },
  ], []);

  return (
    <div>
      <Typography.Title level={4} style={{ marginTop: 0 }}>患者疗程总览</Typography.Title>
      <PatientsStatsBar />
      <Segmented options={stages} value={stageFilter} onChange={setStageFilter} style={{ marginBottom: 16 }} />
      <PatientsGrid stageFilter={stageFilter} />
    </div>
  );
}
