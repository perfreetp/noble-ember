/** 左侧面板:镜头列表、帧画面导入、推拉关键点列表 */

import { store } from '../model/store';

export class IaShotList extends HTMLElement {
  connectedCallback(): void {
    store.onChange(() => this.render());
    this.render();
  }

  private render(): void {
    const active = store.activeShot;
    this.innerHTML = `
      <h3>镜头</h3>
      <ul class="shot-list">
        ${store.shots.map(s => `
          <li class="${s.id === store.activeShotId ? 'active' : ''}" data-id="${s.id}">
            ${s.name}
            <span class="meta">${s.annotations.length} 标注 / ${s.camera.length} 关键点</span>
          </li>`).join('')}
      </ul>
      <button id="add-shot">+ 新建镜头</button>
      <button id="import-frame" ${active ? '' : 'disabled'}>导入帧画面…</button>
      <input type="file" id="frame-file" accept="image/*" hidden />
      ${active ? `
        <h3>推拉关键点</h3>
        <ul class="kf-list">
          ${active.camera.map(k => `
            <li>t=${k.t.toFixed(2)}　×${k.zoom.toFixed(2)}　(${k.center.x.toFixed(0)}, ${k.center.y.toFixed(0)})</li>`).join('')}
        </ul>
        <h3>当前镜头标注</h3>
        <ul class="ann-list">
          ${active.annotations.map(a => {
            const def = store.parts.get(a.partId);
            return `<li data-ann="${a.id}">
              ${def?.name ?? '?'} ${a.manual ? '<em>手动</em>' : '<em>自动</em>'}
              ${a.displacedFrom ? '<em class="disp">已让位</em>' : ''}
              <button class="del" data-del="${a.id}">×</button>
            </li>`;
          }).join('')}
        </ul>` : ''}
    `;

    this.querySelectorAll('.shot-list li').forEach(li => {
      li.addEventListener('click', () => {
        store.activeShotId = (li as HTMLElement).dataset.id!;
        store.cameraT = 0;
        store.emit();
      });
    });

    this.querySelector<HTMLButtonElement>('#add-shot')!.onclick = () => {
      const name = prompt('镜头名称:', `镜头${String(store.shots.length + 1).padStart(2, '0')}`);
      if (name) store.createShot(name);
    };

    const fileInput = this.querySelector<HTMLInputElement>('#frame-file')!;
    this.querySelector<HTMLButtonElement>('#import-frame')!.onclick = () => fileInput.click();
    fileInput.onchange = () => {
      const file = fileInput.files?.[0];
      const shot = store.activeShot;
      if (!file || !shot) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => store.setFrameImage(shot, reader.result as string, img.width, img.height);
        img.src = reader.result as string;
      };
      reader.readAsDataURL(file);
    };

    this.querySelectorAll<HTMLButtonElement>('[data-del]').forEach(btn => {
      btn.onclick = e => {
        e.stopPropagation();
        const shot = store.activeShot;
        if (shot) store.removeAnnotation(shot, btn.dataset.del!);
      };
    });
  }
}

customElements.define('ia-shot-list', IaShotList);
