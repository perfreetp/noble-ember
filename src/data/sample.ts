import type { Nozzle, PoolDef } from '../types';

/**
 * 示例水池工程：26m × 18m 渐变水深池（0.9m → 1.6m），
 * 含 3 条管沟、4 个水型分区。
 */
export function createSamplePool(): PoolDef {
  return {
    id: 'pool-demo-01',
    name: '中心水景池（示例剖面）',
    length: 26,
    width: 18,
    profile: [
      { x: -13, depth: 0.9 },
      { x: -6, depth: 1.05 },
      { x: 2, depth: 1.3 },
      { x: 13, depth: 1.6 },
    ],
    trenches: [
      {
        id: 'T-MAIN',
        name: '主管沟 A',
        path: [
          { x: -12.5, z: -7.8 },
          { x: 12.5, z: -7.8 },
        ],
        width: 0.6,
        depth: 0.35,
        dn: 110,
      },
      {
        id: 'T-B1',
        name: '分区管沟 B1',
        path: [
          { x: -5.2, z: -7.8 },
          { x: -5.2, z: 8.2 },
        ],
        width: 0.42,
        depth: 0.3,
        dn: 65,
      },
      {
        id: 'T-B2',
        name: '分区管沟 B2',
        path: [
          { x: 1.9, z: -7.8 },
          { x: 1.9, z: 8.2 },
        ],
        width: 0.42,
        depth: 0.3,
        dn: 65,
      },
      {
        id: 'T-B3',
        name: '分区管沟 B3',
        path: [
          { x: 8.9, z: -7.8 },
          { x: 8.9, z: 8.2 },
        ],
        width: 0.42,
        depth: 0.3,
        dn: 50,
      },
    ],
    zones: [
      {
        id: 'Z1',
        name: '涌泉区',
        waterType: '涌泉阵列',
        color: '#22d3ee',
        rect: { minX: -12.3, maxX: -5.4, minZ: -8.2, maxZ: 8.2 },
        note: '浅水区，QY-25 涌泉阵列',
      },
      {
        id: 'Z2',
        name: '直射喷流区',
        waterType: '直流直射',
        color: '#34d399',
        rect: { minX: -5.4, maxX: 1.9, minZ: -8.2, maxZ: 8.2 },
        note: '主表演区，ZL-40/50 直射水柱',
      },
      {
        id: 'Z3',
        name: '扇形水幕区',
        waterType: '扇形水幕',
        color: '#a78bfa',
        rect: { minX: 1.9, maxX: 8.9, minZ: -8.2, maxZ: 8.2 },
        note: 'SX-50 扇形水幕造型',
      },
      {
        id: 'Z4',
        name: '雾森旋转区',
        waterType: '雾森 + 旋转',
        color: '#f472b6',
        rect: { minX: 8.9, maxX: 12.3, minZ: -8.2, maxZ: 8.2 },
        note: '戏水区，WS-20 雾森与 XZ-40 旋转',
      },
    ],
  };
}

/** 示例预置摆位（含一对刻意靠近的对喷水柱，用于演示干涉标红） */
export function createSeedNozzles(): Nozzle[] {
  const raw: Array<[string, string, string, number, number, number, number]> = [
    // code, modelId, zoneId, x, z, heading, elevation
    ['NZ-001', 'Q-25', 'Z1', -10.6, -4.6, 90, 72],
    ['NZ-002', 'Q-25', 'Z1', -10.6, 1.2, 270, 76],
    ['NZ-003', 'Q-25', 'Z1', -7.2, 4.8, 90, 70],
    // Z2：NZ-004 / NZ-005 对喷且 X 向错开 0.3m，空中最近距离约 0.3m → 触发干涉
    ['NZ-004', 'Z-40', 'Z2', -3.35, -3.5, 90, 34],
    ['NZ-005', 'Z-40', 'Z2', -3.05, 3.5, 270, 34],
    ['NZ-006', 'Z-50', 'Z2', 0.2, -5.6, 90, 30],
    ['NZ-007', 'Z-40', 'Z2', -1.2, 6.1, 270, 36],
    // Z3
    ['NZ-008', 'F-50', 'Z3', 4.0, -4.6, 90, 30],
    ['NZ-009', 'F-50', 'Z3', 5.6, 1.2, 180, 32],
    ['NZ-010', 'F-50', 'Z3', 7.1, 5.0, 270, 26],
    // Z4
    ['NZ-011', 'W-20', 'Z4', 10.0, -3.2, 0, 62],
    ['NZ-012', 'X-40', 'Z4', 10.6, 3.6, 90, 45],
    ['NZ-013', 'W-20', 'Z4', 11.6, 0.6, 180, 60],
  ];
  return raw.map(([code, modelId, zoneId, x, z, heading, elevation], i) => ({
    id: `seed-${i + 1}`,
    code,
    modelId,
    zoneId,
    x,
    z,
    heading,
    elevation,
  }));
}

/** 供“下载导入模板”使用的示例 JSON */
export function samplePoolFileJson(): string {
  return JSON.stringify(
    {
      name: '示例水池剖面与管沟',
      length: 26,
      width: 18,
      profile: [
        { x: -13, depth: 0.9 },
        { x: -6, depth: 1.05 },
        { x: 2, depth: 1.3 },
        { x: 13, depth: 1.6 },
      ],
      trenches: [
        {
          id: 'T-MAIN',
          name: '主管沟 A',
          path: [
            { x: -12.5, z: -7.8 },
            { x: 12.5, z: -7.8 },
          ],
          width: 0.6,
          depth: 0.35,
          dn: 110,
        },
      ],
      zones: createSamplePool().zones,
    },
    null,
    2,
  );
}
