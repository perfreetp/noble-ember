/** 核心算法冒烟测试:空白分解、自动摆放、让位、引线路由、相机插值 */
import { buildOccupancy, findWhitespace } from '../src/geom/whitespace';
import { placeBlock, centerToRect } from '../src/geom/placement';
import { routeLeader } from '../src/geom/router';
import { cameraAt } from '../src/geom/camera';
import { rectsOverlap } from '../src/geom/geometry';

const frame = { x: 0, y: 0, w: 1280, h: 720 };
const partA = [ {x:180,y:420},{x:340,y:420},{x:360,y:560},{x:160,y:560} ];
const partB = [ {x:240,y:120},{x:268,y:120},{x:268,y:410},{x:240,y:410} ];

const grid = buildOccupancy([partA, partB], frame, 12);
const regions = findWhitespace(grid, 150 * 44 * 0.4);
console.log('空白区数量:', regions.length, '最大面积:', Math.round(regions[0]?.area ?? 0));
if (regions.length < 2) throw new Error('空白分解异常');

// 所有空白区不得覆盖任何占用格
for (const reg of regions) {
  const c0 = Math.floor((reg.rect.x - grid.origin.x) / grid.cell);
  const r0 = Math.floor((reg.rect.y - grid.origin.y) / grid.cell);
  const c1 = Math.floor((reg.rect.x + reg.rect.w - 1 - grid.origin.x) / grid.cell);
  const r1 = Math.floor((reg.rect.y + reg.rect.h - 1 - grid.origin.y) / grid.cell);
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++)
      if (grid.occupied[r * grid.cols + c])
        throw new Error(`空白区覆盖占用格: ${JSON.stringify(reg.rect)} 格(${c},${r})`);
}
console.log('空白区合法性: OK');

// 两个标注挤同一块空白 → 后放的应让位
const size = { w: 150, h: 44 };
const placed: ReturnType<typeof centerToRect>[] = [];
const r1 = placeBlock({ x: 260, y: 490 }, size, regions, placed, frame);
placed.push(centerToRect(r1.pos, size));
const r2 = placeBlock({ x: 262, y: 492 }, size, regions, placed, frame);
const rect2 = centerToRect(r2.pos, size);
console.log('块1:', JSON.stringify(r1.pos), '块2:', JSON.stringify(r2.pos), '让位提示:', !!r2.displacedFrom);
if (rectsOverlap(centerToRect(r1.pos, size), rect2)) throw new Error('让位失败:两块仍重叠');
if (!r2.displacedFrom) throw new Error('缺少让位方向提示');

// 文字块不得压住部件轮廓(中心与四角采样)
import { pointInPolygon } from '../src/geom/geometry';
for (const p of [r1.pos, r2.pos]) {
  const rc = centerToRect(p, size);
  const samples = [
    p,
    { x: rc.x, y: rc.y }, { x: rc.x + rc.w, y: rc.y },
    { x: rc.x, y: rc.y + rc.h }, { x: rc.x + rc.w, y: rc.y + rc.h },
  ];
  for (const s of samples)
    if (pointInPolygon(s, partA) || pointInPolygon(s, partB))
      throw new Error(`文字块压到部件: ${JSON.stringify(p)}`);
}
console.log('文字块避障: OK');

// 引线路由:从文字块到锚点,不应穿过部件(抽样检查路径点不在轮廓内)
const leader = routeLeader(grid, { x: 600, y: 300 }, { x: 260, y: 490 });
console.log('引线折点数:', leader.length);
for (const p of leader.slice(1, -1)) {
  if (pointInPolygon(p, partB)) throw new Error(`引线穿过部件: ${JSON.stringify(p)}`);
}

// 相机插值
const cam = cameraAt([
  { t: 0, zoom: 1, center: { x: 640, y: 360 } },
  { t: 1, zoom: 2, center: { x: 260, y: 490 } },
], 0.5);
console.log('t=0.5 相机:', JSON.stringify(cam));
if (cam.zoom <= 1 || cam.zoom >= 2) throw new Error('相机插值异常');

console.log('SMOKE OK');
