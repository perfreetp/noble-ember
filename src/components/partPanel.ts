/** 右侧面板:部件注册表(改名全镜头同步)、音位说明编辑 */

import { store } from '../model/store';

export class IaPartPanel extends HTMLElement {
  connectedCallback(): void {
    store.onChange(() => this.render());
    this.render();
  }

  private render(): void {
    const shot = store.activeShot;
    this.innerHTML = `
      <h3>部件注册表</h3>
      <p class="hint">改名后所有引用该部件的镜头同步更新</p>
      <ul class="part-list">
        ${[...store.parts.values()].map(p => `
          <li class="${p.id === store.selectedPartDefId ? 'active' : ''}" data-id="${p.id}">
            <span class="swatch" style="background:${p.color}"></span>
            <input class="name" value="${p.name}" data-name="${p.id}" />
            <input class="dims" value="${p.dims}" data-dims="${p.id}" placeholder="尺寸说明" />
          </li>`).join('')}
      </ul>
      <button id="add-part">+ 新部件</button>
      ${shot ? `
        <h3>音位说明</h3>
        <div class="pitch-form">
          <input id="p-str" type="number" min="1" max="6" value="1" title="弦位" />
          <input id="p-deg" placeholder="音位 如 1(do)" />
          <input id="p-text" placeholder="说明 如 内弦空弦" />
          <button id="add-pitch">添加</button>
        </div>
        <ul class="pitch-list">
          ${[...shot.pitchNotes].sort((a, b) => a.stringIndex - b.stringIndex).map(n => `
            <li>${n.stringIndex}弦 ${n.degree} ${n.text}
              <button class="del" data-pdel="${n.id}">×</button></li>`).join('')}
        </ul>
        <h3>音位字号</h3>
        <div class="pitch-form">
          <input id="p-font" type="range" min="8" max="32" value="${store.pitchFontBase}" />
          <span>${store.pitchFontBase}px(随缩放联动)</span>
        </div>` : ''}
    `;

    this.querySelectorAll('.part-list li').forEach(li => {
      li.addEventListener('click', e => {
        if ((e.target as HTMLElement).tagName === 'INPUT') return;
        store.selectedPartDefId = (li as HTMLElement).dataset.id!;
        store.emit();
      });
    });

    // 改名/改尺寸 → 全镜头同步(功能7)
    this.querySelectorAll<HTMLInputElement>('[data-name]').forEach(inp => {
      inp.onchange = () => store.renamePart(inp.dataset.name!, inp.value);
    });
    this.querySelectorAll<HTMLInputElement>('[data-dims]').forEach(inp => {
      inp.onchange = () => {
        const def = store.parts.get(inp.dataset.dims!);
        if (def) store.renamePart(def.id, def.name, inp.value);
      };
    });

    this.querySelector<HTMLButtonElement>('#add-part')!.onclick = () => {
      const name = prompt('部件名称:');
      if (!name) return;
      const colors = ['#e05d5d', '#5da9e0', '#8fd05d', '#e0c95d', '#b45de0', '#5de0c2'];
      const def = store.addPartDef(name, '', colors[store.parts.size % colors.length]);
      store.selectedPartDefId = def.id;
      store.emit();
    };

    this.querySelector<HTMLButtonElement>('#add-pitch')!.onclick = () => {
      if (!shot) return;
      const str = Number(this.querySelector<HTMLInputElement>('#p-str')!.value) || 1;
      const deg = this.querySelector<HTMLInputElement>('#p-deg')!.value.trim();
      const text = this.querySelector<HTMLInputElement>('#p-text')!.value.trim();
      if (deg) store.addPitchNote(shot, str, deg, text);
    };
    this.querySelectorAll<HTMLButtonElement>('[data-pdel]').forEach(btn => {
      btn.onclick = () => {
        if (!shot) return;
        shot.pitchNotes = shot.pitchNotes.filter(n => n.id !== btn.dataset.pdel);
        store.layoutPitchColumn(shot);
        store.emit();
      };
    });
    this.querySelector<HTMLInputElement>('#p-font')!.oninput = e => {
      store.pitchFontBase = Number((e.target as HTMLInputElement).value);
      if (shot) store.layoutPitchColumn(shot);
      store.emit();
    };
  }
}

customElements.define('ia-part-panel', IaPartPanel);
