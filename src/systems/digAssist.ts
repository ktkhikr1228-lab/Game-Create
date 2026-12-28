import { PHYSICS } from "../data/physics";
import { BLOCK_PX, PLAYER_H_BLOCKS, PLAYER_W_BLOCKS, type WorldState } from "../world/types";

/**
 * 掘り進み：マウスは「どのマスか」ではなく「どっちへ掘るか」だけを決め、
 * 体（横2×縦3）が通れる穴になるように、次に掘るマスを順番に選ぶ。
 * 掘る速さは1マスずつ掘るときと同じ。
 */
export type DigDir = "down" | "up" | "side" | "stairDown" | "stairUp";

export interface DigPlan {
  dir: DigDir;
  /** 掘る順（空気のマスは除いてある） */
  cells: [number, number][];
  /** 下・上へ掘るときに体を合わせる列（左端）。横や斜めでは undefined */
  shaftTx?: number;
}

export function aimDirection(dx: number, dy: number): DigDir {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (ay > ax * 2) return dy > 0 ? "down" : "up";
  if (ax > ay * 2) return "side";
  return dy > 0 ? "stairDown" : "stairUp";
}

/**
 * @param aimX,aimY 狙っている位置（ブロック単位の小数）
 * @param lockTx 押しっぱなしの間、同じ縦穴を掘り続けるための列（なければ今の位置から選ぶ）
 */
export function planDig(state: WorldState, aimX: number, aimY: number, lockTx?: number): DigPlan {
  const p = state.player;
  const W = PLAYER_W_BLOCKS;
  const H = PLAYER_H_BLOCKS;
  const cxB = (p.x + PHYSICS.PLAYER_W / 2) / BLOCK_PX;
  const cyB = (p.y + PHYSICS.PLAYER_H / 2) / BLOCK_PX;
  const dir = aimDirection(aimX - cxB, aimY - cyB);
  /** 足元の行（立っている床） */
  const foot = Math.floor((p.y + PHYSICS.PLAYER_H + 1) / BLOCK_PX);
  const solid = (tx: number, ty: number) =>
    tx >= 0 && tx < state.width && ty >= 0 && ty < state.height && state.tiles.at(ty * state.width + tx).rock !== "air";
  const want: [number, number][] = [];
  let shaftTx: number | undefined;

  if (dir === "down" || dir === "up") {
    shaftTx = lockTx ?? Math.round(cxB) - W / 2;
    for (let k = 0; k < 2; k++) {
      const ty = dir === "down" ? foot + k : foot - H - 1 - k;
      for (let i = 0; i < W; i++) want.push([shaftTx + i, ty]);
    }
  } else {
    const f = aimX >= cxB ? 1 : -1;
    // 体のすぐ前の列から順に
    const front = f > 0 ? Math.floor((p.x + PHYSICS.PLAYER_W - 0.01) / BLOCK_PX) + 1 : Math.floor(p.x / BLOCK_PX) - 1;
    const top = dir === "stairUp" ? foot - H - 1 : foot - H;
    const bottom = dir === "stairDown" ? foot : dir === "stairUp" ? foot - 2 : foot - 1;
    if (dir === "stairUp") {
      // 1段登るには、いまいる所の頭の上も1マス空いている必要がある
      const l = Math.floor(p.x / BLOCK_PX);
      const r = Math.floor((p.x + PHYSICS.PLAYER_W - 0.01) / BLOCK_PX);
      for (let tx = l; tx <= r; tx++) want.push([tx, top]);
    }
    // 斜め下は床から上へ掘る（上から掘ると、歩きながらのとき床を掘り残して前へ進んでしまう）
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i <= bottom - top; i++) {
        want.push([front + f * k, dir === "stairDown" ? bottom - i : top + i]);
      }
    }
  }
  return { dir, cells: want.filter(([x, y]) => solid(x, y)), shaftTx };
}

/**
 * 下へ掘っているとき、体が縦穴の幅に収まるよう少しだけ横へ寄せる（片足が縁に引っかかって落ちないのを防ぐ）。
 * @returns 寄せたあとの x。寄せる先が壁なら元の x
 */
export function alignToShaft(state: WorldState, shaftTx: number, dt: number): number {
  const p = state.player;
  const lo = shaftTx * BLOCK_PX + 0.5;
  const hi = (shaftTx + PLAYER_W_BLOCKS) * BLOCK_PX - PHYSICS.PLAYER_W - 0.5;
  if (p.x >= lo && p.x <= hi) return p.x;
  const goal = (lo + hi) / 2;
  const nx = p.x + Math.sign(goal - p.x) * Math.min(Math.abs(goal - p.x), 90 * dt);
  const l = Math.floor(nx / BLOCK_PX);
  const r = Math.floor((nx + PHYSICS.PLAYER_W - 0.01) / BLOCK_PX);
  const t = Math.floor(p.y / BLOCK_PX);
  const b = Math.floor((p.y + PHYSICS.PLAYER_H - 0.01) / BLOCK_PX);
  for (let ty = t; ty <= b; ty++) for (let tx = l; tx <= r; tx++) {
    if (tx < 0 || tx >= state.width || ty < 0 || ty >= state.height) return p.x;
    if (state.tiles.at(ty * state.width + tx).rock !== "air") return p.x;
  }
  return nx;
}
