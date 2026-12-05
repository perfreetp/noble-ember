import { useMemo } from 'react';

/**
 * 营区平面示意图（纯 SVG，坐标来自共享营区模型 x/y 米）。
 * states: { [pointId]: 'done'|'missed'|'due'|'upcoming'|'conflict'|'queued' }
 * trajectory: 已同步有效打卡数组（按时间序，含 pointId）
 */
const STATE_STYLE = {
  done: { fill: '#16a34a', ring: 'rgba(34,197,94,.35)', label: '#dcfce7' },
  missed: { fill: '#dc2626', ring: 'rgba(239,68,68,.4)', label: '#fecaca' },
  due: { fill: '#d97706', ring: 'rgba(245,158,11,.35)', label: '#fde68a' },
  conflict: { fill: '#ea580c', ring: 'rgba(249,115,22,.4)', label: '#fed7aa' },
  queued: { fill: '#0284c7', ring: 'rgba(14,165,233,.35)', label: '#bae6fd' },
  upcoming: { fill: '#475569', ring: 'rgba(100,116,139,.3)', label: '#cbd5e1' },
};

const LEGEND = [
  { k: 'done', t: '已打卡' },
  { k: 'queued', t: '待同步' },
  { k: 'conflict', t: '冲突' },
  { k: 'due', t: '即将超时' },
  { k: 'missed', t: '漏打>15分' },
  { k: 'upcoming', t: '未到点' },
];

export default function CampMap({
  points = [],
  states = {},
  trajectory = [],
  selectedId = null,
  onSelect = null,
  height = 300,
  legend = true,
}) {
  const wall = useMemo(
    () => points.filter((p) => p.wallSeq != null).sort((a, b) => a.wallSeq - b.wallSeq),
    [points],
  );
  const route = useMemo(() => [...points].sort((a, b) => a.seq - b.seq), [points]);
  const byId = useMemo(() => Object.fromEntries(points.map((p) => [p.id, p])), [points]);

  const wallPath = wall.map((p) => `${p.x},${-p.y}`).join(' ');
  const routePath = route.map((p) => `${p.x},${-p.y}`).join(' ');
  const trajPath = trajectory
    .map((c) => byId[c.pointId])
    .filter(Boolean)
    .map((p) => `${p.x},${-p.y}`)
    .join(' ');

  return (
    <div className="camp-map">
      <svg viewBox="-345 -252 690 498" role="img" aria-label="营区周界巡更点位图" className="camp-map-svg">
        <defs>
          <pattern id="map-grid" width="50" height="50" patternUnits="userSpaceOnUse">
            <path d="M50 0H0V50" fill="none" stroke="rgba(148,163,184,.10)" strokeWidth="1" />
          </pattern>
          <radialGradient id="map-glow" cx="50%" cy="45%" r="70%">
            <stop offset="0%" stopColor="#12324a" />
            <stop offset="100%" stopColor="#0b1a29" />
          </radialGradient>
        </defs>

        <rect x="-345" y="-252" width="690" height="498" fill="url(#map-glow)" rx="18" />
        <rect x="-345" y="-252" width="690" height="498" fill="url(#map-grid)" rx="18" />

        {/* 营区地块 */}
        {wall.length > 2 && <polygon points={wallPath} fill="rgba(56,189,248,.07)" stroke="none" />}

        {/* 围墙（双层描边模拟墙体） */}
        {wall.length > 1 && (
          <>
            <polyline points={wallPath} fill="none" stroke="#26374a" strokeWidth="15" strokeLinejoin="round" strokeLinecap="round" />
            <polyline points={wallPath} fill="none" stroke="#8aa2b8" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
          </>
        )}

        {/* 按班次生成的巡更顺序路线 */}
        {route.length > 1 && (
          <polyline points={routePath} fill="none" stroke="rgba(125,211,252,.5)" strokeWidth="2.5" strokeDasharray="8 8" strokeLinecap="round" />
        )}

        {/* 已同步实际轨迹 */}
        {trajPath && (
          <>
            <polyline points={trajPath} fill="none" stroke="rgba(52,211,153,.28)" strokeWidth="11" strokeLinecap="round" strokeLinejoin="round" />
            <polyline points={trajPath} fill="none" stroke="#34d399" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
          </>
        )}

        {/* 北向标 */}
        <g transform="translate(318,-214)">
          <circle r="18" fill="rgba(11,26,41,.7)" stroke="rgba(148,163,184,.5)" strokeWidth="1.5" />
          <path d="M0 -11 L5.5 6 L0 3 L-5.5 6 Z" fill="#e2e8f0" />
          <text y="-24" textAnchor="middle" fontSize="17" fill="#e2e8f0" fontWeight="700">N</text>
        </g>

        {/* 点位 */}
        {points.map((p) => {
          const st = states[p.id] || 'upcoming';
          const style = STATE_STYLE[st] || STATE_STYLE.upcoming;
          const selected = p.id === selectedId;
          const sy = -p.y;
          const isKey = p.category === '要害部位';
          return (
            <g
              key={p.id}
              transform={`translate(${p.x},${sy})`}
              className="map-point"
              onClick={() => onSelect?.(p.id)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect?.(p.id); } }}
              role={onSelect ? 'button' : undefined}
              tabIndex={onSelect ? 0 : -1}
              aria-label={`${p.seq}号 ${p.name}，状态 ${st}`}
            >
              <circle className="hit-area" r="30" fill="transparent" />
              {st === 'missed' && (
                <circle r="16" fill={style.fill} opacity="0.35">
                  <animate attributeName="r" values="16;32;16" dur="1.8s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.4;0;0.4" dur="1.8s" repeatCount="indefinite" />
                </circle>
              )}
              {st === 'due' && (
                <circle r="16" fill={style.fill} opacity="0.3">
                  <animate attributeName="r" values="16;28;16" dur="2.4s" repeatCount="indefinite" />
                  <animate attributeName="opacity" values="0.35;0;0.35" dur="2.4s" repeatCount="indefinite" />
                </circle>
              )}
              {selected && <circle r="25" fill="none" stroke="#22d3ee" strokeWidth="3" />}
              {isKey && <rect x="-20" y="-20" width="40" height="40" rx="10" fill="none" stroke={style.fill} strokeWidth="1.7" opacity="0.85" transform="rotate(45)" />}
              <circle r="16" fill={style.fill} stroke="#ffffff" strokeWidth="2.5" />
              <text y="1" textAnchor="middle" dominantBaseline="central" fontSize="17" fontWeight="800" fill="#ffffff">{p.seq}</text>
              <text
                y="36"
                textAnchor="middle"
                fontSize="22"
                fontWeight={selected ? 800 : 600}
                fill={selected ? '#ffffff' : style.label}
                stroke="#0b1622"
                strokeWidth="5"
                paintOrder="stroke"
              >
                {p.name}
              </text>
            </g>
          );
        })}
      </svg>
      {legend && (
        <div className="map-legend">
          {LEGEND.map((l) => (
            <span key={l.k} className="map-legend-item">
              <i style={{ background: STATE_STYLE[l.k].fill }} />{l.t}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
