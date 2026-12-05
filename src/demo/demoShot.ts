/** 示例数据:二胡分解镜头,含两个镜头验证跨镜头同步(功能7) */

import { store } from '../model/store';

export function buildDemo(): void {
  // 部件注册表
  const qintong = store.addPartDef('琴筒', '长 130mm × 宽 95mm', '#e05d5d');
  const qingan = store.addPartDef('琴杆', '长 780mm × φ18mm', '#5da9e0');
  const xianzhou = store.addPartDef('弦轴', '长 145mm × φ12mm', '#8fd05d');
  const qinxian = store.addPartDef('琴弦', '内弦 0.44mm / 外弦 0.26mm', '#e0c95d');

  // 镜头一:整体分解
  const s1 = store.createShot('镜头01-整体分解');
  store.addShotPart(s1, qintong.id, [
    { x: 180, y: 420 }, { x: 340, y: 420 }, { x: 360, y: 560 }, { x: 160, y: 560 },
  ]);
  store.addShotPart(s1, qingan.id, [
    { x: 240, y: 120 }, { x: 268, y: 120 }, { x: 268, y: 410 }, { x: 240, y: 410 },
  ]);
  store.addShotPart(s1, xianzhou.id, [
    { x: 150, y: 150 }, { x: 240, y: 165 }, { x: 240, y: 185 }, { x: 150, y: 200 },
  ]);
  store.addShotPart(s1, qinxian.id, [
    { x: 296, y: 140 }, { x: 306, y: 140 }, { x: 306, y: 600 }, { x: 296, y: 600 },
  ]);
  // 推拉关键点:起幅全景 → 推近琴筒
  s1.camera = [
    { t: 0, zoom: 1, center: { x: 640, y: 360 } },
    { t: 0.5, zoom: 1.4, center: { x: 400, y: 420 } },
    { t: 1, zoom: 2.0, center: { x: 260, y: 490 } },
  ];

  // 镜头二:琴筒特写(复用「琴筒」「琴弦」部件 → 验证功能7同步)
  const s2 = store.createShot('镜头02-琴筒特写');
  store.addShotPart(s2, qintong.id, [
    { x: 420, y: 220 }, { x: 760, y: 220 }, { x: 800, y: 520 }, { x: 380, y: 520 },
  ]);
  store.addShotPart(s2, qinxian.id, [
    { x: 580, y: 80 }, { x: 596, y: 80 }, { x: 596, y: 640 }, { x: 580, y: 640 },
  ]);
  s2.camera = [
    { t: 0, zoom: 1.2, center: { x: 590, y: 370 } },
    { t: 1, zoom: 1.8, center: { x: 590, y: 370 } },
  ];

  // 标注:每个部件挂名称+尺寸(功能2)
  store.activeShotId = s1.id;
  for (const sp of s1.parts) {
    store.addAnnotation(s1, sp.partId, sp.anchors[0].id);
  }
  for (const sp of s2.parts) {
    store.addAnnotation(s2, sp.partId, sp.anchors[0].id);
  }

  // 音位说明(功能4)
  store.addPitchNote(s1, 1, '5(sol)', '内弦空弦');
  store.addPitchNote(s1, 2, '1(do)', '外弦空弦');
  store.addPitchNote(s1, 1, '6(la)', '内弦一指');
  store.addPitchNote(s1, 2, '2(re)', '外弦一指');
  store.addPitchNote(s1, 1, '7(si)', '内弦二指');

  store.activeShotId = s1.id;
  store.cameraT = 0;
  store.relayout(s1);
  store.relayout(s2);
  store.emit();
}
