import React, { useEffect, useState } from 'react';
import { Grid, Spin, Empty, List, Tag } from 'antd';
import { api } from '../api';
import SchematicMap from '../components/SchematicMap';

const { useBreakpoint } = Grid;

function Bars({ title, data }) {
  const entries = Object.entries(data || {});
  const max = Math.max(1, ...entries.map(([, v]) => v));
  return (
    <div className="panel">
      <div className="panel-head">{title}</div>
      <div className="panel-body">
        {entries.map(([k, v]) => (
          <div className="bar-row" key={k}>
            <span className="bar-label">{k}</span>
            <span className="bar-track"><span className="bar-fill" style={{ width: `${(v / max) * 100}%`, display: 'block' }} /></span>
            <span className="bar-num">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Overview() {
  const bp = useBreakpoint();
  const [data, setData] = useState(null);
  const [points, setPoints] = useState([]);
  const [mapOpen, setMapOpen] = useState(true);

  useEffect(() => {
    api.overview().then(setData).catch(() => {});
    api.points().then(setPoints).catch(() => {});
  }, []);

  if (!data) return <Spin style={{ display: 'block', margin: '80px auto' }} />;

  const stats = [
    { label: '隐患记录', num: data.totals.hazards },
    { label: '巡护点位', num: data.totals.points },
    { label: '累计打卡', num: data.totals.checkins },
    { label: '在岗巡护员', num: data.totals.rangers },
  ];

  const mapPanel = (
    <div className="panel map-card">
      <div className="panel-head">
        巡护点位地图
        {/* 平板:地图收起成卡片,可展开/收起 */}
        {bp.md && !bp.xl && (
          <a onClick={() => setMapOpen((v) => !v)}>{mapOpen ? '收起' : '展开'}</a>
        )}
      </div>
      {(!bp.md || bp.xl || mapOpen) && (
        <div className="panel-body"><SchematicMap points={points} /></div>
      )}
    </div>
  );

  const rightCol = (
    <>
      <div className="stat-row">
        {stats.map((s) => (
          <div className="stat-card" key={s.label}>
            <div className="num">{s.num}</div>
            <div className="label">{s.label}</div>
          </div>
        ))}
      </div>
      <Bars title="隐患状态分布" data={data.byStatus} />
      <Bars title="隐患等级分布" data={data.byLevel} />
      <div className="panel">
        <div className="panel-head">最新打卡</div>
        <div className="panel-body" style={{ paddingTop: 8 }}>
          {data.recentCheckins.length === 0
            ? <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无打卡记录" />
            : (
              <List
                size="small"
                dataSource={data.recentCheckins}
                renderItem={(c) => (
                  <List.Item style={{ paddingInline: 0 }}>
                    <span>{c.ranger} · {c.pointName}</span>
                    <Tag>{new Date(c.time).toLocaleString('zh-CN')}</Tag>
                  </List.Item>
                )}
              />
            )}
        </div>
      </div>
    </>
  );

  // 桌面(≥1200px):左右分栏;平板/手机:上下堆叠单列(平板地图为可收起卡片)
  return (
    <div className="overview-grid">
      <div className="col-left">{mapPanel}</div>
      <div className="col-right" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>{rightCol}</div>
    </div>
  );
}
