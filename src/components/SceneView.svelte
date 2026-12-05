<script lang="ts">
  import { onMount, onDestroy } from 'svelte';
  import { BridgeScene } from '../engine/BridgeScene';
  import {
    project, simResult, selectedId, viewTab, placementModelId,
    heatVisible, glareVisible, bridgeGhost, cameraRequest, focusRequest,
    addLampFromHit, selectLamp, updateLamp, pushToast, dragging
  } from '../lib/store';

  let canvasEl: HTMLCanvasElement;
  let labelLayer: HTMLDivElement;
  let scene: BridgeScene | null = null;
  let raf = 0;
  let dragOver = false;
  const labelEls = new Map<string, HTMLDivElement>();
  const unsubs: Array<() => void> = [];

  function onDrop(e: DragEvent) {
    e.preventDefault();
    dragOver = false;
    if (!scene) return;
    const modelId =
      e.dataTransfer?.getData('application/x-lamp-model') ||
      e.dataTransfer?.getData('text/plain') ||
      '';
    if (!modelId) return;
    const hit = scene.pickSurfaceAt(e.clientX, e.clientY);
    if (hit) {
      addLampFromHit(modelId, hit);
    } else {
      pushToast('warn', '未命中安装面：请把灯具拖到桥体底面或桥墩 / 盖梁表面');
    }
  }

  function onDragOver(e: DragEvent) {
    e.preventDefault();
    dragOver = true;
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  }

  function onDragLeave(e: DragEvent) {
    // 离开容器（含进入子元素抖动）时简单判定
    if (e.relatedTarget === null) dragOver = false;
  }

  function onWindowKey(e: KeyboardEvent) {
    if (e.key === 'Escape') placementModelId.set(null);
  }

  onMount(() => {
    if (!canvasEl) return;
    scene = new BridgeScene(canvasEl, {
      onSelect: (id) => selectLamp(id),
      onPatch: (id, patch) => updateLamp(id, patch),
      onPlace: (modelId, hit) => addLampFromHit(modelId, hit),
      onPlaceMiss: () => pushToast('warn', '请点击桥体底面或桥墩 / 盖梁表面放置灯具'),
      onDragChange: (d) => dragging.set(d)
    });
    (window as unknown as { __bridgeScene?: BridgeScene }).__bridgeScene = scene;

    unsubs.push(project.subscribe((p) => scene?.sync(p)));
    unsubs.push(simResult.subscribe((r) => { if (r) scene?.applySim(r); }));
    unsubs.push(selectedId.subscribe((id) => scene?.setSelected(id)));
    unsubs.push(viewTab.subscribe((t) => scene?.setEditMode(t === 'edit')));
    unsubs.push(placementModelId.subscribe((m) => scene?.setPlacementModel(m)));
    unsubs.push(heatVisible.subscribe((v) => scene?.setHeatVisible(v)));
    unsubs.push(glareVisible.subscribe((v) => scene?.setGlareVisible(v)));
    unsubs.push(bridgeGhost.subscribe((v) => scene?.setBridgeGhost(v)));
    unsubs.push(cameraRequest.subscribe((r) => { if (r) scene?.setCameraPreset(r.preset); }));
    unsubs.push(focusRequest.subscribe((f) => { if (f) scene?.focusOn(f.x, f.z); }));

    window.addEventListener('keydown', onWindowKey);

    const tick = () => {
      if (scene && labelLayer) {
        const labels = scene.projectLabels();
        const seen = new Set<string>();
        for (const l of labels) {
          seen.add(l.id);
          let el = labelEls.get(l.id);
          if (!el) {
            el = document.createElement('div');
            el.className = 'lamp-label';
            labelLayer.appendChild(el);
            labelEls.set(l.id, el);
          }
          if (el.textContent !== l.code) el.textContent = l.code;
          el.style.transform = `translate(${l.x.toFixed(1)}px, ${l.y.toFixed(1)}px) translate(-50%, -110%)`;
          el.style.display = l.visible ? '' : 'none';
          el.classList.toggle('selected', l.selected);
          el.classList.toggle('pier', l.mount === 'pier');
        }
        for (const [id, el] of labelEls) {
          if (!seen.has(id)) el.style.display = 'none';
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  });

  onDestroy(() => {
    cancelAnimationFrame(raf);
    window.removeEventListener('keydown', onWindowKey);
    unsubs.forEach((u) => u());
    scene?.dispose();
    scene = null;
    labelEls.clear();
  });
</script>

<div
  class="scene-wrap"
  class:dragging-over={dragOver}
  role="application"
  aria-label="桥下照明三维编辑视口"
  on:dragover={onDragOver}
  on:dragleave={onDragLeave}
  on:drop={onDrop}
>
  <canvas bind:this={canvasEl} class="gl-canvas"></canvas>
  <div bind:this={labelLayer} class="label-layer"></div>
  <div class="drop-hint">松开鼠标，把灯具安装到桥底 / 桥墩表面</div>
</div>
