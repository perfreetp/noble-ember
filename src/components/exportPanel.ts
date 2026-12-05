/** 导出面板(功能8):按镜头分层导出 SVG,文字块与引线各成一组 */

import { store } from '../model/store';
import { exportShotSVG, exportAllShots, downloadText } from '../export/exporter';

export class IaExportPanel extends HTMLElement {
  connectedCallback(): void {
    this.innerHTML = `
      <button id="exp-current">导出当前镜头</button>
      <button id="exp-all">导出全部镜头</button>
    `;
    this.querySelector<HTMLButtonElement>('#exp-current')!.onclick = () => {
      const shot = store.activeShot;
      if (!shot) return;
      const svg = exportShotSVG(store, shot, store.cameraT);
      downloadText(`${shot.name}_标注_t${store.cameraT.toFixed(2)}.svg`, svg);
    };
    this.querySelector<HTMLButtonElement>('#exp-all')!.onclick = () => {
      for (const f of exportAllShots(store)) downloadText(f.name, f.svg);
    };
  }
}

customElements.define('ia-export-panel', IaExportPanel);
