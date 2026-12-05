// <scene-view>：挂载 three.js SceneManager，承载视角工具条、褶皱告警横幅、罗盘、照片对照卡。
import { WC, define } from './base';
import { SceneManager } from '../three/SceneManager';
import { sceneBridge } from '../three/bridge';
import { rigStore, analysisStore } from '../core/store';
import { PHOTOS } from '../core/site-data';
import { setActivePhoto, shiftZ2South, goStep } from '../core/workflow';

class SceneView extends WC {
  private manager: SceneManager | null = null;

  protected template(): string {
    return `
      <div class="scene-host" id="scene-host"></div>
      <div class="hud hud-tl">
        <div class="fold-banner" id="fold-banner"></div>
      </div>
      <div class="hud hud-tr">
        <button class="view-btn" data-act="view-persp" title="透视总览">◈ 透视</button>
        <button class="view-btn" data-act="view-top" title="俯视布置">▦ 俯视</button>
        <button class="view-btn" data-act="view-photo" title="切到 PH-03 拍摄方位">◎ 照片方位</button>
      </div>
      <div class="hud hud-bl">
        <div class="hud-chip" id="hint-chip">拖拽黄色手柄移动支撑点 · 蓝色箭头调杆顶高度 · 左键旋转 / 滚轮缩放 / 右键平移</div>
      </div>
      <div class="hud hud-br">
        <div class="hud-chip"><span class="dot-live"></span><span id="hud-status">three.js + manifold 场景</span></div>
        <div class="compass-hud"><span class="cn">N</span><div class="needle" id="compass-needle"></div></div>
      </div>
      <div class="scene-loading" id="scene-loading">
        <div class="big-spinner"></div>
        <div>正在初始化 three.js 场景与 manifold-3d 几何内核…</div>
      </div>
      <photo-inspector></photo-inspector>
    `;
  }

  protected afterBuild(): void {
    const host = this.q<HTMLDivElement>('#scene-host')!;
    this.manager = new SceneManager(host);
    sceneBridge.manager = this.manager;
    this.manager.setCompassNeedle(this.q<HTMLElement>('#compass-needle'));
    this.manager.sync(rigStore.state);
    requestAnimationFrame(() => {
      const loading = this.q<HTMLElement>('#scene-loading');
      if (loading) loading.remove();
    });
  }

  protected refresh(): void {
    const s = rigStore.state;
    for (const mode of ['persp', 'top', 'photo'] as const) {
      const btn = this.q<HTMLButtonElement>(`[data-act="view-${mode}"]`);
      btn?.classList.toggle('active', s.cameraView === mode);
    }
    const hint = this.q<HTMLElement>('#hint-chip');
    if (hint) hint.style.display = s.activePhotoId ? 'none' : '';
    this.renderBanner();
    const status = this.q<HTMLElement>('#hud-status');
    if (status && analysisStore.computing) status.textContent = 'manifold 布尔计算中…';
    else if (status && analysisStore.result) status.textContent = `分析完成 · ${analysisStore.result.computeMs}ms · ${s.layers.filter((l) => l.enabled).length} 层网面`;
  }

  private renderBanner() {
    const banner = this.q<HTMLElement>('#fold-banner');
    if (!banner) return;
    const r = analysisStore.result;
    const sh = r?.folds.find((f) => f.vegId === 'SH-07');
    const shifted = rigStore.state.supports.find((p) => p.id === 'Z2')!.z > -3.8 + 0.01;
    const foldCount = r?.headline.foldCount ?? 0;

    if (sh && sh.status === 'fold') {
      banner.className = 'fold-banner';
      banner.innerHTML = `
        <div class="fb-title">⚠ 遮挡复核：东北角灌木顶起网面褶</div>
        <div class="fb-body">SH-07 荆条丛冠顶侵入设计网面 <b style="color:#ffb3a4">${sh.penetrationM.toFixed(2)} m</b>，
          褶脊幅约 ${sh.ridgeAmpM.toFixed(2)} m。对应勘察照片 <b>PH-03（方位 018°）</b> 可核对同一褶位。</div>
        <div class="fb-actions">
          <button class="btn sm amber" data-act="banner-photo">📷 翻 PH-03 方位对照</button>
          <button class="btn sm danger" data-act="banner-shift">↘ Z2 南移 0.6 m</button>
        </div>`;
    } else if (shifted && !foldCount) {
      banner.className = 'fold-banner resolved';
      banner.innerHTML = `
        <div class="fb-title">✓ 规定调整生效：SH-07 褶痕消除</div>
        <div class="fb-body">Z2 南移 0.60 m 后冠顶退出网片覆盖区，全场褶皱 0 处；
          网-植被压实重叠体积 ${(r?.headline.totalCompactionVolumeM3 ?? 0).toFixed(3)} m³，
          综合遮光率 ${((r?.headline.finalShadeRate ?? 0) * 100).toFixed(1)}%。可继续加挂加密层补缝。</div>
        <div class="fb-actions">
          <button class="btn sm primary" data-act="banner-layers">▤ 去加密层补缝</button>
          <button class="btn sm" data-act="banner-plan">📐 生成布置图</button>
        </div>`;
    } else if (foldCount > 0) {
      const f = r!.folds.filter((x) => x.status === 'fold')[0];
      banner.className = 'fold-banner';
      banner.innerHTML = `
        <div class="fb-title">⚠ 检测到 ${foldCount} 处网面顶褶</div>
        <div class="fb-body">${f.vegId} ${f.vegName} 顶托 ${f.penetrationM.toFixed(2)} m。</div>
        <div class="fb-actions"><button class="btn sm amber" data-act="banner-layers">查看分析</button></div>`;
    } else {
      banner.className = 'fold-banner resolved';
      banner.innerHTML = `
        <div class="fb-title">● 场景已按当前工况重建</div>
        <div class="fb-body">当前 H=${rigStore.state.heightM.toFixed(1)}m、朝向 ${rigStore.state.yawDeg}°、
          ${rigStore.state.layers.filter((l) => l.enabled).length} 层网面；遮挡关系实时更新。</div>`;
    }
  }

