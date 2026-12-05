/**
 * 本周训练打卡页。
 *
 * - 顶部患者选择器；URL 参数 /checkin/:patientId 可直达；
 * - 疗程摘要卡、本周记录表、疼痛趋势卡是三个独立组件，共用 queryKey program:<id>，
 *   同时挂载只产生一次网络请求（调试面板可见 query:dedup / query:cache-hit）；
 * - 打卡成功或草稿补传成功后缓存失效，三个组件一起回显最新进度；
 * - 页面顶部挂离线草稿面板。
 */
import {
  Alert,
  Card,
  Col,
  Empty,
  Row,
  Select,
  Skeleton,
  Space,
  Table,
  Tag,
  Timeline,
  Typography,
} from 'antd';
import dayjs from 'dayjs';
import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '../lib/queryClient';
import { patientsApi, queryKeys } from '../lib/api';
import { ApiError } from '../lib/httpClient';
import CheckinForm from '../components/CheckinForm';
import DraftsPanel from '../components/DraftsPanel';
import PainTrend from '../components/PainTrend';

const STALE_MS = 30 * 1000;

function useProgram(patientId) {
  return useQuery(
    queryKeys.program(patientId),
    () => patientsApi.program(patientId),
    { staleMs: STALE_MS, enabled: Boolean(patientId) }
  );
}

/* ---------- 组件 1：疗程摘要（康复阶段 / 本周完成 / 最近打卡） ---------- */
function ProgramSummary({ patientId }) {
  const { data, loading } = useProgram(patientId);
  if (loading && !data) return <Skeleton active paragraph={{ rows: 3 }} />;
  if (!data) return null;
  const latest = data.weekCheckins?.[0];
  return (
    <Card size="small" title="疗程摘要">
      <Row gutter={[16, 12]}>
        <Col span={24}>
          <Typography.Text type="secondary">康复阶段</Typography.Text>
          <div><Tag color="blue" style={{ fontSize: 14, padding: '2px 10px', marginTop: 4 }}>{data.program.stage}</Tag></div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>目标：{data.program.goal}</Typography.Text>
        </Col>
        <Col xs={12} md={8}>
          <Typography.Text type="secondary">本周完成</Typography.Text>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#1677ff' }}>
            {data.weekCompleted}
            <Typography.Text type="secondary" style={{ fontSize: 13, fontWeight: 400 }}> / {data.program.planPerWeek} 次</Typography.Text>
          </div>
        </Col>
        <Col xs={12} md={8}>
          <Typography.Text type="secondary">疗程版本</Typography.Text>
          <div style={{ fontSize: 22, fontWeight: 700 }}>v{data.program.version}</div>
        </Col>
        <Col xs={24} md={8}>
          <Typography.Text type="secondary">最近一次打卡</Typography.Text>
          <div style={{ fontSize: 15, fontWeight: 600 }}>
            {latest ? dayjs(latest.created_at).format('MM-DD HH:mm') : '暂无'}
          </div>
          {latest && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{latest.exercise}</Typography.Text>}
        </Col>
      </Row>
    </Card>
  );
}

/* ---------- 组件 2：本周打卡记录表 ---------- */
function WeekCheckinTable({ patientId }) {
  const { data, loading, error, refetch } = useProgram(patientId);
  if (loading && !data) return <Skeleton active paragraph={{ rows: 5 }} />;
  if (error && !data) {
    return (
      <Alert
        type={error instanceof ApiError && error.isNetwork ? 'warning' : 'error'}
        showIcon
        message="疗程记录加载失败"
        description={error.message}
        action={<a onClick={refetch}>重试</a>}
      />
    );
  }
  const rows = data?.weekCheckins || [];
  return (
    <Card
      size="small"
      title={`本周训练记录（${data?.weekRange?.start} ~ ${data?.weekRange?.end}）`}
      extra={<Tag>{rows.length} 条</Tag>}
    >
      {rows.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="本周还没有打卡，从左侧提交第一条吧" />
      ) : (
        <Table
          size="small"
          rowKey="id"
          pagination={false}
          scroll={{ x: 640 }}
          dataSource={rows}
          columns={[
            { title: '日期', dataIndex: 'checkin_date', width: 110, render: (v) => dayjs(v).format('MM-DD ddd') },
            { title: '动作', dataIndex: 'exercise' },
            { title: '组数', dataIndex: 'sets', width: 70 },
            { title: '次数', dataIndex: 'reps', width: 70 },
            {
              title: '疼痛', dataIndex: 'pain_score', width: 90,
              render: (v) => <Tag color={v > 6 ? 'red' : v > 3 ? 'orange' : 'green'}>{v} 分</Tag>,
            },
            {
              title: '备注', dataIndex: 'note', ellipsis: true,
              render: (v) => v || <Typography.Text type="secondary">—</Typography.Text>,
            },
            {
              title: '提交时间', dataIndex: 'created_at', width: 140,
              render: (v) => dayjs(v).format('MM-DD HH:mm'),
            },
          ]}
        />
      )}
    </Card>
  );
}

