import { createEffect, createMemo, createSignal, For, Show } from 'solid-js';
import { actions, state, faceName, kindName } from '../store';
import { PALETTES } from '../model/palettes';
import { computeHints, combinedShift } from '../lib/hints';
import { PRODUCT_ANCHORS } from '../lib/productSvg';
import { MAIN_FACES, FACE_NAMES, type FaceId, type ElementKind } from '../model/types';
import { ActionButton, Icon, NumberField, Section, Segmented, SliderRow, Toggle } from './controls';
import { ImportButton, ImportStatus, SampleButton } from './ImportControls';
import { doExportFullSvg, doExportZip } from './exportActions';

const PRESETS = [
  { id: 'std', label: '标准管式盒 120×180×60', dims: { W: 120, H: 180, D: 60, G: 14, TT: 12, DF: 26 } },
  { id: 'sq', label: '方形礼盒 96×96×48', dims: { W: 96, H: 96, D: 48, G: 12, TT: 10, DF: 22 } },
  { id: 'long', label: '长条精华盒 64×210×42', dims: { W: 64, H: 210, D: 42, G: 12, TT: 12, DF: 24 } },
];

export default function Inspector() {
  const [addFace, setAddFace] = createSignal<FaceId>('front');
  const [zipBusy, setZipBusy] = createSignal(false);

  const hints = createMemo(() => computeHints(state));
  const shift = createMemo(() => combinedShift(hints()));
  const selectedElement = createMemo(() => {
    const sel = state.selection;
    return sel?.kind === 'element' ? state.elements.find((e) => e.id === sel.id) : undefined;
  });

  // 画布选中元素后，把右侧编辑器滚动到可视区
  createEffect(() => {
    const sel = state.selection;
    if (sel?.kind !== 'element') return;
    requestAnimationFrame(() => {
      document.querySelector('.inspector .element-editor')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });
  const imported = () => !!state.dieline;

  const onZip = async () => {
    setZipBusy(true);
    try {
      await doExportZip();
      actions.setStatus('打样 ZIP 已生成：含展开总图（干净/标注）、六面分稿 SVG、双视图预览与清单');
    } catch (err) {
      actions.setStatus(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setZipBusy(false);
    }
  };

  const addKinds: Array<{ kind: ElementKind; icon: string; label: string }> = [
    { kind: 'logo', icon: 'spark', label: '品牌Logo' },
    { kind: 'text', icon: 'file', label: '规格文字' },
    { kind: 'barcode', icon: 'image', label: '条码' },
    { kind: 'mark', icon: 'check', label: '认证标记' },
  ];

  return (
    <aside class="inspector">
      {/* 1. 盒型刀线 */}
      <Section title="盒型刀线 · 六面分面" icon="box">
        <ImportStatus />
        <Show when={!imported()}>
          <label class="select-row">
            <span>盒型预设</span>
            <select
              value={PRESETS.find((p) => p.dims.W === state.dims.W && p.dims.H === state.dims.H && p.dims.D === state.dims.D)?.id ?? ''}
              onChange={(e) => {
                const p = PRESETS.find((x) => x.id === (e.target as HTMLSelectElement).value);
                if (p) actions.updateDims(p.dims);
              }}
            >
              <option value="" disabled>自定义尺寸</option>
              <For each={PRESETS}>{(p) => <option value={p.id}>{p.label}</option>}</For>
            </select>
          </label>
          <div class="num-grid">
            <NumberField label="正面宽 W" value={state.dims.W} unit="mm" min={60} max={400} onChange={(v) => actions.updateDims({ W: v })} />
            <NumberField label="正面高 H" value={state.dims.H} unit="mm" min={60} max={420} onChange={(v) => actions.updateDims({ H: v })} />
            <NumberField label="侧面深 D" value={state.dims.D} unit="mm" min={25} max={200} onChange={(v) => actions.updateDims({ D: v })} />
            <NumberField label="粘口 G" value={state.dims.G} unit="mm" min={8} max={30} onChange={(v) => actions.updateDims({ G: v })} />
          </div>
        </Show>
        <div class="btn-row">
          <ImportButton />
          <SampleButton />
        </div>
        <p class="hint-text">
          导入含刀线（实线）与折线（虚线/命名 crease）的 SVG，自动识别竖横折线并分出
          <b> 正面 / 背面 / 左 / 右 / 顶 / 底 </b>
          六面，按 ①折侧面 → ②围背面 → ③粘襟 → ④防尘襟 → ⑤顶底面 → ⑥插舌 的顺序标注。
        </p>
      </Section>

      {/* 2. 开窗 */}
      <Section title="正面开窗" icon="window" accent="#d23b2a">
        <Show
          when={state.window}
          fallback={
            <div class="empty-box">
              <Icon name="window" size={22} />
              <p>尚未绘制开窗</p>
              <ActionButton variant="primary" onClick={() => {
                const w = Math.round(state.dims.W * 0.53);
                const h = Math.round(state.dims.H * 0.48);
                actions.addWindow({ x: Math.round((state.dims.W - w) / 2), y: Math.round(state.dims.H * 0.22), w, h, r: 12 });
              }}>
                <Icon name="plus" size={14} /> 放置默认开窗
              </ActionButton>
              <span class="hint-text">或切换到「开窗」工具在正面拖出矩形</span>
            </div>
          }
        >
          {(win) => (
            <>
              <div class="num-grid">
                <NumberField label="X" value={win().x} unit="mm" onChange={(v) => actions.updateWindow({ x: v })} />
                <NumberField label="Y" value={win().y} unit="mm" onChange={(v) => actions.updateWindow({ y: v })} />
                <NumberField label="宽" value={win().w} unit="mm" min={10} onChange={(v) => actions.updateWindow({ w: v })} />
                <NumberField label="高" value={win().h} unit="mm" min={10} onChange={(v) => actions.updateWindow({ h: v })} />
              </div>
              <SliderRow
                label="边角圆角半径"
                value={win().r}
                min={0}
                max={Math.min(40, win().w / 2, win().h / 2)}
                step={0.5}
                unit="mm"
                onChange={(v) => actions.updateWindow({ r: v })}
              />
              <div class="btn-row wrap">
                <Toggle label="边缘吸附刀线" checked={state.snapEnabled} onChange={() => actions.toggleSnap()} />
                <Toggle label="跟随按键/Logo" checked={state.product.followKeys} onChange={() => actions.toggleFollowKeys()} />
              </div>
              <Show when={hints().length > 0}>
                <div class="hint-alert">
                  <div class="hint-alert-h">
                    <Icon name="alert" size={15} />
                    <strong>露出不全 · 偏移建议</strong>
                  </div>
                  <For each={hints()}>
                    {(h) => (
                      <div class="hint-item">
                        <span class="hint-arrow">
                          <Icon
                            name={
                              h.dy < -0.5 ? 'arrowUp' : h.dy > 0.5 ? 'arrowDown' : h.dx < -0.5 ? 'arrowLeft' : 'arrowRight'
                            }
                            size={15}
                          />
                        </span>
                        <div class="hint-msg">
                          <p>{h.message}</p>
                          <button type="button" class="link-btn" onClick={() => actions.applyHintShift(h.dx, h.dy)}>
                            应用此偏移（{Math.abs(Math.round(h.dx))}/{Math.abs(Math.round(h.dy))} mm）
                          </button>
                        </div>
                      </div>
                    )}
                  </For>
                  <button type="button" class="btn btn-primary btn-block" onClick={() => {
                    const s = shift();
                    actions.applyHintShift(s.dx, s.dy);
                  }}>
                    <Icon name="check" size={14} /> 一键修正全部关键部位
                  </button>
                </div>
              </Show>
              <Show when={hints().length === 0}>
                <div class="ok-line"><Icon name="check" size={14} /> 按键与 Logo 均完整落入开窗安全区</div>
              </Show>
              <ActionButton variant="danger" class="btn-block" onClick={() => actions.removeWindow()}>
                <Icon name="trash" size={14} /> 删除开窗
              </ActionButton>
            </>
          )}
        </Show>
      </Section>

      {/* 3. 产品陈列 */}
      <Section title="产品入盒 · 视距对齐" icon="eye" accent="#0ea5e9">
        <Segmented
          value={state.product.type}
          onChange={(t) => actions.setProductType(t as 'bottle' | 'can' | 'carton')}
          options={[
            { value: 'bottle', label: '精华瓶' },
            { value: 'can', label: '罐体' },
            { value: 'carton', label: '纸盒' },
          ]}
        />
        <SliderRow
          label="陈列视距"
          value={state.product.viewDistance}
          min={150}
          max={800}
          step={10}
          unit="mm"
          onChange={(v) => actions.updateProduct({ viewDistance: v })}
          format={(v) => `${v}mm · 系数 ${(Math.max(0.8, Math.min(1.5, v / 300))).toFixed(2)}`}
        />
        <SliderRow
          label="产品摆放宽度"
          value={state.product.w}
          min={20}
          max={state.dims.W * 0.95}
          step={0.5}
          unit="mm"
          onChange={(w0) => {
            const ratio = productRatio(state.product.type);
            let w = w0;
            let h = w * ratio;
            const maxH = state.dims.H - 4;
            if (h > maxH) {
              h = maxH;
              w = h / ratio;
            }
            const maxW = state.dims.W - 4;
            if (w > maxW) {
              w = maxW;
              h = w * ratio;
            }
            actions.updateProduct({ w: Math.round(w * 10) / 10, h: Math.round(h * 10) / 10 });
          }}
        />
        <ActionButton variant="primary" class="btn-block" onClick={() => actions.alignProductToWindow()}>
          <Icon name="spark" size={15} /> 按视距缩放并对齐开窗
        </ActionButton>
        <p class="hint-text">
          产品正视图置于盒内层，按键（{PRODUCT_ANCHORS[state.product.type][0].label}）与
          Logo（{PRODUCT_ANCHORS[state.product.type][1].label}）为开窗对位锚点；可直接在展开图中拖动产品。
        </p>
      </Section>

      {/* 4. 版面元素 */}
      <Section title="各面品牌与规格排版" icon="palette" accent="#7c3aed">
        <label class="select-row">
          <span>添加到面</span>
          <select value={addFace()} onChange={(e) => setAddFace((e.target as HTMLSelectElement).value as FaceId)}>
            <For each={MAIN_FACES}>{(f) => <option value={f}>{FACE_NAMES[f]}</option>}</For>
          </select>
        </label>
        <div class="add-grid">
          <For each={addKinds}>
            {(k) => (
              <button type="button" class="add-tile" onClick={() => actions.addElement(k.kind, addFace())}>
                <Icon name={k.icon} size={17} />
                <span>{k.label}</span>
              </button>
            )}
          </For>
        </div>
        <Show when={selectedElement()} fallback={<p class="hint-text">在画布中点击任意 Logo / 文字 / 条码即可选中编辑；元素沿折线自动约束在面内并避让折边。</p>}>
          {(e) => (
            <div class="element-editor">
              <div class="element-editor-h">
                <span class="chip">{faceName(e().face)} · {kindName(e().kind)}</span>
                <button type="button" class="icon-btn danger" onClick={() => actions.removeElement(e().id)} title="删除元素">
                  <Icon name="trash" size={14} />
                </button>
              </div>
              <Show when={e().kind === 'text' || e().kind === 'logo'}>
                <textarea
                  class="text-edit"
                  rows={e().kind === 'text' ? 5 : 1}
                  value={e().text}
                  onInput={(ev) => actions.updateElement(e().id, { text: (ev.target as HTMLTextAreaElement).value })}
                />
              </Show>
              <Show when={e().kind === 'barcode' || e().kind === 'mark'}>
                <input
                  class="text-edit single"
                  value={e().text}
                  onInput={(ev) => actions.updateElement(e().id, { text: (ev.target as HTMLInputElement).value })}
                />
              </Show>
              <SliderRow label="字号 / 规格" value={e().size} min={2.5} max={14} step={0.2} unit="mm" onChange={(v) => actions.updateElement(e().id, { size: v })} />
              <SliderRow label="旋转" value={e().rotate} min={-90} max={90} step={1} unit="°" onChange={(v) => actions.updateElement(e().id, { rotate: v })} />
              <Segmented
                size="sm"
                value={e().colorRole}
                onChange={(v) => actions.updateElement(e().id, { colorRole: v as 'brand' | 'ink' })}
                options={[
                  { value: 'brand', label: '品牌色' },
                  { value: 'ink', label: '正文墨色' },
                ]}
              />
            </div>
          )}
        </Show>
      </Section>

      {/* 5. 配色 */}
      <Section title="配色方案" icon="palette" accent="#16a34a">
        <div class="palette-grid">
          <For each={PALETTES}>
            {(p) => (
              <button
                type="button"
                class={`palette-swatch ${state.paletteId === p.id && !state.customPaper ? 'active' : ''}`}
                onClick={() => actions.setPalette(p.id)}
                title={p.name}
              >
                <span class="swatch-colors">
                  <i style={{ background: p.paper }} />
                  <i style={{ background: p.brand }} />
                  <i style={{ background: p.product.body }} />
                  <i style={{ background: p.product.cap }} />
                </span>
                <span class="swatch-name">{p.name}</span>
              </button>
            )}
          </For>
        </div>
        <div class="color-custom">
          <label>盒面色 <input type="color" value={state.customPaper ?? '#f6f1e7'} onInput={(e) => actions.setCustomPaper((e.target as HTMLInputElement).value)} /></label>
          <label>品牌色 <input type="color" value={state.customBrand ?? '#b3262e'} onInput={(e) => actions.setCustomBrand((e.target as HTMLInputElement).value)} /></label>
          <Show when={state.customPaper || state.customBrand}>
            <button type="button" class="link-btn" onClick={() => actions.setPalette(state.paletteId)}>重置为方案默认</button>
          </Show>
        </div>
        <SliderRow label="预览窗口外压暗强度" value={state.dimOpacity} min={0.2} max={0.8} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => actions.setDimOpacity(v)} />
        <p class="hint-text">换配色时盒面、品牌标识与产品视图颜色同步变化；开窗尺寸与产品对位关系保持不变。</p>
      </Section>

      {/* 6. 导出 */}
      <Section title="导出打样稿" icon="download" accent="#ea580c">
        <button type="button" class="btn btn-primary btn-block btn-lg" disabled={zipBusy()} onClick={onZip}>
          <Icon name="download" size={17} />
          {zipBusy() ? '正在打包…' : '导出打样包 ZIP（六面 SVG + 总图 + 预览）'}
        </button>
        <div class="btn-row">
          <ActionButton onClick={() => doExportFullSvg(true)}><Icon name="file" size={14} /> 标注总图 SVG</ActionButton>
          <ActionButton onClick={() => doExportFullSvg(false)}><Icon name="file" size={14} /> 干净刀线 SVG</ActionButton>
        </div>
        <p class="hint-text">
          ZIP 内包含：展开总图（刀线/折线 + 全部排版）、<b>正面/左/右/背/顶/底</b> 六个独立面稿 SVG（mm 单位，可直接导入 Illustrator / CorelDRAW）、
          正视与 3/4 预览 SVG+PNG、layout-manifest.json 工艺清单。
        </p>
      </Section>
    </aside>
  );
}

function productRatio(type: 'bottle' | 'can' | 'carton'): number {
  return type === 'bottle' ? 320 / 200 : type === 'can' ? 280 / 200 : 300 / 200;
}
