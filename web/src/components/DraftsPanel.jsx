/**
 * 离线草稿面板：展示所有未同步的打卡草稿及状态，
 * 支持手动重试、冲突合并、丢弃；网络恢复后队列会自动重试。
 */
import { Alert, Badge, Button, Empty, List, Space, Tag, Typography } from 'antd';
import { CloudSyncOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { discardDraft, rebaseAndRetry, retryDraft } from '../lib/offlineQueue';
import { useDrafts, useOnline } from './hooks';
import ConflictModal from './ConflictModal';
import { useState } from 'react';

const STATUS_META = {
  pending: { color: 'default', text: '待同步' },
  syncing: { color: 'processing', text: '同步中' },
  conflict: { color: 'error', text: '版本冲突' },
  error: { color: 'warning', text: '同步失败' },
};

export default function DraftsPanel() {
  const drafts = useDrafts();
  const online = useOnline();
  const [conflictDraft, setConflictDraft] = useState(null);

  if (drafts.length === 0) return null;

  return (
    <>
      <Alert
      style={{ marginBottom: 16 }}
      type={online ? 'info' : 'warning'}
      showIcon
      icon={online ? <CloudSyncOutlined /> : <ExclamationCircleOutlined />}
      message={
        <Space wrap>
          <Typography.Text strong>
            {online ? `有 ${drafts.length} 条打卡等待/正在同步` : `当前离线，${drafts.length} 条打卡已存为本地草稿（未同步）`}
          </Typography.Text>
          {!online && <Tag color="default">网络恢复后自动重试</Tag>}
        </Space>
      }
      description={(
        <List
          size="small"
          dataSource={drafts}
          renderItem={(d) => {
            const meta = STATUS_META[d.status] || STATUS_META.pending;
            return (
              <List.Item
                actions={[
                  d.status === 'conflict' && (
                    <Button size="small" danger key="diff" onClick={() => setConflictDraft(d)}>查看差异并处理</Button>
                  ),
                  (d.status === 'error' || d.status === 'conflict') && (
                    <Button size="small" key="retry" onClick={() => retryDraft(d.id)}>重试</Button>
                  ),
                  <Button size="small" type="text" danger key="discard" onClick={() => discardDraft(d.id)}>丢弃</Button>,
                ].filter(Boolean)}
              >
                <List.Item.Meta
                  avatar={<Badge status={d.status === 'syncing' ? 'processing' : d.status === 'conflict' ? 'error' : 'default'} />}
                  title={(
                    <Space size={8} wrap>
                      <Typography.Text strong>{d.patientName}</Typography.Text>
                      <Typography.Text>{d.payload.exercise}</Typography.Text>
                      <Tag>{d.payload.sets} 组 × {d.payload.reps} 次</Tag>
                      <Tag color={d.payload.painScore > 6 ? 'red' : d.payload.painScore > 3 ? 'orange' : 'green'}>
                        疼痛 {d.payload.painScore}
                      </Tag>
                      <Tag color={meta.color}>{meta.text}</Tag>
                    </Space>
                  )}
                  description={(
                    <Space size={12} wrap>
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        草稿创建于 {dayjs(d.createdAt).format('MM-DD HH:mm:ss')} · 已尝试 {d.attempts} 次
                      </Typography.Text>
                      {d.lastError && (
                        <Typography.Text type="warning" style={{ fontSize: 12 }}>{d.lastError}</Typography.Text>
                      )}
                    </Space>
                  )}
                />
              </List.Item>
            );
          }}
        />
      )}
      />
      {conflictDraft && (
        <ConflictModal
          open
          mode="draft"
          conflict={conflictDraft.conflict}
          onCancel={() => setConflictDraft(null)}
          onRebase={() => {
            rebaseAndRetry(conflictDraft.id);
            setConflictDraft(null);
          }}
          onDiscard={() => {
            discardDraft(conflictDraft.id);
            setConflictDraft(null);
          }}
        />
      )}
    </>
  );
}
