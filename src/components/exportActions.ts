import { state } from '../store';
import { getPalette } from '../model/palettes';
import { buildParametricDieline } from '../model/dieline';
import { buildFullDielineSvg, downloadSvg, exportProofZip, exportPreviewPng } from '../lib/exporter';

export function currentModel() {
  return state.dieline ?? buildParametricDieline(state.dims);
}

export function currentPalette() {
  return getPalette(state.paletteId, state.customPaper, state.customBrand);
}

export async function doExportFullSvg(annotated: boolean) {
  const model = currentModel();
  const p = currentPalette();
  const svg = buildFullDielineSvg(state, model, p, annotated);
  downloadSvg(annotated ? 'dieline-full-annotated.svg' : 'dieline-full-clean.svg', svg);
}

export async function doExportZip() {
  const model = currentModel();
  const p = currentPalette();
  await exportProofZip(state, model, p);
}

export async function doExportPreviewPng(mode: 'front' | 'three') {
  await exportPreviewPng(state, currentPalette(), mode);
}
