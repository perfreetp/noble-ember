/**
 * 版本冲突弹窗：展示“你要提交的内容”与“服务端当前内容”的差异，
 * 由在线提交收到 409 或离线草稿补传遇到 409 时打开。
 */
import { Alert, Descriptions, Modal, Table, Tag, Typography } from 'antd';
import dayjs from 'dayjs';

function FieldRow({ label, local, remote }) {
  const same = String(local) === String(remote);
  return (
    <Descriptions size="small" column={3} bordered style={{ marginTop: 8 }}>
      <Descriptions.Item label={label}>
        <Typography.Text delete={!same} type={same ? undefined : 'secondary'}>
          {local}
        </Typography.Text>
      </Descriptions.Item>
      <Descriptions.Item label="服务端当前">
        <Typography.Text style={{ color: same ? undefined : '#cf1322' }} strong={!same}>
          {remote}
        </Typography.Text>
      </Descriptions.Item>
      <Descriptions.Item label="状态">
        {same ? <Tag color="default">一致</Tag> : <Tag color="warning">不同</Tag>}
      </Descriptions.Item>
    </Descriptions>
  );
}

export default function ConflictModal({ open, conflict, onCancel, onRebase, onDiscard, mode = 'submit' }) {
  if (!conflict) return null;
  const yours = conflict.yourSubmission || {};
  const serverLatest = conflict.serverWeekCheckins?.[0] || {};

  return (
    <Modal
      open={open}
      title="记录已在别处被修改"
      width={720}
      onCancel={onCancel}
      okText="以服务端版本为基准合并后重提"
      cancelText={mode === 'draft' ? '保留草稿，稍后处理' : '放弃本次提交'}
      onOk={onRebase}
      maskClosable={false}
    >
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 12 }}
        message={`疗程版本已从 v${conflict.baseVersion} 变为 v${conflict.currentVersion}（更新于 ${dayjs(conflict.currentUpdatedAt).format('MM-DD HH:mm:ss')}）`}
        description="另一个页签或设备已经写入了新的打卡记录。请比对下面的差异：合并重提会保留你填写的训练内容，仅把基准版本更新为服务端最新版本。"
      />

      <Typography.Text strong>字段差异</Typography.Text>
      <FieldRow label="动作" local={yours.exercise} remote={serverLatest.exercise || '—'} />
      <FieldRow label="组数" local={yours.sets} remote={serverLatest.sets ?? '—'} />
      <FieldRow label="次数" local={yours.reps} remote={serverLatest.reps ?? '—'} />
      <FieldRow label="疼痛评分" local={yours.painScore} remote={serverLatest.pain_score ?? '—'} />
      <FieldRow label="备注" local={yours.note || '（空）'} remote={serverLatest.note || '—'} />

      <Typography.Text strong style={{ display: 'block', marginTop: 16, marginBottom: 8 }}>
        服务端本周已有的打卡（{conflict.serverWeekCompleted} 次，最新 5 条）
      </Typography.Text>
      <Table
        size="small"
        rowKey="id"
        pagination={false}
        scroll={{ y: 180 }}
        dataSource={(conflict.serverWeekCheckins || []).slice(0, 5)}
        columns={[
          { title: '日期', dataIndex: 'checkin_date', width: 110 },
          { title: '动作', dataIndex: 'exercise' },
          { title: '组×次', width: 90, render: (_, r) => `${r.sets}×${r.reps}` },
          { title: '疼痛', dataIndex: 'pain_score', width: 70, render: (v) => <Tag color={v > 6 ? 'red' : v > 3 ? 'orange' : 'green'}>{v}</Tag> },
        ]}
      />
      {mode === 'draft' && onDiscard && (
        <a style={{ color: '#ff4d4f', float: 'right', marginTop: 12 }} onClick={onDiscard}>
          丢弃这条草稿
        </a>
      )}
    </Modal>
  );
}
