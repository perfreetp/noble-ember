// 巡护事件与隐患记录系统 —— 模拟接口服务
// 数据:1000 条隐患记录、300 个巡护点位,启动时确定性生成,内存存储。
import express from 'express';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

/* ---------------- 确定性伪随机(可复现数据) ---------------- */
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261206);
const pick = (arr) => arr[Math.floor(rand() * arr.length)];

/* ---------------- 基础词表 ---------------- */
const REGIONS = ['东山片区', '河谷片区', '北岭片区', '湿地片区', '边界巡护区'];
const POINT_TYPES = ['固定哨卡', '巡护路线点', '红外相机位', '瞭望点', '检查站'];
const HAZARD_TYPES = ['盗猎线索', '非法采伐', '违规用火', '设施损坏', '病虫害', '垃圾倾倒', '越界放牧', '地质灾害隐患'];
const LEVELS = ['低', '中', '高', '重大'];
const STATUS = ['待处理', '处理中', '已整改', '已核销'];
const RANGERS = ['李卫东', '王雪梅', '张建军', '陈晓峰', '赵国庆', '刘芳', '孙立军', '周敏'];
const SURNAMES = '李王张刘陈杨赵黄周吴徐孙马朱胡郭何罗高林';
const GIVEN = ['伟', '强', '磊', '军', '洋', '勇', '艳', '杰', '娟', '涛', '明', '超', '秀兰', '霞', '平', '刚', '桂英'];

function personName() {
  return SURNAMES[Math.floor(rand() * SURNAMES.length)] + pick(GIVEN);
}

/* ---------------- 生成 300 个巡护点位 ---------------- */
const points = [];
for (let i = 1; i <= 300; i++) {
  const region = REGIONS[i % REGIONS.length];
  points.push({
    id: i,
    code: `PT-${String(i).padStart(4, '0')}`,
    name: `${region}${pick(POINT_TYPES)}${String(i).padStart(3, '0')}`,
    region,
    type: pick(POINT_TYPES),
    lng: +(108.2 + rand() * 1.6).toFixed(6),
    lat: +(33.8 + rand() * 1.1).toFixed(6),
    altitude: 800 + Math.floor(rand() * 1800),
    ranger: pick(RANGERS),
  });
}

/* ---------------- 生成 1000 条隐患记录 ---------------- */
const hazards = [];
const now = Date.now();
for (let i = 1; i <= 1000; i++) {
  const pt = points[Math.floor(rand() * points.length)];
  const discoveredAt = new Date(now - Math.floor(rand() * 180 * 24 * 3600 * 1000)).toISOString();
  hazards.push({
    id: i,
    code: `HZ-${String(i).padStart(5, '0')}`,
    title: `${pt.region}${pick(HAZARD_TYPES)}隐患`,
    type: pick(HAZARD_TYPES),
    level: pick(LEVELS),
    status: pick(STATUS),
    pointId: pt.id,
    pointName: pt.name,
    region: pt.region,
    reporter: personName(),
    description: `巡护中发现于${pt.name}附近,${pick(HAZARD_TYPES)}迹象明显,已拍照取证并上报,请管理局安排处置。`,
    discoveredAt,
    version: 1,
    updatedAt: discoveredAt,
  });
}
// 每条记录的字段级版本:fieldVersions[field] = 最后修改该字段时的记录版本
const hazardFieldVersions = new Map(); // id -> {field: version}
for (const h of hazards) hazardFieldVersions.set(h.id, {});

/* ---------------- 打卡记录(按 clientId 幂等去重) ---------------- */
const checkins = []; // {id, clientId, pointId, pointName, ranger, time, note, receivedAt}
const checkinByClientId = new Map();
let checkinSeq = 1;

/* ---------------- 接口 ---------------- */

// 总览统计
app.get('/api/overview', (req, res) => {
  const byStatus = {}; const byLevel = {}; const byRegion = {};
  for (const h of hazards) {
    byStatus[h.status] = (byStatus[h.status] || 0) + 1;
    byLevel[h.level] = (byLevel[h.level] || 0) + 1;
    byRegion[h.region] = (byRegion[h.region] || 0) + 1;
  }
  res.json({
    totals: { hazards: hazards.length, points: points.length, checkins: checkins.length, rangers: RANGERS.length },
    byStatus, byLevel, byRegion,
    recentCheckins: checkins.slice(-8).reverse(),
  });
});

