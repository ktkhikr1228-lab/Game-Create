import type { WorldState } from "../world/types";

const PREFIX = "smelteria_";
const SAVE_KEY = `${PREFIX}save_v01`;

export function saveWorld(state: WorldState): void {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  } catch {
    // 容量制限・プライベートモード時は無視
  }
}

export function loadWorld(): WorldState | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as WorldState;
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
