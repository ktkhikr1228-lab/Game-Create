import { GEN_VERSION, GEN_VERSION_MIN, WORLD_SIZES, generateWorld } from "../world/generator";
import type { TileEdits } from "../world/tileStore";
import type { WorldState } from "../world/types";

const PREFIX = "smelteria_";
const SAVE_KEY = `${PREFIX}save_v01`;

/**
 * 大の世界のセーブ。全マスは localStorage（約5MB）に入らないので、
 * 「シード＋生成後に変わったマス」だけを保存し、読むときに同じシードから作り直して差分を当てる。
 */
interface DiffSave {
  format: "diff";
  genVersion: number;
  edits: TileEdits;
  state: Omit<WorldState, "tiles" | "surfaceY" | "biomes">;
}

const isLarge = (w: { width: number; height: number }) => w.width * w.height > WORLD_SIZES.small.width * WORLD_SIZES.small.height * 4;

/** @returns 保存できたら true */
export function saveWorld(state: WorldState): boolean {
  try {
    if (isLarge(state)) {
      const { tiles, surfaceY: _s, biomes: _b, ...rest } = state;
      const save: DiffSave = { format: "diff", genVersion: state.genVersion ?? GEN_VERSION, edits: tiles.exportEdits(), state: rest };
      localStorage.setItem(SAVE_KEY, JSON.stringify(save));
    } else {
      localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    }
    return true;
  } catch {
    // 容量制限・プライベートモードなど
    return false;
  }
}

export function loadWorld(): WorldState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw) as WorldState | DiffSave;
    if (!("format" in data)) return data;
    // 生成の版が違うと地形が変わり、差分を当てると壊れるので読まない
    if (data.genVersion < GEN_VERSION_MIN || data.genVersion > GEN_VERSION) return null;
    const { state, edits } = data;
    const base = generateWorld(state.seed, state.width, state.height, data.genVersion);
    base.tiles.applyEdits(edits);
    return { ...base, ...state, genVersion: data.genVersion };
  } catch {
    return null;
  }
}

export function hasSavedWorld(): boolean {
  try {
    return localStorage.getItem(SAVE_KEY) !== null;
  } catch {
    return false;
  }
}
