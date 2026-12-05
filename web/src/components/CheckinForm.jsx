/**
 * 打卡表单：动作 / 组数 / 次数 / 疼痛评分(0-10) / 备注。
 *
 * 提交流程：
 * - 带疗程 baseVersion 提交；成功后父组件刷新查询，界面回显最新进度；
 * - 409 VERSION_CONFLICT：弹出差异对比弹窗，可合并重提或放弃；
 * - 断网/NETWORK_ERROR：自动写入离线草稿队列并提示“未同步”，不打断训练师操作。
 */
import { Button, Card, Form, Input, InputNumber, Rate, Space, Typography, App as AntApp } from 'antd';
import { SendOutlined } from '@ant-design/icons';
import { useState } from 'react';
import { patientsApi } from '../lib/api';
import { ApiError } from '../lib/httpClient';
import { enqueueDraft } from '../lib/offlineQueue';
import { queryClient } from '../lib/queryClient';
import ConflictModal from './ConflictModal';

const PAIN_LABELS = ['0 无痛', '1', '2', '3 轻度', '4', '5 中度', '6', '7 明显', '8', '9', '10 剧烈'];

export default function CheckinForm({ patientId, patientName, baseVersion, onSubmitted }) {
  const [form] = Form.useForm();
  const { message, notification } = AntApp.useApp();
  const [submitting, setSubmitting] = useState(false);
  const [conflict, setConflict] = useState(null);
  const [lastPayload, setLastPayload] = useState(null);

  const buildPayload = (values, version) => ({
    exercise: values.exercise.trim(),
    sets: values.sets,
    reps: values.reps,
    painScore: values.painScore,
    note: values.note || '',
    baseVersion: version,
  });

  const doSubmit = async (values, version) => {
    setSubmitting(true);
    const payload = buildPayload(values, version);
    try {
      const detail = await patientsApi.submitCheckin(patientId, payload);
      message.success('打卡成功，进度已更新');
      // 服务端已回显最新疗程进度：直接写入缓存，同 key 的摘要/记录表/趋势卡立即刷新；
      // 同时失效患者列表（本周完成次数、最近打卡、疼痛趋势需要重算）
      queryClient.setQueryData(`program:${patientId}`, detail);
      queryClient.invalidate('patients');
      form.resetFields(); // 重置回 initialValues（组数 3 / 次数 12 / 疼痛 3）
      onSubmitted?.(detail);
    } catch (err) {
      if (err instanceof ApiError && err.isConflict) {
        setLastPayload(payload);
        setConflict(err.data.conflict);
        notification.warning({
          message: '记录已在别处被修改',
          description: '该疗程在其他页签/设备上有新的打卡，请对比差异后选择合并或放弃。',
          duration: 6,
        });
      } else if (err instanceof ApiError && err.isNetwork) {
        // 断网：进入本地草稿，界面显示“未同步”，网络恢复自动补传
        enqueueDraft({ patientId, patientName, payload });
        notification.info({
          message: '当前网络不可用，打卡已存为本地草稿',
          description: '草稿会在网络恢复后自动按顺序同步，可在页面上方草稿面板查看状态。',
          duration: 6,
        });
        form.resetFields();
      } else {
        message.error(err.message || '提交失败，请重试');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Card
      size="small"
      title={<Typography.Text strong>新增训练打卡</Typography.Text>}
      extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>基准版本 v{baseVersion}</Typography.Text>}
    >
      <Form
        form={form}
        layout="vertical"
        initialValues={{ sets: 3, reps: 12, painScore: 3 }}
        onFinish={(values) => doSubmit(values, baseVersion)}
        requiredMark={false}
      >
        <Form.Item
          name="exercise"
          label="训练动作"
          rules={[{ required: true, message: '请输入本次训练动作名称' }, { max: 30, message: '动作名称不超过 30 字' }]}
        >
          <Input placeholder="如：直腿抬高 / 靠墙静蹲 / 单腿平衡垫站立" allowClear />
        </Form.Item>
        <Space size="large" wrap>
          <Form.Item
            name="sets"
            label="动作组数"
            rules={[{ required: true, message: '请填写组数' }]}
          >
            <InputNumber min={1} max={20} addonAfter="组" style={{ width: 120 }} />
          </Form.Item>
          <Form.Item
            name="reps"
            label="每组次数"
            rules={[{ required: true, message: '请填写次数' }]}
          >
            <InputNumber min={1} max={200} addonAfter="次" style={{ width: 120 }} />
          </Form.Item>
        </Space>
        <Form.Item
          name="painScore"
          label="疼痛评分（0 = 无痛，10 = 最剧烈）"
          rules={[{ required: true, message: '请选择疼痛评分' }]}
        >
          <Rate
            count={11}
            tooltips={PAIN_LABELS}
            style={{ color: '#fa541c', fontSize: 18 }}
          />
        </Form.Item>
        <Form.Item name="note" label="备注">
          <Input.TextArea rows={3} maxLength={200} showCount placeholder="记录动作完成度、诱发疼痛的角度、负荷调整等（选填）" />
        </Form.Item>
        <Form.Item style={{ marginBottom: 0 }}>
          <Button type="primary" htmlType="submit" icon={<SendOutlined />} loading={submitting} block>
            提交打卡并回显最新进度
          </Button>
        </Form.Item>
      </Form>

      <ConflictModal
        open={Boolean(conflict)}
        conflict={conflict}
        onCancel={() => setConflict(null)}
        onRebase={async () => {
          const current = conflict.currentVersion;
          setConflict(null);
          // 合并重提：保留原填写内容，仅把基准版本推进到服务端最新
          await doSubmit(
            {
              exercise: lastPayload.exercise,
              sets: lastPayload.sets,
              reps: lastPayload.reps,
              painScore: lastPayload.painScore,
              note: lastPayload.note,
            },
            current
          );
        }}
      />
    </Card>
  );
}
