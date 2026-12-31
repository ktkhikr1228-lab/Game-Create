// 歩いて行ける立ち位置の探索（check-worldgen / dump-world 共用）
import type { WorldState } from "../src/world/types";
import { BLOCK_PX } from "../src/world/types";

export const MAX_UP = 2; // 1回の移動で登る段数（ジャンプ4マスに対して余裕をみて2まで）

export function reachableStands(w: WorldState): Uint8Array {
  const W = w.width;
  const H = w.height;
  const solidAt = (x: number, y: number) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return true;
    return w.tiles.at(y * W + x).rock !== "air";
  };
  const airCols = (x0: number, x1: number, y0: number, y1: number) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (solidAt(x, y)) return false;
    return true;
  };
  // 立てる位置：列 x, x+1 の行 fy-3..fy-1 が空気で、どちらかの足元 fy が固体
  const canStand = (x: number, fy: number) =>
    x >= 1 && x + 1 < W - 1 && fy >= 4 && fy < H && airCols(x, x + 1, fy - 3, fy - 1) && (solidAt(x, fy) || solidAt(x + 1, fy));
  const key = (x: number, fy: number) => fy * W + x;
  const spawnX = Math.round(w.player.x / BLOCK_PX);
  const spawnFy = w.surfaceY[spawnX];
  const seen = new Uint8Array(W * H);
  const q: number[] = [];
  if (canStand(spawnX, spawnFy)) {
    seen[key(spawnX, spawnFy)] = 1;
    q.push(key(spawnX, spawnFy));
  }
  while (q.length) {
    const k = q.pop()!;
    const x = k % W;
    const fy = (k - x) / W;
    for (const d of [-1, 1]) {
      const nx = x + d;
      const nc = d > 0 ? x + 2 : x - 1;
      // 登り（ジャンプ）
      for (let up = 0; up <= MAX_UP; up++) {
        const ny = fy - up;
        if (up > 0 && !airCols(x, x + 1, fy - 3 - up, fy - 1)) break;
        if (canStand(nx, ny) && airCols(nc, nc, ny - 3, ny - 1)) {
          const nk = key(nx, ny);
          if (!seen[nk]) {
            seen[nk] = 1;
            q.push(nk);
          }
        }
      }
      // 落下
      for (let ny = fy + 1; ny < H - 1; ny++) {
        if (!airCols(nc, nc, fy - 3, ny - 1)) break;
        if (canStand(nx, ny)) {
          const nk = key(nx, ny);
          if (!seen[nk]) {
            seen[nk] = 1;
            q.push(nk);
          }
          break;
        }
      }
    }
  }
  return seen;
}
