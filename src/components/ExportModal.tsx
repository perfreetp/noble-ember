import { createSignal, For, Show } from 'solid-js';
import { actions, state } from '../state/store';
import { buildTableRows, copyCsv, downloadCsv, downloadJsonLayout } from '../lib/export';

export default function ExportModal() {
  const [copied, setCopied] = createSignal(false);
  const rows = () => buildTableRows(state.nozzles, state.pool);

  const onCopy = async () => {
    const ok = await copyCsv(state.nozzles, state.pool);
    setCopied(ok);
    actions.showToast(ok ? '坐标表 CSV 已复制到剪贴板' : '复制失败，请使用下载 CSV', ok ? 'ok' : 'warn');
    if (ok) setTimeout(() => setCopied(false), 2000);
  };

  const onDownloadCsv = () => {
    const name = downloadCsv(state.nozzles, state.pool);
    actions.showToast(`已导出 ${name}，可用 Excel 打开`, 'ok');
  };

  return (
    <Show when={state.exportOpen}>
      <div class="modal-overlay" onClick={(e) => { if (e.target === e.currentTarget) actions.closeExport(); }}>
        <div class="modal-card" role="dialog" aria-label="喷头坐标表">
          <div class="modal-head">
            <div>
              <h2>喷头安装坐标表</h2>
              <div class="sub">
                {state.pool.name} · 共 {state.nozzles.length} 支 · 按分区与编号排序 · 坐标单位 m，角度单位 °
                {state.savedAt ? ` · 已保存 ${new Date(state.savedAt).toLocaleString('zh-CN')}` : ''}
              </div>
            </div>
            <button class="modal-close" onClick={() => actions.closeExport()} title="关闭">
              ✕
            </button>
          </div>

          <div class="modal-body">
            <Show
              when={rows().length > 0}
              fallback={
                <div class="empty-state">
                  <div class="big">📋</div>
                  还没有摆放任何喷头，请先从目录拖入喷头后再生成坐标表。
                </div>
              }
            >
              <table class="coord-table">
                <thead>
                  <tr>
                    <th>序号</th>
                    <th>编号</th>
                    <th>型号</th>
                    <th>水型</th>
                    <th>分区</th>
                    <th>X(m)</th>
                    <th>Z(m)</th>
                    <th>池底标高</th>
                    <th>水深</th>
                    <th>DN</th>
                    <th>朝向°</th>
                    <th>仰角°</th>
                    <th>射程m</th>
                    <th>峰高m</th>
                    <th>顶点标高</th>
                  </tr>
                </thead>
                <tbody>
                  <For each={rows()}>
                    {(r) => (
                      <tr>
                        <td>{r.index}</td>
                        <td class="code-cell">{r.code}</td>
                        <td>{r.modelName}</td>
                        <td>{r.waterType}</td>
                        <td>{r.zoneName}</td>
                        <td>{r.x.toFixed(2)}</td>
                        <td>{r.z.toFixed(2)}</td>
                        <td>{r.floorY.toFixed(2)}</td>
                        <td>{r.depth.toFixed(2)}</td>
                        <td>DN{r.dn}</td>
                        <td>{r.heading.toFixed(1)}</td>
                        <td>{r.elevation.toFixed(1)}</td>
                        <td>{r.range.toFixed(2)}</td>
                        <td>{r.peakHeight.toFixed(2)}</td>
                        <td>{r.peakY.toFixed(2)}</td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </Show>
          </div>

          <div class="modal-foot">
            <span class="note">
              坐标为池底平面 XZ 定位；朝向 0°=+X、90°=+Z；仰角相对水平面。CSV 带 BOM，Excel 直接打开中文不乱码，可交给安装队按表施工。
            </span>
            <button class="btn" onClick={onCopy}>
              {copied() ? '✓ 已复制' : '📄 复制 CSV'}
            </button>
            <button class="btn" onClick={() => { downloadJsonLayout(state.nozzles, state.pool); actions.showToast('已导出摆位 JSON（可重新导入）', 'ok'); }}>
              🗂 导出 JSON
            </button>
            <button class="btn btn-primary" onClick={onDownloadCsv} disabled={rows().length === 0}>
              ⬇ 下载坐标表 CSV
            </button>
          </div>
        </div>
      </div>
    </Show>
  );
}
