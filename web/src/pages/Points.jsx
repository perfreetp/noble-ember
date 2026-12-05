import React, { useEffect, useMemo, useState } from 'react';
import { Table, Tag, Select, Grid, List, Empty, Spin, message } from 'antd';
import { api } from '../api';

const { useBreakpoint } = Grid;

export default function Points() {
  const bp = useBreakpoint();
  const isNarrow = !bp.md;
  const [points, setPoints] = useState(null);
  const [region, setRegion] = useState();

  useEffect(() => {
    api.points().then(setPoints).catch((e) => message.error(e.message));
  }, []);

  const list = useMemo(
    () => (points || []).filter((p) => !region || p.region === region),
    [points, region]
  );

  if (!points) return <Spin style={{ display: 'block', margin: '80px auto' }} />;

  const columns = [
    { title: '编号', dataIndex: 'code', width: 100 },
    { title: '名称', dataIndex: 'name', ellipsis: true },
    { title: '片区', dataIndex: 'region', width: 110 },
    { title: '类型', dataIndex: 'type', width: 110, render: (v) => <Tag>{v}</Tag> },
    { title: '经度', dataIndex: 'lng', width: 100 },
    { title: '纬度', dataIndex: 'lat', width: 100 },
    { title: '海拔(m)', dataIndex: 'altitude', width: 90 },
    { title: '责任巡护员', dataIndex: 'ranger', width: 110 },
  ];

  return (
    <div>
      <div className="toolbar">
        <Select
          allowClear placeholder="按片区筛选" style={{ width: 160 }}
          value={region} onChange={setRegion}
          options={['东山片区', '河谷片区', '北岭片区', '湿地片区', '边界巡护区'].map((r) => ({ value: r, label: r }))}
        />
        <span className="muted" style={{ marginLeft: 'auto', fontSize: 12 }}>共 {list.length} 个点位</span>
      </div>

      {isNarrow ? (
        <List
          dataSource={list}
          pagination={{ pageSize: 30, size: 'small', showTotal: (t) => `共 ${t} 个` }}
          renderItem={(p) => (
            <div className="hazard-card">
              <div className="hc-head">
                <span className="hc-title">{p.code} {p.name}</span>
                <Tag>{p.type}</Tag>
              </div>
              <div className="hc-meta">
                {p.region} · 海拔 {p.altitude}m<br />
                ({p.lng}, {p.lat}) · 责任人:{p.ranger}
              </div>
            </div>
          )}
        />
      ) : (
        <div className="panel">
          <Table
            size="small"
            rowKey="id"
            columns={columns}
            dataSource={list}
            virtual
            pagination={false}
            scroll={{ x: 900, y: 560 }}
          />
        </div>
      )}
    </div>
  );
}
