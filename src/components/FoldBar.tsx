import { For, Show } from 'solid-js';
import { actions, state } from '../store';
import { Icon } from './controls';

const STEPS = [
  { n: 1, title: '折左右侧面', desc: '沿正面两侧竖折线，左右侧面折起 90°' },
  { n: 2, title: '折背面围筒', desc: '折出背面，四个侧面围成筒状' },
  { n: 3, title: '粘合粘口襟', desc: '粘口襟涂胶，与左侧面外缘压合' },
  { n: 4, title: '折防尘襟', desc: '侧面与背面的上下防尘襟向内折' },
  { n: 5, title: '折顶底面', desc: '沿正面上下折线折合顶面与底面' },
  { n: 6, title: '插舌封口', desc: '顶底插舌沿舌线弯折插入盒内' },
];

export default function FoldBar() {
  const active = () => STEPS.find((s) => s.n === state.foldStep);
  return (
    <footer class="foldbar">
      <div class="foldbar-label">
        <Icon name="layers" size={16} />
        <span>折叠顺序</span>
      </div>
      <ol class="fold-steps">
        <For each={STEPS}>
          {(s, i) => (
            <li class="fold-step-wrap">
              <button
                type="button"
                classList={{ active: state.foldStep === s.n, done: state.foldStep != null && s.n < state.foldStep }}
                onClick={() => actions.setFoldStep(s.n)}
                title={s.desc}
              >
                <span class="fold-num">{s.n}</span>
                <span class="fold-title">{s.title}</span>
              </button>
              <Show when={i() < STEPS.length - 1}>
                <span class="fold-arrow">›</span>
              </Show>
            </li>
          )}
        </For>
      </ol>
      <div class="foldbar-side">
        <Show when={active()} fallback={
          <span class="fold-hint">点击步骤可在展开图中高亮对应折线</span>
        }>
          <span class="fold-active-desc">
            <b>第 {active()!.n} 步 · {active()!.title}</b>
            <em>{active()!.desc}</em>
          </span>
        </Show>
        <span class="link-state"><span class="sync-pulse" />展开 ⇄ 预览 联动</span>
      </div>
    </footer>
  );
}
