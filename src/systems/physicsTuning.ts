/**
 * デバッグ画面の「移動の調整」：PHYSICS の値をその場で変えて試すための仕組み。
 * 変えた値はこのブラウザにだけ保存され、次に開いたときも使われる。
 * 決まったら「値をコピー」で JSON を書き出し、src/data/physics.ts に戻す。
 */
import { PHYSICS, PHYSICS_DEFAULTS } from "../data/physics";

const KEY = "smelteria_physics_tuning";

export type TuneKey = keyof typeof PHYSICS;

export interface TuneDef {
  key: TuneKey;
  label: string;
  min: number;
  max: number;
  step: number;
  /** 表示用：ブロック/秒などに直す */
  hint?: (v: number) => string;
}

const perBlock = (v: number) => `${(v / PHYSICS.TILE_SIZE).toFixed(1)}ブロック/秒`;

export const TUNE_DEFS: readonly TuneDef[] = [
  { key: "WALK_SPEED", label: "歩きの速さ", min: 60, max: 300, step: 5, hint: perBlock },
  { key: "RUN_SPEED", label: "走りの速さ", min: 100, max: 450, step: 5, hint: perBlock },
  { key: "GROUND_ACCEL", label: "地上の加速（大きいほどキビキビ止まる）", min: 4, max: 40, step: 1 },
  { key: "AIR_ACCEL", label: "空中の加速", min: 2, max: 30, step: 1 },
  { key: "JUMP_VEL", label: "ジャンプの初速（マイナスが上）", min: -650, max: -250, step: 5, hint: (v) => `高さ約${((v * v) / (2 * PHYSICS.GRAVITY) / PHYSICS.TILE_SIZE).toFixed(1)}ブロック` },
  { key: "GRAVITY", label: "重力", min: 400, max: 2000, step: 10 },
  { key: "MAX_FALL_SPEED", label: "最高落下速度", min: 200, max: 1000, step: 10, hint: perBlock },
  { key: "MAX_SP", label: "スタミナの最大値", min: 50, max: 300, step: 5, hint: (v) => `走れる時間 約${(v / PHYSICS.RUN_SP_DRAIN).toFixed(1)}秒` },
  { key: "RUN_SP_DRAIN", label: "走りのスタミナ消費/秒", min: 5, max: 60, step: 1 },
  { key: "SP_REGEN_RATE", label: "スタミナ回復/秒", min: 5, max: 120, step: 1 },
  { key: "DASH_SPEED", label: "ダッシュの速さ", min: 200, max: 800, step: 5, hint: perBlock },
  { key: "DASH_SP_COST", label: "ダッシュのスタミナ消費", min: 0, max: 120, step: 1 },
];

function setValue(key: TuneKey, v: number): void {
  (PHYSICS as Record<string, unknown>)[key] = v;
}

/** 保存してある調整値を PHYSICS に当てる（起動時に1回） */
export function applySavedTuning(): void {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return;
    const saved = JSON.parse(raw) as Record<string, number>;
    for (const def of TUNE_DEFS) {
      const v = saved[def.key];
      if (typeof v === "number" && Number.isFinite(v)) setValue(def.key, v);
    }
  } catch {
    /* 保存領域が使えないときは既定値のまま */
  }
}

function persist(): void {
  try {
    const out: Record<string, number> = {};
    for (const def of TUNE_DEFS) {
      const v = PHYSICS[def.key] as number;
      if (v !== PHYSICS_DEFAULTS[def.key]) out[def.key] = v;
    }
    if (Object.keys(out).length) localStorage.setItem(KEY, JSON.stringify(out));
    else localStorage.removeItem(KEY);
  } catch {
    /* 無視 */
  }
}

export function setTuning(key: TuneKey, v: number): void {
  setValue(key, v);
  persist();
}

export function resetTuning(): void {
  for (const def of TUNE_DEFS) setValue(def.key, PHYSICS_DEFAULTS[def.key] as number);
  persist();
}

/** いまの値を physics.ts に貼れる形の JSON にする（既定値から変えたものに印） */
export function tuningJson(): string {
  const out: Record<string, number> = {};
  for (const def of TUNE_DEFS) out[def.key] = PHYSICS[def.key] as number;
  return JSON.stringify(out, null, 2);
}
