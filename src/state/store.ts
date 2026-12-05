import type { FitResult, LevelCoverage, PoseKind, Rack } from '../domain/types';
import { generateBodyTypes } from '../domain/body-types';
import { RACK_PRESETS } from '../domain/rack';
import { computeAllFits, computeCoverage } from '../domain/fit';

export interface AppState {
  bodies: ReturnType<typeof generateBodyTypes>;
  racks: Rack[];
  selectedRackId: string;
  selectedPose: PoseKind;
  /** 滑块当前档位 */
  selectedLevel: number;
  fitMatrix: FitResult[][];
  coverage: LevelCoverage[];
  /** 已绘制完成的缩略图数量(驱动网格逐步填满) */
  drawnCount: number;
  /** 是否正在批量生成 */
  generating: boolean;
  /** 详情弹窗打开的定位:体型 + 姿态 */
  detail: { bodyIndex: number; pose: PoseKind } | null;
}

type Listener = (state: AppState) => void;

/**
 * 极简响应式 store:不可变更新 + 订阅。
 * 所有 Web Component 订阅同一份状态,事件通过 dispatch 派发。
 */
export class Store {
  private state: AppState;
  private listeners = new Set<Listener>();

  constructor() {
    const bodies = generateBodyTypes();
    const rack = RACK_PRESETS[0];
    this.state = {
      bodies,
      racks: [...RACK_PRESETS],
      selectedRackId: rack.id,
      selectedPose: 'standing',
      selectedLevel: Math.floor(rack.holeCount / 2),
      fitMatrix: computeAllFits(bodies, rack),
      coverage: computeCoverage(bodies, rack),
      drawnCount: 0,
      generating: false,
      detail: null,
    };
  }

  get snapshot(): Readonly<AppState> {
    return this.state;
  }

  get selectedRack(): Rack {
    return this.state.racks.find((r) => r.id === this.state.selectedRackId) ?? this.state.racks[0];
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** 局部更新并通知所有订阅者 */
  update(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) listener(this.state);
  }

  selectRack(rackId: string): void {
    const rack = this.state.racks.find((r) => r.id === rackId);
    if (!rack || rackId === this.state.selectedRackId) return;
    this.update({
      selectedRackId: rackId,
      selectedLevel: Math.min(this.state.selectedLevel, rack.holeCount - 1),
      fitMatrix: computeAllFits(this.state.bodies, rack),
      coverage: computeCoverage(this.state.bodies, rack),
      drawnCount: 0,
      generating: false,
      detail: null,
    });
  }

  setLevel(level: number): void {
    if (level === this.state.selectedLevel) return;
    const rack = this.selectedRack;
    this.update({
      selectedLevel: Math.max(0, Math.min(rack.holeCount - 1, level)),
    });
  }

  setPose(pose: PoseKind): void {
    if (pose === this.state.selectedPose) return;
    this.update({ selectedPose: pose, drawnCount: 0, generating: false });
  }

  setGenerating(generating: boolean): void {
    if (generating === this.state.generating) return;
    this.update({ generating });
  }

  setDrawnCount(drawnCount: number): void {
    if (drawnCount === this.state.drawnCount) return;
    this.update({ drawnCount });
  }

  openDetail(bodyIndex: number, pose: PoseKind): void {
    this.update({ detail: { bodyIndex, pose } });
  }

  closeDetail(): void {
    if (this.state.detail === null) return;
    this.update({ detail: null });
  }
}

/** 应用级单例 */
export const store = new Store();
