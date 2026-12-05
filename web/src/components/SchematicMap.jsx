import React, { useMemo } from 'react';

// 轻量示意地图:按点位经纬度归一化投影到 SVG,无需外部地图服务(离线可用)
export default function SchematicMap({ points = [], height = 420 }) {
  const { dots, viewBox } = useMemo(() => {
    if (!points.length) return { dots: [], viewBox: '0 0 100 100' };
    const lngs = points.map((p) => p.lng);
    const lats = points.map((p) => p.lat);
    const [minLng, maxLng] = [Math.min(...lngs), Math.max(...lngs)];
    const [minLat, maxLat] = [Math.min(...lats), Math.max(...lats)];
    const W = 800, H = 520, PAD = 30;
    const sx = (W - 2 * PAD) / (maxLng - minLng || 1);
    const sy = (H - 2 * PAD) / (maxLat - minLat || 1);
    const s = Math.min(sx, sy);
    const dots = points.map((p) => ({
      id: p.id,
      x: PAD + (p.lng - minLng) * s,
      y: H - PAD - (p.lat - minLat) * s,
      region: p.region,
      name: p.name,
    }));
    return { dots, viewBox: `0 0 ${W} ${H}` };
  }, [points]);

  const REGION_COLORS = ['#2f6f4f', '#b07d2b', '#3a6ea5', '#7c4dba', '#c0524f'];

  return (
    <div className="map-wrap" style={{ maxHeight: height, overflow: 'hidden' }}>
      <svg viewBox={viewBox} role="img" aria-label="巡护点位分布示意图">
        <rect x="0" y="0" width="800" height="520" fill="var(--app-surface-2)" rx="8" />
        {/* 网格 */}
        {Array.from({ length: 9 }, (_, i) => (
          <line key={`v${i}`} x1={30 + i * 92.5} y1="30" x2={30 + i * 92.5} y2="490"
            stroke="var(--app-border)" strokeWidth="1" />
        ))}
        {Array.from({ length: 6 }, (_, i) => (
          <line key={`h${i}`} x1="30" y1={30 + i * 92} x2="770" y2={30 + i * 92}
            stroke="var(--app-border)" strokeWidth="1" />
        ))}
        {dots.map((d) => {
          const idx = Math.abs(d.id) % REGION_COLORS.length;
          return (
            <circle key={d.id} cx={d.x} cy={d.y} r="4"
              fill={REGION_COLORS[idx]} fillOpacity="0.85">
              <title>{d.name}</title>
            </circle>
          );
        })}
        <text x="40" y="50" fontSize="16" fill="var(--app-text-secondary)">
          巡护点位分布(共 {dots.length} 个)
        </text>
      </svg>
    </div>
  );
}
