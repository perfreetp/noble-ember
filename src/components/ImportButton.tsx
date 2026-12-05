import { createSignal } from 'solid-js';
import { actions } from '../state/store';
import type { PoolImportFile } from '../types';

/** 导入水池剖面/管沟 JSON 的按钮（隐藏 file input） */
export default function ImportButton(props: { label?: string; class?: string; icon?: string }) {
  let inputEl: HTMLInputElement | undefined;
  const [busy, setBusy] = createSignal(false);

  const onFile = async (e: Event) => {
    const file = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const text = await file.text();
      const data = JSON.parse(text) as PoolImportFile;
      actions.importPool(data);
    } catch (err) {
      actions.showToast(`JSON 解析失败：${(err as Error).message}`, 'warn');
    } finally {
      setBusy(false);
      if (inputEl) inputEl.value = '';
    }
  };

  return (
    <>
      <button class={props.class ?? ''} onClick={() => inputEl?.click()} title="导入含剖面 profile、管沟 trenches、分区 zones 的 JSON">
        <span>{props.icon ?? '📥'}</span>
        {props.label ?? '导入剖面/管沟'}
      </button>
      <input
        ref={(el) => (inputEl = el)}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={onFile}
      />
      {busy() ? null : null}
    </>
  );
}