  protected action(act: string) {
    switch (act) {
      case 'view-persp':
        rigStore.patch({ cameraView: 'persp' });
        this.manager?.setCameraView('persp', null);
        break;
      case 'view-top':
        rigStore.patch({ cameraView: 'top' });
        this.manager?.setCameraView('top', null);
        break;
      case 'view-photo':
        setActivePhoto(rigStore.state.activePhotoId ?? 'PH-03');
        break;
      case 'banner-photo':
        setActivePhoto('PH-03');
        goStep(4);
        break;
      case 'banner-shift':
        shiftZ2South();
        break;
      case 'banner-layers':
        goStep(6);
        document.querySelector('layers-panel')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        break;
      case 'banner-plan':
        import('../core/workflow').then((w) => w.openPlan());
        goStep(7);
        break;
    }
  }
}

class PhotoInspector extends WC {
  protected template(): string {
    return `
      <div class="pi-card">
        <div class="pi-head">
          <b id="pi-title"></b>
          <button class="btn sm ghost" data-act="pi-close" title="关闭">✕</button>
        </div>
        <img class="pi-img" id="pi-img" alt="现地勘察照片" />
        <div class="pi-body">
          <div class="pi-meta" id="pi-meta"></div>
          <div id="pi-caption"></div>
        </div>
        <div class="pi-actions">
          <button class="btn sm primary" data-act="pi-focus">◎ 在三维场景中对照此方位</button>
        </div>
      </div>`;
  }

  protected refresh(): void {
    const id = rigStore.state.activePhotoId;
    if (!id) { this.classList.add('hidden'); return; }
    const ph = PHOTOS.find((p) => p.id === id);
    if (!ph) { this.classList.add('hidden'); return; }
    this.classList.remove('hidden');
    this.q<HTMLElement>('#pi-title')!.textContent = `${ph.id} · ${ph.title}`;
    const img = this.q<HTMLImageElement>('#pi-img')!;
    if (img.dataset.id !== ph.id) { img.src = ph.file; img.dataset.id = ph.id; }
    this.q<HTMLElement>('#pi-meta')!.innerHTML = `
      <b>拍摄方位</b><span>${ph.azDeg}°（自正北顺时针）${ph.key ? ' · ★关键对照' : ''}</span>
      <b>机位高度</b><span>${ph.station.eyeHeight} m（站位 X ${ph.station.x} / Z ${ph.station.z}）</span>
      <b>拍摄时间</b><span>${ph.time}</span>
      <b>光照条件</b><span>${ph.lighting}</span>`;
    this.q<HTMLElement>('#pi-caption')!.textContent = ph.caption;
  }

  protected action(act: string) {
    const id = rigStore.state.activePhotoId;
    if (act === 'pi-close') {
      rigStore.patch({ activePhotoId: null, cameraView: 'persp' });
      sceneBridge.manager?.setCameraView('persp', null);
    } else if (act === 'pi-focus' && id) {
      sceneBridge.manager?.focusPhoto(id);
      rigStore.patch({ cameraView: 'photo' });
    }
  }
}

define('scene-view', SceneView);
define('photo-inspector', PhotoInspector);