/* ---------- 组件 3：疼痛趋势（同一查询的第三消费者） ---------- */
function PainTrendCard({ patientId }) {
  const { data, loading } = useProgram(patientId);
  if (loading && !data) return <Skeleton active paragraph={{ rows: 4 }} />;
  if (!data) return null;
  const trend = data.painTrend || [];
  const values = trend.map((t) => t.pain_score);
  return (
    <Card size="small" title="疼痛趋势（最近 12 次打卡）">
      {values.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无数据" />
      ) : (
        <>
          <PainTrend data={values} width={280} height={56} />
          <Timeline
            style={{ marginTop: 12 }}
            items={trend.slice(-5).map((t) => ({
              color: t.pain_score > 6 ? 'red' : t.pain_score > 3 ? 'orange' : 'green',
              children: (
                <Space size={8}>
                  <Typography.Text style={{ fontSize: 12 }}>{dayjs(t.checkin_date).format('MM-DD')}</Typography.Text>
                  <Tag color={t.pain_score > 6 ? 'red' : t.pain_score > 3 ? 'orange' : 'green'}>
                    {t.pain_score} 分
                  </Tag>
                </Space>
              ),
            }))}
          />
        </>
      )}
    </Card>
  );
}

export default function CheckinPage() {
  const { patientId: routeId } = useParams();
  const navigate = useNavigate();
  const [selectedId, setSelectedId] = useState(routeId ? Number(routeId) : null);
  const patientId = selectedId;

  // 患者列表独立查询（与患者疗程页共享缓存 key）
  const { data: patients = [], loading: listLoading } = useQuery(
    queryKeys.patients,
    () => patientsApi.list(),
    { staleMs: STALE_MS }
  );

  const options = useMemo(
    () => patients.map((p) => ({ value: p.id, label: `${p.name} · ${p.injury}（${p.stage}）` })),
    [patients]
  );
  const currentPatient = patients.find((p) => p.id === patientId);

  // 页面本身也订阅疗程查询：与下方三个组件同 key，合并为同一次请求；
  // 用于给打卡表单提供实时 baseVersion（提交成功缓存刷新后版本号自动推进）
  const { data: programData, loading: programLoading } = useProgram(patientId || 0);

  return (
    <div>
      <Typography.Title level={4} style={{ marginTop: 0 }}>本周训练打卡</Typography.Title>

      <DraftsPanel />

      <Card size="small" style={{ marginBottom: 16 }}>
        <Space wrap>
          <Typography.Text strong>选择患者：</Typography.Text>
          <Select
            showSearch
            style={{ width: 380 }}
            placeholder="请选择需要打卡的患者"
            optionFilterProp="label"
            loading={listLoading}
            value={patientId}
            options={options}
            onChange={(v) => {
              setSelectedId(v);
              navigate(`/checkin/${v}`);
            }}
          />
          {currentPatient && (
            <Tag color="blue">{currentPatient.name} · 本周已完成 {currentPatient.weekCompleted} 次</Tag>
          )}
        </Space>
      </Card>

      {!patientId ? (
        <Empty description="请先选择一位患者" style={{ marginTop: 60 }} />
      ) : (
        <Row gutter={[16, 16]}>
          <Col xs={24} lg={10}>
            {programLoading && !programData ? (
              <Skeleton active paragraph={{ rows: 6 }} />
            ) : (
              <CheckinForm
                key={`${patientId}-${programData?.program?.version ?? 0}`}
                patientId={patientId}
                patientName={currentPatient?.name || `患者${patientId}`}
                baseVersion={programData?.program?.version ?? 1}
              />
            )}
          </Col>
          <Col xs={24} lg={14}>
            <Space direction="vertical" size={16} style={{ width: '100%' }}>
              <ProgramSummary patientId={patientId} />
              <PainTrendCard patientId={patientId} />
            </Space>
          </Col>
          <Col span={24}>
            <WeekCheckinTable patientId={patientId} />
          </Col>
        </Row>
      )}
    </div>
  );
}
