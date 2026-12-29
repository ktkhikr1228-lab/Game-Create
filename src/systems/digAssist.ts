import { PHYSICS } from "../data/physics";
import { BLOCK_PX, PLAYER_H_BLOCKS, PLAYER_W_BLOCKS, type WorldState } from "../world/types";
import { moveBodyX, slopeAt } from "./slopes";

/**
 * 掘り進み：マウスの角度どおりに、体（横2×縦3）が通れる穴を掘る。
 * - 指しているマスに手が届くなら、まず体からそのマスまでの直線上を掘る（見えているマスなら、そのマスだけ）
 * - そのあと、体をその角度へ動かすのに必要なマスだけを、近い順に掘る。体の位置はマス目に揃えて、余計に広げない
 * 掘る速さは1マスずつ掘るときと同じ。
 */
export type DigKind = "down" | "up" | "side" | "slope";

/** 押しっぱなしの間に掘り続ける線。体が段を下りたり跳んだりしても、同じ線の上を掘る */
export interface DigLine {
  kind: DigKind;
  /** 向き（長さ1） */
  ux: number;
  uy: number;
  /** 線の始点での体の左上（マス目に揃えてある） */
  ox: number;
  oy: number;
  /** 上下に掘るときの列（左端） */
  shaftTx: number;
}

export interface DigPlan {
  line: DigLine;
  /** 掘る順（空気のマスは除いてある） */
  cells: [number, number][];
  /** 歩いていないとき、体をここまで横へ寄せると下りられる（左端、px）。寄せないなら undefined */
  slideX?: number;
}

const W = PHYSICS.PLAYER_W / BLOCK_PX;
const H = PHYSICS.PLAYER_H / BLOCK_PX;
/** 体の何ブロック先まで掘るか */
const LOOKAHEAD = 2;
/** 斜めのとき、線の何ブロック先まで掘るか */
const SLOPE_AHEAD = 1.6;
/** マス目と体の幅の差の半分 */
const PAD = (PLAYER_W_BLOCKS - PHYSICS.PLAYER_W / BLOCK_PX) / 2;
/** ほぼ真横・ほぼ真上/真下とみなす角度（sin）。近くは10°、遠くは狙いが1マス以上ずれないように狭める（最小3°） */
const straightLimit = (d: number) => Math.max(0.052, Math.min(0.174, 1 / d));
/** これより体に近い所を指しているときは角度が荒れるので、体の幅・高さの中ならまっすぐとみなす（ブロック） */
const NEAR = 2.2;
/** 線を引き直す角度の差（cos 4°） */
const SAME_ANGLE = 0.9976;
/** 線からこれ以上離れたら引き直す（ブロック） */
const MAX_OFF_LINE = 2;

function lineFrom(state: WorldState, aimX: number, aimY: number): DigLine {
  const p = state.player;
  const ox = p.x / BLOCK_PX;
  const oy = p.y / BLOCK_PX;
  const dx = aimX - (ox + W / 2);
  const dy = aimY - (oy + H / 2);
  const d = Math.hypot(dx, dy) || 1;
  const foot = Math.floor((p.y + PHYSICS.PLAYER_H + 1) / BLOCK_PX);
  const shaftTx = Math.round(ox + W / 2) - PLAYER_W_BLOCKS / 2;
  const inRows = d < NEAR && aimY >= foot - PLAYER_H_BLOCKS && aimY < foot;
  const inCols = d < NEAR && aimX >= shaftTx && aimX < shaftTx + PLAYER_W_BLOCKS;
  let kind: DigKind = "slope";
  if (!inRows && (inCols || Math.abs(dx) / d < straightLimit(d))) kind = dy > 0 ? "down" : "up";
  else if (inRows || Math.abs(dy) / d < straightLimit(d)) kind = "side";
  // 坂の途中で低い側を向いているときは、坂の下の床に合わせる（でないと1段高い所を掘ってしまう）
  const f = dx >= 0 ? 1 : -1;
  const l = Math.floor(ox);
  const downhill = kind !== "down" && kind !== "up" && [0, 1, 2].some((i) => l + i < ox + W && slopeAt(state, l + i, foot) === -f);
  return { kind, ux: dx / d, uy: dy / d, ox: shaftTx, oy: foot + (downhill ? 1 : 0) - PLAYER_H_BLOCKS, shaftTx };
}

/** 前の線をそのまま使えるか（向きがほぼ同じで、体が線から離れていない） */
function sameLine(a: DigLine, b: DigLine): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "side") return a.ux * b.ux > 0 && Math.abs(a.oy - b.oy) <= 1;
  if (a.kind !== "slope") return Math.abs(a.shaftTx - b.ox) <= 1.6;
  if (a.ux * b.ux + a.uy * b.uy < SAME_ANGLE) return false;
  return Math.abs((b.ox - a.ox) * a.uy - (b.oy - a.oy) * a.ux) <= MAX_OFF_LINE;
}

