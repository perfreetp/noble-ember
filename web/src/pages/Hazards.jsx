import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Table, Tag, Select, Input, Button, Drawer, Form, DatePicker,
  message, Grid, Empty, Spin,
} from 'antd';
import { EditOutlined, ReloadOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { api } from '../api';
import ConflictDialog from '../components/ConflictDialog';

const { useBreakpoint } = Grid;

const LEVEL_COLOR = { 低: 'default', 中: 'blue', 高: 'orange', 重大: 'red' };
const STATUS_COLOR = { 待处理: 'red', 处理中: 'processing', 已整改: 'success', 已核销: 'default' };
const PAGE_SIZE = 100;

export default function Hazards() {
  const bp = useBreakpoint();
  const isNarrow = !bp.md; // 手机:表格折叠为卡片列表

  const [filters, setFilters] = useState({ status: undefined, level: undefined, keyword: '' });
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);

  // 编辑与冲突
  const [editing, setEditing] = useState(null); // 当前编辑的记录快照
  const [conflict, setConflict] = useState(null); // {conflicts, serverVersion, pendingChanges}
  const [form] = Form.useForm();
  const [messageApi, ctxHolder] = message.useMessage();

  const load = useCallback(async (p, append) => {
    setLoading(true);
    try {
      const data = await api.hazards({ page: p, pageSize: PAGE_SIZE, ...filters });
      setTotal(data.total);
      setItems((prev) => (append ? [...prev, ...data.list] : data.list));
      setPage(p);
    } catch (e) {
      messageApi.error(e.message);
    } finally {
      setLoading(false);
    }
  }, [filters, messageApi]);

  useEffect(() => { load(1, false); }, [load]);

  // 窄屏卡片列表:滚动到底自动加载下一页
  const sentinelRef = useRef(null);
  useEffect(() => {
    if (!isNarrow || !sentinelRef.current) return;
    const ob = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && !loading && items.length < total) load(page + 1, true);
    }, { rootMargin: '200px' });
    ob.observe(sentinelRef.current);
    return () => ob.disconnect();
  }, [isNarrow, loading, items.length, total, page, load]);

  const openEdit = (record) => {
    setEditing(record);
    form.setFieldsValue({
      title: record.title, type: record.type, level: record.level,
      status: record.status, region: record.region, description: record.description,
    });
  };

  const submit = async (values, baseVersion) => {
    try {
      const saved = await api.updateHazard(editing.id, baseVersion, values);
      setItems((prev) => prev.map((it) => (it.id === saved.id ? saved : it)));
      setEditing(null);
      setConflict(null);
      messageApi.success(`已保存(版本 v${saved.version})`);
    } catch (e) {
      if (e.status === 409) {
        // 并发冲突:展示对方改过的字段清单,由用户按字段选择后合并
        setConflict({ conflicts: e.body.conflicts, serverVersion: e.body.serverVersion, pendingChanges: values });
      } else {
        messageApi.error(e.message);
      }
    }
  };

  const onMergeResolve = async (mergedConflictFields) => {
    // 合并:非冲突字段用我提交的,冲突字段按用户选择
    const finalChanges = { ...conflict.pendingChanges, ...mergedConflictFields };
    const fresh = await api.hazard(editing.id); // 以服务端最新版本为基准再提交
    await submit(finalChanges, fresh.version);
  };

  const columns = useMemo(() => [
    { title: '编号', dataIndex: 'code', width: 100, fixed: 'left' },
    { title: '标题', dataIndex: 'title', width: 200, ellipsis: true },
    { title: '类型', dataIndex: 'type', width: 110 },
    {
      title: '等级', dataIndex: 'level', width: 80,
      render: (v) => <Tag color={LEVEL_COLOR[v]}>{v}</Tag>,
    },
    {
      title: '状态', dataIndex: 'status', width: 90,
      render: (v) => <Tag color={STATUS_COLOR[v]}>{v}</Tag>,
    },
    { title: '片区', dataIndex: 'region', width: 110 },
    { title: '点位', dataIndex: 'pointName', width: 200, ellipsis: true },
    { title: '上报人', dataIndex: 'reporter', width: 90 },
    {
      title: '发现时间', dataIndex: 'discoveredAt', width: 160,
      render: (v) => dayjs(v).format('YYYY-MM-DD HH:mm'),
    },
    { title: '版本', dataIndex: 'version', width: 70, render: (v) => `v${v}` },
    {
      title: '操作', key: 'op', width: 80, fixed: 'right',
      render: (_, r) => <Button size="small" type="link" icon={<EditOutlined />} onClick={() => openEdit(r)} />,
    },
  ], []);

  return (
    <div>
      {ctxHolder}
      <div className="toolbar">
        <Select
          allowClear placeholder="状态" style={{ width: 120 }}
          value={filters.status}
          onChange={(v) => setFilters((f) => ({ ...f, status: v }))}
          options={Object.keys(STATUS_COLOR).map((s) => ({ value: s, label: s }))}
        />
        <Select
          allowClear placeholder="等级" style={{ width: 100 }}
          value={filters.level}
          onChange={(v) => setFilters((f) => ({ ...f, level: v }))}
          options={Object.keys(LEVEL_COLOR).map((s) => ({ value: s, label: s }))}
        />
        <Input.Search
          allowClear placeholder="编号 / 标题 / 上报人" style={{ width: 220 }}
          onSearch={(v) => setFilters((f) => ({ ...f, keyword: v }))}
        />
        <Button icon={<ReloadOutlined />} onClick={() => load(1, false)}>刷新</Button>
        <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>
          共 {total} 条
        </span>
      </div>

      {isNarrow ? (
        // 窄屏:密集表格折叠为卡片列表
        <div>
          {items.map((h) => (
            <div className="hazard-card" key={h.id}>
              <div className="hc-head">
                <span className="hc-title">{h.code} {h.title}</span>
                <Button size="small" type="link" icon={<EditOutlined />} onClick={() => openEdit(h)} />
              </div>
              <div className="hc-tags">
                <Tag color={LEVEL_COLOR[h.level]}>{h.level}</Tag>
                <Tag color={STATUS_COLOR[h.status]}>{h.status}</Tag>
                <Tag>{h.type}</Tag>
              </div>
              <div className="hc-meta">
                {h.region} · {h.pointName}<br />
                {h.reporter} 上报于 {dayjs(h.discoveredAt).format('YYYY-MM-DD HH:mm')} · v{h.version}
              </div>
            </div>
          ))}
          {loading && <Spin style={{ display: 'block', margin: '16px auto' }} />}
          {!loading && items.length === 0 && <Empty description="无匹配记录" />}
          <div ref={sentinelRef} style={{ height: 1 }} />
          {!loading && items.length >= total && items.length > 0 && (
            <div className="muted" style={{ textAlign: 'center', fontSize: 12, padding: 8 }}>已加载全部 {total} 条</div>
          )}
        </div>
      ) : (
        // 宽屏:密集表格 + 虚拟滚动,1000 条流畅滚动
        <div className="panel">
          <Table
            size="small"
            rowKey="id"
            columns={columns}
            dataSource={items}
            loading={loading}
            virtual
            pagination={false}
            scroll={{ x: 1300, y: 560 }}
            onScroll={(e) => {
              const el = e.target;
              if (el.scrollTop + el.clientHeight >= el.scrollHeight - 80 && !loading && items.length < total) {
                load(page + 1, true);
              }
            }}
          />
        </div>
      )}

      <Drawer
        open={!!editing}
        title={editing ? `编辑隐患 ${editing.code}(v${editing.version})` : ''}
        width={isNarrow ? '100%' : 480}
        onClose={() => { setEditing(null); setConflict(null); }}
        destroyOnClose
      >
        <Form form={form} layout="vertical" onFinish={(values) => submit(values, editing.version)}>
          <Form.Item name="title" label="标题" rules={[{ required: true }]}><Input /></Form.Item>
          <Form.Item name="type" label="隐患类型" rules={[{ required: true }]}>
            <Select options={['盗猎线索', '非法采伐', '违规用火', '设施损坏', '病虫害', '垃圾倾倒', '越界放牧', '地质灾害隐患'].map((t) => ({ value: t, label: t }))} />
          </Form.Item>
          <Form.Item name="level" label="等级" rules={[{ required: true }]}>
            <Select options={Object.keys(LEVEL_COLOR).map((t) => ({ value: t, label: t }))} />
          </Form.Item>
          <Form.Item name="status" label="状态" rules={[{ required: true }]}>
            <Select options={Object.keys(STATUS_COLOR).map((t) => ({ value: t, label: t }))} />
          </Form.Item>
          <Form.Item name="region" label="片区" rules={[{ required: true }]}>
            <Select options={['东山片区', '河谷片区', '北岭片区', '湿地片区', '边界巡护区'].map((t) => ({ value: t, label: t }))} />
          </Form.Item>
          <Form.Item name="description" label="描述"><Input.TextArea rows={4} /></Form.Item>
          <Button type="primary" htmlType="submit" block>保存</Button>
        </Form>
      </Drawer>

      <ConflictDialog
        open={!!conflict}
        conflicts={conflict?.conflicts || []}
        onResolve={onMergeResolve}
        onCancel={() => setConflict(null)}
      />
    </div>
  );
}
