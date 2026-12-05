// 生成地面静态涂装画布：沥青底 + 停车位划线 + 篮球场划线 + 文字标识
import { makeGroundMapper, SITE, COURT, PARKING, DECK } from '../lib/geometry';

function seededRandom(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export const GROUND_TEX_W = 2048;
export const GROUND_TEX_H = 1366;

export function buildGroundCanvas(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = GROUND_TEX_W;
  canvas.height = GROUND_TEX_H;
  const ctx = canvas.getContext('2d')!;
  const m = makeGroundMapper(GROUND_TEX_W, GROUND_TEX_H);
  const rnd = seededRandom(20261206);

  // ---- 沥青基底 ----
  const bg = ctx.createLinearGradient(0, 0, 0, GROUND_TEX_H);
  bg.addColorStop(0, '#23272f');
  bg.addColorStop(0.5, '#1e2229');
  bg.addColorStop(1, '#22262e');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, GROUND_TEX_W, GROUND_TEX_H);

  // 沥青颗粒噪点
  for (let i = 0; i < 26000; i++) {
    const x = rnd() * GROUND_TEX_W;
    const y = rnd() * GROUND_TEX_H;
    const v = 30 + Math.floor(rnd() * 40);
    ctx.fillStyle = `rgba(${v},${v + 3},${v + 8},${0.05 + rnd() * 0.08})`;
    const s = 1 + rnd() * 2.2;
    ctx.fillRect(x, y, s, s);
  }

  // 场地外缘一圈路缘/深色边界
  ctx.strokeStyle = 'rgba(10,12,16,0.9)';
  ctx.lineWidth = m.m(0.5);
  ctx.strokeRect(m.px(SITE.xMin + 0.25), m.pz(SITE.zMin + 0.25), m.m(SITE.xMax - SITE.xMin - 0.5), m.m(SITE.zMax - SITE.zMin - 0.5));

  // ---- 篮球场涂装底色 ----
  ctx.fillStyle = 'rgba(43,58,78,0.55)';
  ctx.fillRect(m.px(COURT.xMin), m.pz(COURT.zMin), m.m(COURT.xMax - COURT.xMin), m.m(COURT.zMax - COURT.zMin));
  // 中圈稍深
  ctx.fillStyle = 'rgba(30,42,60,0.5)';
  ctx.beginPath();
  ctx.arc(m.px(0), m.pz(0), m.m(1.8), 0, Math.PI * 2);
  ctx.fill();

  // ---- 停车位区域底色 ----
  for (const row of PARKING.rows) {
    ctx.fillStyle = 'rgba(34,40,50,0.6)';
    ctx.fillRect(m.px(PARKING.xMin), m.pz(row.zMin), m.m(PARKING.xMax - PARKING.xMin), m.m(row.zMax - row.zMin));
  }

  // ---- 划线工具 ----
  const line = (x1: number, z1: number, x2: number, z2: number, color: string, widthM: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = m.m(widthM);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(m.px(x1), m.pz(z1));
    ctx.lineTo(m.px(x2), m.pz(z2));
    ctx.stroke();
  };

  const white = 'rgba(238,236,226,0.92)';
  const courtWhite = 'rgba(248,244,232,0.96)';

  // ---- 停车位划线：每排 24 个车位，2.5m 宽 × 5m 深 ----
  for (const row of PARKING.rows) {
    for (let k = 0; k <= PARKING.countPerRow; k++) {
      const x = PARKING.xMin + k * PARKING.stallWidth;
      line(x, row.zMin, x, row.zMax, white, 0.11);
    }
    line(PARKING.xMin, row.zMin, PARKING.xMax, row.zMin, white, 0.11);
    line(PARKING.xMin, row.zMax, PARKING.xMax, row.zMax, white, 0.11);
    // 车位挡车器（每车位靠内端）
    for (let k = 0; k < PARKING.countPerRow; k++) {
      const cx = PARKING.xMin + (k + 0.5) * PARKING.stallWidth;
      const stopZ = row.zMin + 0.55;
      ctx.fillStyle = 'rgba(120,126,138,0.85)';
      ctx.fillRect(m.px(cx - 0.55), m.pz(stopZ - 0.09), m.m(1.1), m.m(0.18));
    }
  }

  // ---- 篮球场划线 ----
  const lw = 0.09;
  // 边界
  line(COURT.xMin, COURT.zMin, COURT.xMax, COURT.zMin, courtWhite, lw);
  line(COURT.xMin, COURT.zMax, COURT.xMax, COURT.zMax, courtWhite, lw);
  line(COURT.xMin, COURT.zMin, COURT.xMin, COURT.zMax, courtWhite, lw);
  line(COURT.xMax, COURT.zMin, COURT.xMax, COURT.zMax, courtWhite, lw);
  // 中线
  line(0, COURT.zMin, 0, COURT.zMax, courtWhite, lw);
  // 中圈
  ctx.strokeStyle = courtWhite;
  ctx.lineWidth = m.m(lw);
  ctx.beginPath();
  ctx.arc(m.px(0), m.pz(0), m.m(1.8), 0, Math.PI * 2);
  ctx.stroke();

  // 两端禁区 + 罚球圈 + 篮架投影 + 三分线
  for (const sign of [-1, 1] as const) {
    const baselineX = sign * COURT.xMax; // ±14
    const keyInnerX = sign * (COURT.xMax - 5.8); // ±8.2
    const basketX = sign * (COURT.xMax - 1.575); // ±12.425
    const boardX = sign * (COURT.xMax - 1.2); // ±12.8
    // 禁区矩形
    line(baselineX, -2.45, keyInnerX, -2.45, courtWhite, lw);
    line(baselineX, 2.45, keyInnerX, 2.45, courtWhite, lw);
    line(keyInnerX, -2.45, keyInnerX, 2.45, courtWhite, lw);
    // 罚球圈
    ctx.beginPath();
    ctx.arc(m.px(keyInnerX), m.pz(0), m.m(1.8), 0, Math.PI * 2);
    ctx.stroke();
    // 篮板
    line(boardX, -0.9, boardX, 0.9, courtWhite, 0.12);
    // 篮筐点
    ctx.fillStyle = '#ff7a45';
    ctx.beginPath();
    ctx.arc(m.px(basketX), m.pz(0), m.m(0.16), 0, Math.PI * 2);
    ctx.fill();
    // 三分线：底角直线 + 圆弧
    const arcR = 6.75;
    const cornerZ = 6.6;
    const joinX = basketX - sign * Math.sqrt(arcR * arcR - cornerZ * cornerZ);
    line(baselineX, -cornerZ, joinX, -cornerZ, courtWhite, lw);
    line(baselineX, cornerZ, joinX, cornerZ, courtWhite, lw);
    // 圆弧（朝向场地内侧）
    const cx = m.px(basketX);
    const cy = m.pz(0);
    const rpx = m.m(arcR);
    // 世界点 (joinX, ±cornerZ) 的画布角度
    const aPos = Math.atan2(m.pz(cornerZ) - cy, m.px(joinX) - cx);
    const aNeg = Math.atan2(m.pz(-cornerZ) - cy, m.px(joinX) - cx);
    ctx.beginPath();
    // 选择经过场地内侧（远离 baselineX）的弧
    if (sign === 1) {
      // 右篮：内侧为 -x，弧从 +z 接点(aPos≈+1.78) 经 π 到 -z 接点(aNeg≈-1.78)
      ctx.arc(cx, cy, rpx, aPos, aNeg + Math.PI * 2, false);
    } else {
      ctx.arc(cx, cy, rpx, aNeg, aPos, false);
    }
    ctx.stroke();
  }

  // ---- 文字标识 ----
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(240,238,228,0.85)';
  ctx.font = `700 ${Math.round(m.m(1.1))}px "Microsoft YaHei", "PingFang SC", sans-serif`;
  ctx.fillText('篮 球 场', m.px(0), m.pz(-7.9));
  ctx.font = `600 ${Math.round(m.m(0.7))}px "Segoe UI", sans-serif`;
  ctx.fillStyle = 'rgba(200,205,215,0.7)';
  ctx.fillText('28m × 14m', m.px(0), m.pz(-8.7));

  // 车位 P 标识（两侧余量区）
  for (const row of PARKING.rows) {
    const cz = (row.zMin + row.zMax) / 2;
    for (const sx of [-36.2, 36.2]) {
      ctx.strokeStyle = 'rgba(238,236,226,0.8)';
      ctx.lineWidth = m.m(0.14);
      ctx.beginPath();
      ctx.arc(m.px(sx), m.pz(cz), m.m(1.15), 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(238,236,226,0.9)';
      ctx.font = `700 ${Math.round(m.m(1.5))}px "Segoe UI", sans-serif`;
      ctx.fillText('P', m.px(sx), m.pz(cz) + m.m(0.05));
    }
    ctx.fillStyle = 'rgba(210,215,225,0.75)';
    ctx.font = `600 ${Math.round(m.m(0.8))}px "Microsoft YaHei", sans-serif`;
    ctx.fillText(`${row.side}停车位 · 24 位`, m.px(0), m.pz(row.zMin - 0.9));
  }

  // 桥体投影提示线（桥底范围在地面的投影边界，淡色）
  ctx.strokeStyle = 'rgba(140,160,200,0.18)';
  ctx.lineWidth = m.m(0.12);
  ctx.setLineDash([m.m(0.8), m.m(0.6)]);
  ctx.strokeRect(m.px(DECK.xMin), m.pz(DECK.zMin), m.m(DECK.xMax - DECK.xMin), m.m(DECK.zMax - DECK.zMin));
  ctx.setLineDash([]);

  return canvas;
}