// 隐患台账:分页 + 筛选 + 关键字
app.get('/api/hazards', (req, res) => {
  const { page = 1, pageSize = 50, status, level, region, keyword } = req.query;
  let list = hazards;
  if (status) list = list.filter((h) => h.status === status);
  if (level) list = list.filter((h) => h.level === level);
  if (region) list = list.filter((h) => h.region === region);
  if (keyword) {
    const k = String(keyword).toLowerCase();
    list = list.filter((h) => h.code.toLowerCase().includes(k) || h.title.includes(k) || h.reporter.includes(k));
  }
  const p = Math.max(1, +page); const ps = Math.min(200, Math.max(1, +pageSize));
  res.json({ total: list.length, page: p, pageSize: ps, list: list.slice((p - 1) * ps, p * ps) });
});

app.get('/api/hazards/:id', (req, res) => {
  const h = hazards.find((x) => x.id === +req.params.id);
  if (!h) return res.status(404).json({ message: '记录不存在' });
  res.json(h);
});

const EDITABLE_FIELDS = ['title', 'type', 'level', 'status', 'description', 'region'];

// 更新隐患:携带 baseVersion,字段级冲突检测,不静默覆盖
app.put('/api/hazards/:id', (req, res) => {
  const h = hazards.find((x) => x.id === +req.params.id);
  if (!h) return res.status(404).json({ message: '记录不存在' });
  const { baseVersion, changes } = req.body || {};
  if (typeof baseVersion !== 'number' || !changes || typeof changes !== 'object') {
    return res.status(400).json({ message: '请求需包含 baseVersion 与 changes' });
  }
  const fv = hazardFieldVersions.get(h.id);
  const conflicts = [];
  for (const field of Object.keys(changes)) {
    if (!EDITABLE_FIELDS.includes(field)) continue;
    // 该字段在我读取(baseVersion)之后被别人改过 → 冲突
    if ((fv[field] || 0) > baseVersion && h[field] !== changes[field]) {
      conflicts.push({ field, mine: changes[field], theirs: h[field] });
    }
  }
  if (conflicts.length > 0) {
    return res.status(409).json({
      message: '存在并发修改冲突',
      serverVersion: h.version,
      conflicts,
    });
  }
  let changed = false;
  for (const field of Object.keys(changes)) {
    if (!EDITABLE_FIELDS.includes(field)) continue;
    if (h[field] !== changes[field]) {
      h[field] = changes[field];
      fv[field] = h.version + 1;
      changed = true;
    }
  }
  if (changed) {
    h.version += 1;
    h.updatedAt = new Date().toISOString();
  }
  res.json(h);
});

// 点位列表
app.get('/api/points', (req, res) => {
  const { region } = req.query;
  res.json(region ? points.filter((p) => p.region === region) : points);
});

// 巡护打卡:clientId 幂等,重复提交返回已有记录
app.post('/api/checkins', (req, res) => {
  const { clientId, pointId, ranger, time, note } = req.body || {};
  if (!clientId || !pointId || !time) {
    return res.status(400).json({ message: '缺少 clientId / pointId / time' });
  }
  const dup = checkinByClientId.get(clientId);
  if (dup) return res.json({ record: dup, duplicate: true });
  const pt = points.find((p) => p.id === +pointId);
  if (!pt) return res.status(404).json({ message: '点位不存在' });
  const record = {
    id: checkinSeq++,
    clientId,
    pointId: pt.id,
    pointName: pt.name,
    ranger: ranger || '未署名巡护员',
    time,
    note: note || '',
    receivedAt: new Date().toISOString(),
  };
  checkins.push(record);
  checkinByClientId.set(clientId, record);
  res.status(201).json({ record, duplicate: false });
});

app.get('/api/checkins', (req, res) => {
  const list = [...checkins].sort((a, b) => new Date(b.time) - new Date(a.time));
  res.json({ total: list.length, list: list.slice(0, 200) });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`[patrol-server] mock API ready: http://localhost:${PORT}  (hazards=${hazards.length}, points=${points.length})`);
});
