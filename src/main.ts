import { AppRoot } from './components/app-root';
import { BodyCards } from './components/body-cards';
import { CoverageHeatmap } from './components/coverage-heatmap';
import { DetailModal } from './components/detail-modal';
import { LevelCompare } from './components/level-compare';
import { PoseGrid } from './components/pose-grid';
import { RackSelector } from './components/rack-selector';
import { ReportComposer } from './components/report-composer';
import { ScaleStrip } from './components/scale-strip';
import { store } from './state/store';

const components: Array<[string, CustomElementConstructor]> = [
  ['app-root', AppRoot],
  ['body-cards', BodyCards],
  ['rack-selector', RackSelector],
  ['scale-strip', ScaleStrip],
  ['pose-grid', PoseGrid],
  ['level-compare', LevelCompare],
  ['coverage-heatmap', CoverageHeatmap],
  ['report-composer', ReportComposer],
  ['detail-modal', DetailModal],
];

for (const [name, ctor] of components) {
  if (!customElements.get(name)) customElements.define(name, ctor);
}

// 调试/自动化测试钩子(只读用途)
if (typeof window !== 'undefined') {
  (window as unknown as { __store: unknown }).__store = store;
}
