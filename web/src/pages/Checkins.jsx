import React, { useEffect, useMemo, useState } from 'react';
import {
  Form, Select, Input, Button, DatePicker, List, Tag, Empty, message, Grid, Alert,
} from 'antd';
import {
  ClockCircleOutlined, LoadingOutlined, CheckCircleOutlined, SyncOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, isOnline } from '../api';
import { enqueueCheckin, loadQueue, syncQueue } from '../offlineQueue';

const { useBreakpoint } = Grid;

const STATUS_META = {
  queued: { label: '排队', color: 'warning', icon: <ClockCircleOutlined /> },
  uploading: { label: '上传中', color: 'processing', icon: <LoadingOutlined /> },
  synced: { label: '已同步', color: 'success', icon: <CheckCircleOutlined /> },
};

export default function Checkins() {
  const bp = useBreakpoint();
  const [points, setPoints] = useState([]);
  const [queue, setQueue] = useState(loadQueue());
  const [serverList, setServerList] = useState([]);
  const [online, setOnline] = useState(isOnline());
  const [form] = Form.useForm();
  const [messageApi, ctxHolder] = message.useMessage();

  const refreshServer = () => api.checkins().then((d) => setServerList(d.list)).catch(() => {});

  useEffect(() => {
    api.points().then(setPoints).catch(() => {});
    refreshServer();
    const onQueue = () => { setQueue(loadQueue()); refreshServer(); };
    const onNet = () => { setOnline(isOnline()); if (isOnline()) syncQueue(); };
    window.addEventListener('patrol:queuechange', onQueue);
    window.addEventListener('patrol:netchange', onNet);
    window.addEventListener('online', onNet);
    window.addEventListener('offline', onNet);
    if (isOnline()) syncQueue();
    return () => {
      window.removeEventListener('patrol:queuechange', onQueue);
      window.removeEventListener('patrol:netchange', onNet);
      window.removeEventListener('online', onNet);
      window.removeEventListener('offline', onNet);
    };
  }, []);

  const submit = (values) => {
    // 每次打卡生成客户端唯一编号;离线也先入本地队列
    enqueueCheckin({
      pointId: values.pointId,
      pointName: points.find((p) => p.id === values.pointId)?.name || '',
      ranger: values.ranger,
      time: values.time.toISOString(),
      note: values.note || '',
    });
    form.resetFields(['note']);
    messageApi.success(online ? '已提交,正在同步' : '已离线保存,恢复网络后按打卡时间顺序补传');
    syncQueue();
  };

  const sortedQueue = useMemo(
    () => [...queue].sort((a, b) => new Date(b.time) - new Date(a.time)),
    [queue]
  );
  const pendingCount = queue.filter((q) => q.status !== 'synced').length;

  return (
    <div className="overview-grid">
      {ctxHolder}
      <div className="col-left">
        <div className="panel">
          <div className="panel-head">巡护打卡</div>
          <div className="panel-body">
            {!online && (
              <Alert
                type="warning" showIcon style={{ marginBottom: 12 }}
                message="当前离线:打卡将进入本地队列,恢复网络后按打卡时间顺序自动补传,重复提交按唯一编号去重。"
              />
            )}
            <Form
              form={form}
              layout="vertical"
              onFinish={submit}
              initialValues={{ time: dayjs(), ranger: '李卫东' }}
            >
              <Form.Item name="pointId" label="巡护点位" rules={[{ required: true, message: '请选择点位' }]}>
                <Select
                  showSearch optionFilterProp="label" placeholder="搜索并选择点位"
                  options={points.map((p) => ({ value: p.id, label: `${p.code} ${p.name}` }))}
                />
              </Form.Item>
              <Form.Item name="ranger" label="巡护员" rules={[{ required: true }]}>
                <Input placeholder="姓名" />
              </Form.Item>
              <Form.Item name="time" label="打卡时间" rules={[{ required: true }]}>
                <DatePicker showTime style={{ width: '100%' }} />
              </Form.Item>
              <Form.Item name="note" label="备注">
                <Input.TextArea rows={2} placeholder="现场情况(选填)" />
              </Form.Item>
              <Button type="primary" htmlType="submit" block={!bp.md}>
                {online ? '打卡并同步' : '离线打卡(进入本地队列)'}
              </Button>
            </Form>
          </div>
        </div>
      </div>

      <div className="col-right" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div className="panel">
          <div className="panel-head">
            本地打卡队列
            <span>
              {pendingCount > 0 && (
                <Button size="small" icon={<SyncOutlined />} onClick={syncQueue} disabled={!online}>
                  立即补传({pendingCount})
                </Button>
              )}
            </span>
          </div>
          <div className="panel-body" style={{ paddingTop: 8 }}>
            {sortedQueue.length === 0
              ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无本地打卡" />
              : (
                <List
                  size="small"
                  dataSource={sortedQueue}
                  renderItem={(it) => {
                    const meta = STATUS_META[it.status];
                    return (
                      <List.Item style={{ paddingInline: 0 }}>
                        <div style={{ minWidth: 0 }}>
                          <div>{it.ranger} · {it.pointName}</div>
                          <div className="muted" style={{ fontSize: 12 }}>
                            {dayjs(it.time).format('YYYY-MM-DD HH:mm')}
                            {it.duplicate && ' · 服务端已存在(去重)'}
                          </div>
                        </div>
                        <Tag className="ck-status" color={meta.color} icon={meta.icon}>{meta.label}</Tag>
                      </List.Item>
                    );
                  }}
                />
              )}
          </div>
        </div>

        <div className="panel">
          <div className="panel-head">服务器已接收</div>
          <div className="panel-body" style={{ paddingTop: 8 }}>
            {serverList.length === 0
              ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无记录" />
              : (
                <List
                  size="small"
                  dataSource={serverList.slice(0, 20)}
                  renderItem={(c) => (
                    <List.Item style={{ paddingInline: 0 }}>
                      <span>#{c.id} {c.ranger} · {c.pointName}</span>
                      <Tag>{dayjs(c.time).format('MM-DD HH:mm')}</Tag>
                    </List.Item>
                  )}
                />
              )}
          </div>
        </div>
      </div>
    </div>
  );
}
