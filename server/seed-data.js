/**
 * 年鉴清单种子数据生成器(确定性伪随机,每次重建库得到同样数据)。
 * 规模:默认 12000 条条目,分给 3 名校对员;另含主编账号。
 */
import { FIELDS } from '../shared/fields.js';

export const USERS = [
  { id: 'u_editor', username: 'chief', password: '123456', name: '沈主编', role: 'chief', roleLabel: '主编' },
  { id: 'u_zhang', username: 'zhang', password: '123456', name: '张校对', role: 'proofreader', roleLabel: '校对一组' },
  { id: 'u_li', username: 'li', password: '123456', name: '李校对', role: 'proofreader', roleLabel: '校对二组' },
  { id: 'u_wang', username: 'wang', password: '123456', name: '王校对', role: 'proofreader', roleLabel: '校对三组' },
];

/** 确定性 PRNG(mulberry32) */
function rng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SECTIONS = [
  '特载', '大事记', '概况', '政治', '法治', '军事', '经济总览',
  '农业农村', '工业', '交通运输', '邮政电信', '商业贸易', '财政税务',
  '金融保险', '教育', '科学技术', '文化', '新闻出版', '广播电视',
  '卫生健康', '体育', '社会生活', '民政', '人力资源', '民族宗教',
  '区县建设', '人物', '附录',
];

const ENTRY_TOPICS = [
  '年度工作综述', '重点工程建设', '体制改革进展', '专项整治行动', '基础设施提档',
  '产业园区发展', '民生实事办理', '安全生产监管', '生态环境保护', '营商环境优化',
  '数字治理建设', '乡村振兴推进', '基层组织建设', '人才队伍培育', '公共服务提升',
  '文化遗产保护', '志愿服务活动', '应急管理体系', '党风廉政建设', '精神文明创建',
];

const ORG_SUFFIX = ['委员会', '办公室', '管理局', '服务中心', '工作站', '研究院', '协会', '指挥部', '领导小组'];
const PLACES = ['城东', '城西', '滨江', '龙山', '云溪', '古田', '新桥', '永安', '和平', '兴隆'];

function pick(r, arr) {
  return arr[Math.floor(r() * arr.length)];
}

/** 生成一条逼真的条目名 */
function makeName(r, idx) {
  const section = SECTIONS[idx % SECTIONS.length];
  const roll = r();
  if (roll < 0.34) {
    return `${pick(r, PLACES)}${pick(r, ENTRY_TOPICS)}`;
  }
  if (roll < 0.62) {
    return `关于${pick(r, ENTRY_TOPICS)}的${pick(r, ORG_SUFFIX)}工作`;
  }
  if (roll < 0.85) {
    return `${section}·${pick(r, ENTRY_TOPICS)}${Math.floor(r() * 90 + 10)}项`;
  }
  return `${pick(r, PLACES)}街道${pick(r, ENTRY_TOPICS)}纪要`;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

/**
 * 生成全部条目。
 * @param {number} count 总行数(默认 30000,三名校对员各约 10000 行)
 */
export function generateEntries(count = 30000) {
  const r = rng(20261206);
  const proofreaders = USERS.filter((u) => u.role === 'proofreader');
  const rows = [];
  const usedNames = new Set();

  for (let i = 0; i < count; i++) {
    let name = makeName(r, i);
    // 保证条目名唯一(加序号后缀)
    if (usedNames.has(name)) name = `${name}(${String(i + 1).padStart(5, '0')})`;
    usedNames.add(name);

    const section = SECTIONS[i % SECTIONS.length];
    const assignee = proofreaders[i % proofreaders.length].id;

    // 版面规格:围绕年鉴常用值分布
    const width = round1(142 + r() * 16); // 142–158 mm
    const height = round1(218 + r() * 24); // 218–242 mm
    const columns = [2, 2, 2, 3, 3, 1, 4][Math.floor(r() * 7)]; // 多为双栏/三栏
    const fontSize = [9, 9, 10.5, 10.5, 10.5, 12, 12, 14][Math.floor(r() * 8)];
    const lineHeight = round1(fontSize * (1.4 + r() * 0.5)); // 约 13–20 pt
    const captionChars = r() < 0.42 ? 0 : Math.floor(r() * 220); // 多数有图注

    rows.push({
      id: i + 1,
      name,
      section,
      width,
      height,
      columns,
      fontSize,
      lineHeight,
      captionChars,
      status: 0, // 0 未核对 1 已提交
      assigneeId: assignee,
      version: 1,
      updatedBy: null,
      updatedAt: null,
    });
  }
  return rows;
}

/** 字段默认值(用于冲突模拟时制造"别人的修改") */
export function randomOtherEdit(r, row) {
  const editable = FIELDS.filter((f) => f.editable);
  const field = pick(r, editable);
  let value;
  switch (field.key) {
    case 'width':
      value = round1(130 + r() * 40);
      break;
    case 'height':
      value = round1(210 + r() * 45);
      break;
    case 'columns':
      value = 1 + Math.floor(r() * 4);
      break;
    case 'fontSize':
      value = [8, 9, 10.5, 12, 14][Math.floor(r() * 5)];
      break;
    case 'lineHeight':
      value = round1(12 + r() * 18);
      break;
    case 'captionChars':
      value = Math.floor(r() * 400);
      break;
    default:
      value = 1;
  }
  return { field: field.key, value };
}
