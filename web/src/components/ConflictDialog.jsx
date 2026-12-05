import React, { useMemo, useState } from 'react';
import { Modal, Radio, Alert } from 'antd';

const FIELD_LABELS = {
  title: '标题', type: '隐患类型', level: '等级',
  status: '状态', description: '描述', region: '片区',
};

// 并发冲突合并对话框:逐字段展示“我的修改 / 对方已改”,由用户选择保留哪边
export default function ConflictDialog({ open, conflicts, onResolve, onCancel }) {
  // choices[field] = 'mine' | 'theirs'
  const [choices, setChoices] = useState({});
  const resolved = useMemo(
    () => conflicts.every((c) => choices[c.field]),
    [choices, conflicts]
  );

  const confirm = () => {
    const merged = {};
    for (const c of conflicts) merged[c.field] = choices[c.field] === 'mine' ? c.mine : c.theirs;
    onResolve(merged);
  };

  return (
    <Modal
      open={open}
      title="检测到并发修改冲突"
      okText="按所选合并提交"
      cancelText="取消"
      onOk={confirm}
      onCancel={onCancel}
      okButtonProps={{ disabled: !resolved }}
      width={560}
      destroyOnClose
    >
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 12 }}
        message="你编辑期间,对方已修改了以下字段。系统不会静默覆盖,请逐字段选择保留哪一边后合并提交。"
      />
      {conflicts.map((c) => (
        <div className="conflict-field" key={c.field}>
          <div className="cf-name">{FIELD_LABELS[c.field] || c.field}</div>
          <Radio.Group
            value={choices[c.field]}
            onChange={(e) => setChoices((s) => ({ ...s, [c.field]: e.target.value }))}
          >
            <span className="cf-option mine">
              <Radio value="mine">保留我的:{String(c.mine ?? '(空)')}</Radio>
            </span>
            <span className="cf-option">
              <Radio value="theirs">采用对方:{String(c.theirs ?? '(空)')}</Radio>
            </span>
          </Radio.Group>
        </div>
      ))}
    </Modal>
  );
}
