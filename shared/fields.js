/**
 * 版面规格字段定义 —— 前端表格 / 粘贴校验 / 后端提交校验共用同一份规则,
 * 保证"数值越界、列对不上"的判定在浏览器和服务端完全一致。
 */

export const FIELDS = [
  {
    key: 'name',
    label: '条目名',
    width: 288,
    type: 'text',
    fixed: 'left',
    editable: false,
    align: 'left',
  },
  {
    key: 'section',
    label: '所属栏目',
    width: 128,
    type: 'text',
    editable: false,
    align: 'left',
  },
  {
    key: 'width',
    label: '版心宽(mm)',
    width: 104,
    type: 'number',
    editable: true,
    min: 120,
    max: 180,
    step: 0.5,
    integer: false,
    unit: 'mm',
    hint: '版心宽度,范围 120–180 mm',
  },
  {
    key: 'height',
    label: '版心高(mm)',
    width: 104,
    type: 'number',
    editable: true,
    min: 200,
    max: 260,
    step: 0.5,
    integer: false,
    unit: 'mm',
    hint: '版心高度,范围 200–260 mm',
  },
  {
    key: 'columns',
    label: '栏数',
    width: 80,
    type: 'integer',
    editable: true,
    min: 1,
    max: 4,
    step: 1,
    integer: true,
    unit: '栏',
    hint: '每版栏数,只能是 1–4 的整数',
  },
  {
    key: 'fontSize',
    label: '字号(pt)',
    width: 92,
    type: 'number',
    editable: true,
    min: 6,
    max: 24,
    step: 0.5,
    integer: false,
    unit: 'pt',
    hint: '字号,范围 6–24 pt(如 9=小五、10.5=五号、12=小四)',
  },
  {
    key: 'lineHeight',
    label: '行距(pt)',
    width: 92,
    type: 'number',
    editable: true,
    min: 10,
    max: 32,
    step: 0.5,
    integer: false,
    unit: 'pt',
    hint: '行距,范围 10–32 pt',
  },
  {
    key: 'captionChars',
    label: '图注字数',
    width: 104,
    type: 'integer',
    editable: true,
    min: 0,
    max: 500,
    step: 1,
    integer: true,
    unit: '字',
    hint: '图注字数,只能是 0–500 的整数',
  },
  {
    key: 'status',
    label: '修订状态',
    width: 120,
    type: 'status',
    fixed: 'right',
    editable: false,
    align: 'center',
  },
];

export const FIELD_MAP = Object.fromEntries(FIELDS.map((f) => [f.key, f]));

export const EDITABLE_FIELDS = FIELDS.filter((f) => f.editable);

/** 修订状态(服务端行状态 + 本地暂存派生状态) */
export const ROW_STATUS = {
  PENDING: 0, // 未核对
  SUBMITTED: 1, // 已提交修订
};

export const STATUS_META = {
  pending: { label: '未核对', type: 'info' },
  staged: { label: '已暂存', type: 'warning' },
  submitted: { label: '已提交', type: 'success' },
  conflict: { label: '冲突待决', type: 'danger' },
};

/**
 * 校验一个单元格原始输入。
 * @returns {{ ok: true, value: number } | { ok: false, reason: string }}
 */
export function validateValue(fieldKey, raw) {
  const field = FIELD_MAP[fieldKey];
  if (!field || !field.editable) {
    return { ok: false, reason: `列「${field?.label ?? fieldKey}」不是可修改的数值列` };
  }
  if (raw === null || raw === undefined) {
    return { ok: false, reason: '值为空' };
  }
  let text = String(raw).trim();
  if (text === '') return { ok: false, reason: '值为空' };
  // 允许全角数字/小数点
  text = text.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace('．', '.');
  if (field.integer) {
    if (!/^[+-]?\d+$/.test(text)) {
      return { ok: false, reason: `「${field.label}」必须是整数,收到「${raw}」` };
    }
    const n = Number(text);
    if (!Number.isInteger(n)) return { ok: false, reason: `「${field.label}」必须是整数` };
    if (n < field.min || n > field.max) {
      return { ok: false, reason: `「${field.label}」越界:${n} 不在 ${field.min}–${field.max}${field.unit ?? ''} 范围内` };
    }
    return { ok: true, value: n };
  }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(text)) {
    return { ok: false, reason: `「${field.label}」不是合法数字,收到「${raw}」` };
  }
  const n = Number(text);
  if (!Number.isFinite(n)) return { ok: false, reason: `「${field.label}」不是合法数字` };
  if (n < field.min || n > field.max) {
    return { ok: false, reason: `「${field.label}」越界:${n} 不在 ${field.min}–${field.max}${field.unit ?? ''} 范围内` };
  }
  return { ok: true, value: Math.round(n * 100) / 100 };
}

/** 数字显示规整:去掉多余的 .0 */
export function fmtNum(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

/** 本地时间格式化 YYYY-MM-DD HH:mm:ss */
export function fmtTime(t) {
  if (!t) return '—';
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return String(t);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
