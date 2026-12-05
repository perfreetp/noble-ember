/**
 * 营区周界巡更 —— 共享营区模型（服务端种子 / 客户端地图与打卡坐标共用）
 *
 * 坐标约定：
 *  - 营区采用本地平面坐标系：x = 东向米，y = 北向米，原点 CAMP_ORIGIN；
 *  - 经纬度由本地坐标等距近似换算（1° 纬度 ≈ 111320m），保证种子坐标与
 *    手机 GPS 坐标可在同一张 SVG 平面图上叠加绘制。
 *  - seq     ：巡更路线打卡顺序（按班次生成点位计划时使用）
 *  - wallSeq ：周界围墙环线顺序（仅围墙上的点位有值，要害部位为 null）
 */

export const CAMP_ORIGIN = { lat: 39.92, lng: 116.46 };
const METERS_PER_DEG_LAT = 111320;
const METERS_PER_DEG_LNG = METERS_PER_DEG_LAT * Math.cos((CAMP_ORIGIN.lat * Math.PI) / 180);

export function xyToLatLng(x, y) {
  return {
    lat: Number((CAMP_ORIGIN.lat + y / METERS_PER_DEG_LAT).toFixed(7)),
    lng: Number((CAMP_ORIGIN.lng + x / METERS_PER_DEG_LNG).toFixed(7)),
  };
}

export function latLngToXY(lat, lng) {
  return {
    x: (lng - CAMP_ORIGIN.lng) * METERS_PER_DEG_LNG,
    y: (lat - CAMP_ORIGIN.lat) * METERS_PER_DEG_LAT,
  };
}

/** 12 个巡更点位：10 个周界围墙点 + 2 个要害部位（弹药库、变电所） */
const RAW_POINTS = [
  { id: 'P01', code: 'DM-01', name: '东门哨位', category: '要害部位', x: 300, y: 0, wallSeq: 3, desc: '营区主东门，人车出入口哨亭' },
  { id: 'P02', code: 'WALL-E2', name: '东围墙段', category: '周界围墙', x: 300, y: 120, wallSeq: 2, desc: '东侧围墙中段，红外对射覆盖' },
  { id: 'P03', code: 'COR-NE', name: '东北角楼', category: '周界围墙', x: 300, y: 200, wallSeq: 1, desc: '东北墙角岗楼，视野覆盖东北外延' },
  { id: 'P04', code: 'WALL-N1', name: '北围墙中段', category: '周界围墙', x: 0, y: 200, wallSeq: 10, desc: '北侧围墙中段，紧邻防护林' },
  { id: 'P05', code: 'COR-NW', name: '西北角楼', category: '周界围墙', x: -300, y: 200, wallSeq: 9, desc: '西北墙角岗楼，外设巡逻道' },
  { id: 'P06', code: 'WALL-W2', name: '西围墙段', category: '周界围墙', x: -300, y: 60, wallSeq: 8, desc: '西侧围墙中段，靠近后勤通道' },
  { id: 'P07', code: 'KEY-AMMO', name: '弹药库哨位', category: '要害部位', x: -150, y: 70, wallSeq: null, desc: '弹药存放库，双人双锁，重点巡查' },
  { id: 'P08', code: 'KEY-PWR', name: '变电所', category: '要害部位', x: -150, y: -110, wallSeq: null, desc: '营区 10kV 变电所，周界报警主机房' },
  { id: 'P09', code: 'COR-SW', name: '西南角楼', category: '周界围墙', x: -300, y: -200, wallSeq: 7, desc: '西南墙角岗楼' },
  { id: 'P10', code: 'WALL-S1', name: '南围墙中段', category: '周界围墙', x: 0, y: -200, wallSeq: 6, desc: '南侧围墙中段，正对训练场' },
  { id: 'P11', code: 'DM-02', name: '南门哨位', category: '要害部位', x: 60, y: -200, wallSeq: 5, desc: '营区南门，后勤车辆通道' },
  { id: 'P12', code: 'COR-SE', name: '东南角楼', category: '周界围墙', x: 300, y: -200, wallSeq: 4, desc: '东南墙角岗楼，靠近值班室' },
];

/** 带经纬度与路线顺序的完整点位表（seq 即数组顺序） */
export const CAMP_POINTS = RAW_POINTS.map((p, i) => ({
  ...p,
  seq: i + 1,
  ...xyToLatLng(p.x, p.y),
}));

export const POINT_BY_ID = Object.fromEntries(CAMP_POINTS.map((p) => [p.id, p]));

/** 围墙环线（按 wallSeq 排序的点 id 序列，用于绘制围墙多边形） */
export const WALL_RING = CAMP_POINTS.filter((p) => p.wallSeq != null)
  .sort((a, b) => a.wallSeq - b.wallSeq)
  .map((p) => p.id);

export const CAMP_USERS = [
  { id: 'S001', name: '王强', role: 'sentinel', team: '白班巡更一组', shiftType: 'day', code: '1234', title: '上等兵 · 哨兵' },
  { id: 'S002', name: '李军', role: 'sentinel', team: '白班巡更二组', shiftType: 'day', code: '1234', title: '下士 · 哨兵' },
  { id: 'S003', name: '陈晨', role: 'sentinel', team: '夜班巡更组', shiftType: 'night', code: '1234', title: '列兵 · 哨兵' },
  { id: 'D001', name: '赵磊', role: 'duty', team: '值班室', shiftType: 'all', code: '1234', title: '值班员 ·  Sergeant' },
];

export function userPublic(u) {
  if (!u) return null;
  const { code, ...pub } = u;
  return pub;
}

/** 按当前时间判定班次窗口（本地时区） */
export function resolveShiftWindow(now = new Date()) {
  const hour = now.getHours();
  const type = hour >= 8 && hour < 20 ? 'day' : 'night';
  const start = new Date(now);
  start.setMinutes(0, 0, 0);
  if (type === 'day') {
    start.setHours(8, 0, 0, 0);
  } else {
    if (hour < 8) start.setDate(start.getDate() - 1);
    start.setHours(20, 0, 0, 0);
  }
  const end = new Date(start.getTime() + 12 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const dateKey = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  return {
    type,
    id: `${dateKey}-${type}`,
    dateKey,
    startIso: start.toISOString(),
    endIso: end.toISOString(),
    title: type === 'day' ? '白班（08:00–20:00）' : '夜班（20:00–次日08:00）',
  };
}

/**
 * 生成班次点位计划（每个点位的计划打卡时间）。
 * demoAnchor=true 时把路线计划锚定在“当前时刻之前 75 分钟”，
 * 使系统在任意真实时间启动都能呈现 已到期/即将到期/未到 的混合状态，
 * 漏打（超过计划时间 15 分钟）可直接演示。
 */
export function buildShiftSchedule(shiftStartIso, now = new Date(), { demoAnchor = false, intervalMin = 15, firstOffsetMin = 6 } = {}) {
  const shiftStart = new Date(shiftStartIso).getTime();
  const nowMs = now.getTime();
  const anchor = demoAnchor ? Math.max(shiftStart, nowMs - 75 * 60000) : shiftStart;
  return CAMP_POINTS.map((p) => ({
    pointId: p.id,
    seq: p.seq,
    scheduledAt: new Date(anchor + (firstOffsetMin + (p.seq - 1) * intervalMin) * 60000).toISOString(),
  }));
}

export const MISSED_GRACE_MS = 15 * 60 * 1000;
