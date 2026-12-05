import { createSignal } from 'solid-js';
import { actions, state } from '../store';
import { readDielineFile } from '../lib/exporter';
import { parseDielineSvg } from '../model/importDieline';
import { Icon } from './controls';

export function ImportButton(props: { variant?: 'primary' | 'ghost'; label?: string }) {
  let inputEl: HTMLInputElement | undefined;
  const [busy, setBusy] = createSignal(false);

  const onFile = async (ev: Event) => {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    setBusy(true);
    try {
      const model = await readDielineFile(file);
      actions.loadImportedModel(model, file.name);
    } catch (err) {
      actions.setStatus(`导入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
      if (inputEl) inputEl.value = '';
    }
  };

  return (
    <>
      <input
        ref={inputEl}
        type="file"
        accept=".svg,image/svg+xml"
        style={{ display: 'none' }}
        onChange={onFile}
      />
      <button
        type="button"
        class={`btn btn-${props.variant ?? 'ghost'}`}
        disabled={busy()}
        onClick={() => inputEl?.click()}
        title="导入设计师提供的 SVG 刀线（含刀线/折线图层），自动按折线分出六面"
      >
        <Icon name="upload" size={15} />
        {busy() ? '解析中…' : props.label ?? '导入刀线 SVG'}
      </button>
    </>
  );
}

export function SampleButton(props: { label?: string }) {
  const [busy, setBusy] = createSignal(false);
  const load = async () => {
    setBusy(true);
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}sample-dieline.svg`);
      if (!res.ok) throw new Error(`示例文件 ${res.status}`);
      const text = await res.text();
      const model = parseDielineSvg(text, 'sample-dieline.svg');
      actions.loadImportedModel(model, '示例刀线 sample-dieline.svg');
    } catch (err) {
      actions.setStatus(`示例载入失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button type="button" class="btn btn-soft" disabled={busy()} onClick={load} title="载入内置标准刀线 SVG，演示导入与自动分面">
      <Icon name="file" size={15} />
      {busy() ? '载入中…' : props.label ?? '载入示例刀线'}
    </button>
  );
}

export function ImportStatus() {
  return (
    <div class={`import-status ${state.dieline ? 'loaded' : ''}`}>
      <Icon name={state.dieline ? 'check' : 'box'} size={14} />
      <span>{state.dieline ? `已导入：${state.importName ?? 'SVG'}` : '当前使用内置参数化盒型刀线'}</span>
      {state.dieline && (
        <button type="button" class="link-btn" onClick={() => actions.clearImport()}>
          恢复标准盒
        </button>
      )}
    </div>
  );
}
