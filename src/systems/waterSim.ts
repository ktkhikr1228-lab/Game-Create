import { PHYSICS } from "../data/physics";
import type { WorldState } from "../world/types";

const MIN_WATER = 0.025;
const FALL_SPACE_EPS = 0.001;
const LATERAL_DIFF_EPS = 0.015;
const LATERAL_SHARE = 0.42;

/** 水を動かす範囲（ブロック、両端を含む） */
export interface WaterArea {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

/**
 * 連続水シミュレーション（prototype/terraria-world-prototype.html の stepContinuousLiquid 準拠）
 * 下から上へ走査し、1) 真下への落下、2) 左右への均等化を行う。
 * @param area 動かす範囲。省くと世界全体（大の世界では主人公のまわりだけを渡す）
 * @returns 水量に変化があった場合 true
 */
export function stepWaterSimulation(state: WorldState, parity: number, area?: WaterArea): boolean {
  const { width, height, tiles } = state;
  const flowRate = PHYSICS.WATER_FLOW_RATE;
  const fallMax = flowRate * 1.6;

  const scanRight = (parity & 1) === 1;
  const x0 = Math.max(0, area?.x0 ?? 0);
  const x1 = Math.min(width - 1, area?.x1 ?? width - 1);
  const y0 = Math.max(0, area?.y0 ?? 0);
  const y1 = Math.min(height - 2, area?.y1 ?? height - 2);
  const cs = scanRight ? x0 : x1;
  const ce = scanRight ? x1 + 1 : x0 - 1;
  const st = scanRight ? 1 : -1;
  const dc0 = scanRight ? 1 : -1;
  const dc1 = -dc0;

  let changed = false;

  // 下から上へ走査：1) 真下へ落下、2) 左右へ均等化
  const wat = tiles.wat;
  for (let ty = y1; ty >= y0; ty--) {
    const rowOffset = ty * width;
    for (let tx = cs, i = rowOffset + cs; tx !== ce; tx += st, i += st) {
      if (wat[i] === 0) continue; // 水のないマスはすぐ飛ばす
      const tile = tiles.at(i);
      let amt = tile.water;
      if (amt === undefined || tile.rock !== "air") continue;

      if (amt < MIN_WATER) {
        tile.water = undefined;
        changed = true;
        continue;
      }

      // 1) 真下へ流し込む
      const below = tiles.at(i + width);
      if (below.rock === "air") {
        const belowAmt = below.water ?? 0;
        const space = 1.0 - belowAmt;
        if (space > FALL_SPACE_EPS) {
          const move = Math.min(amt, space, fallMax);
          below.water = belowAmt + move;
          amt -= move;
          changed = true;
          if (amt < MIN_WATER) {
            tile.water = undefined;
            continue;
          }
          tile.water = amt;
        }
      }

      // 2) 左右へ均等化（水面の高さ差を滑らかに埋める）
      const ntx0 = tx + dc0;
      if (ntx0 >= 0 && ntx0 < width) {
        const neighbor = tiles.at(i + dc0);
        if (neighbor.rock === "air") {
          const nAmt = neighbor.water ?? 0;
          const diff = amt - nAmt;
          if (diff > LATERAL_DIFF_EPS) {
            const move = Math.min(diff * LATERAL_SHARE, flowRate);
            neighbor.water = nAmt + move;
            amt -= move;
            tile.water = amt;
            changed = true;
          }
        }
      }
      const ntx1 = tx + dc1;
      if (ntx1 >= 0 && ntx1 < width) {
        const neighbor = tiles.at(i + dc1);
        if (neighbor.rock === "air") {
          const nAmt = neighbor.water ?? 0;
          const diff = amt - nAmt;
          if (diff > LATERAL_DIFF_EPS) {
            const move = Math.min(diff * LATERAL_SHARE, flowRate);
            neighbor.water = nAmt + move;
            amt -= move;
            tile.water = amt;
            changed = true;
          }
        }
      }

      if (amt < MIN_WATER) {
        tile.water = undefined;
        changed = true;
      }
    }
  }

  // 最下段の微小残留掃除および左右均等化
  if (y1 < height - 2) return changed;
  const lastRowOffset = (height - 1) * width;
  for (let tx = cs, i = lastRowOffset + cs; tx !== ce; tx += st, i += st) {
    const tile = tiles.at(i);
    let amt = tile.water;
    if (amt === undefined || tile.rock !== "air") continue;
    if (amt < MIN_WATER) {
      tile.water = undefined;
      changed = true;
      continue;
    }
    const ntx0 = tx + dc0;
    if (ntx0 >= 0 && ntx0 < width) {
      const neighbor = tiles.at(i + dc0);
      if (neighbor.rock === "air") {
        const nAmt = neighbor.water ?? 0;
        const diff = amt - nAmt;
        if (diff > LATERAL_DIFF_EPS) {
          const move = Math.min(diff * LATERAL_SHARE, flowRate);
          neighbor.water = nAmt + move;
          amt -= move;
          tile.water = amt;
          changed = true;
        }
      }
    }
    const ntx1 = tx + dc1;
    if (ntx1 >= 0 && ntx1 < width) {
      const neighbor = tiles.at(i + dc1);
      if (neighbor.rock === "air") {
        const nAmt = neighbor.water ?? 0;
        const diff = amt - nAmt;
        if (diff > LATERAL_DIFF_EPS) {
          const move = Math.min(diff * LATERAL_SHARE, flowRate);
          neighbor.water = nAmt + move;
          amt -= move;
          tile.water = amt;
          changed = true;
        }
      }
    }
    if (amt < MIN_WATER) {
      tile.water = undefined;
      changed = true;
    }
  }

  return changed;
}
