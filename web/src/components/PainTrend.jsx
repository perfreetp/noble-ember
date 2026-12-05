/**
 * 疼痛趋势迷你折线图（0-10 分，纯 SVG）。
 * 数据为空显示占位；附带首尾对比的下降/上升标记。
 */
import { Tooltip } from 'antd';

export default function PainTrend({ data = [], width = 150, height = 40 }) {
  if (!data || data.length === 0) {
    return <span style={{ color: '#bbb', fontSize: 12 }}>暂无打卡数据</span>;
  }

  const pad = 4;
  const stepX = data.length > 1 ? (width - pad * 2) / (data.length - 1) : 0;
  const points = data.map((v, i) => {
    const x = pad + i * stepX;
    const y = pad + (1 - v / 10) * (height - pad * 2);
    return [x, y];
  });
  const path = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const first = data[0];
  const last = data[data.length - 1];
  const delta = last - first;
  const good = delta <= 0;

  const color = good ? '#52c41a' : '#fa541c';
  return (
    <Tooltip title={`最近 ${data.length} 次疼痛评分：${data.join(' → ')}（${delta === 0 ? '持平' : `${good ? '下降' : '上升'} ${Math.abs(delta)} 分`}）`}>
      <svg width={width} height={height} style={{ display: 'block' }}>
        <path d={path} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {points.map(([x, y], i) => (
          <circle
            key={i}
            cx={x}
            cy={y}
            r={i === points.length - 1 ? 3.2 : 2}
            fill={i === points.length - 1 ? color : '#ffffff'}
            stroke={color}
            strokeWidth={1.5}
          />
        ))}
      </svg>
    </Tooltip>
  );
}