/**
 * @param aimX,aimY 狙っている位置（ブロック単位の小数）
 * @param inReach 狙っているマスに手が届くか
 * @param prev 押しっぱなしの間に使っている線（なければ今の位置から引く）
 */
export function planDig(state: WorldState, aimX: number, aimY: number, inReach: boolean, prev?: DigLine | null): DigPlan {
  const p = state.player;
  const now = lineFrom(state, aimX, aimY);
  const line = prev && sameLine(prev, now) ? prev : now;
  const px = p.x / BLOCK_PX;
  const py = p.y / BLOCK_PX;
  const foot = Math.floor((p.y + PHYSICS.PLAYER_H + 1) / BLOCK_PX);
  const solid = (tx: number, ty: number) =>
    tx >= 0 && tx < state.width && ty >= 0 && ty < state.height && state.tiles.at(ty * state.width + tx).rock !== "air";
  const seen = new Set<number>();
  const cells: [number, number][] = [];
  const want = (tx: number, ty: number) => {
    const key = ty * state.width + tx;
    if (seen.has(key) || !solid(tx, ty)) return;
    seen.add(key);
    cells.push([tx, ty]);
  };

  // 1) 指しているマスまでの直線
  const ax = Math.floor(aimX);
  const ay = Math.floor(aimY);
  if (inReach && solid(ax, ay)) {
    const touching = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([i, j]) => !solid(ax + i, ay + j));
    if (!touching) {
      const cx = px + W / 2;
      const cy = py + H / 2;
      const n = Math.ceil(Math.hypot(aimX - cx, aimY - cy) * 8);
      for (let i = 0; i < n; i++) want(Math.floor(cx + ((aimX - cx) * i) / n), Math.floor(cy + ((aimY - cy) * i) / n));
    }
    want(ax, ay);
  }

  // 2) 体が通るためのマス
  let slideX: number | undefined;
  if (line.kind === "down" || line.kind === "up") {
    for (let k = 0; k < LOOKAHEAD; k++) {
      const ty = line.kind === "down" ? foot + k : foot - PLAYER_H_BLOCKS - 1 - k;
      for (let i = 0; i < PLAYER_W_BLOCKS; i++) want(line.shaftTx + i, ty);
    }
    if (line.kind === "down") slideX = (line.shaftTx + PAD) * BLOCK_PX;
  } else if (line.kind === "side") {
    const f = line.ux >= 0 ? 1 : -1;
    const front = f > 0 ? Math.floor(px + W - 0.001) + 1 : Math.floor(px) - 1;
    // 下のマスから掘る（下を残すと、そこが坂になって乗り上げ、頭がつかえる）
    for (let k = -PLAYER_W_BLOCKS; k < LOOKAHEAD; k++) {
      for (let j = PLAYER_H_BLOCKS - 1; j >= 0; j--) want(front + f * k, line.oy + j);
    }
  } else {
    // 体（2×3マス）を1マスずつ、線に一番近い位置へ動かしていく。下りは「横→下」、上りは「上→横」の順
    const t0 = Math.max(0, (px - PAD - line.ox) * line.ux + (py + H - PLAYER_H_BLOCKS - line.oy) * line.uy);
    const box = (bx: number, by: number) => {
      for (let j = 0; j < PLAYER_H_BLOCKS; j++) for (let i = 0; i < PLAYER_W_BLOCKS; i++) want(bx + i, by + j);
    };
    let bx = NaN;
    let by = NaN;
    for (let t = Math.max(0, t0 - 1.2); t <= t0 + SLOPE_AHEAD; t += 0.1) {
      const nx = Math.round(line.ox + line.ux * t);
      // 浅い上りは、頭の上の段を必要になるまで掘らない
      const ny = line.oy + (line.uy < 0 && line.uy > -0.5 ? Math.trunc(line.uy * t) : Math.round(line.uy * t));
      if (nx === bx && ny === by) continue;
      if (!Number.isNaN(bx) && nx !== bx && ny !== by) box(line.uy > 0 ? nx : bx, line.uy > 0 ? by : ny);
      bx = nx;
      by = ny;
      box(bx, by);
      // 急な下りは、歩かなくても次の段へ落ちられるように体を寄せる
      if (slideX === undefined && line.uy > 0.7 && by > foot - PLAYER_H_BLOCKS) slideX = (bx + PAD) * BLOCK_PX;
    }
  }
  return { line, cells, slideX };
}

/**
 * 下へ掘っているとき、体が穴に収まるよう少しだけ横へ寄せる（片足が縁に引っかかって落ちないのを防ぐ）。
 * @returns 寄せたあとの x。寄せる先が壁なら元の x
 */
export function slideToward(state: WorldState, goal: number, dt: number): number {
  const p = state.player;
  if (Math.abs(goal - p.x) < 0.5) return p.x;
  const from = p.x;
  moveBodyX(state, Math.sign(goal - p.x) * Math.min(Math.abs(goal - p.x), 90 * dt));
  return Math.abs(p.x - from) < 3 ? p.x : from;
}
