import { PHYSICS } from "../data/physics";
import { BLOCK_PX, PLAYER_H_BLOCKS, PLAYER_W_BLOCKS, type WorldState } from "../world/types";

/**
 * 掘り進み：マウスの角度どおりに、体（横2×縦3）が通れる穴を掘る。
 * - 指しているマスが見えていて（空気に接していて）手が届くなら、まずそのマスを掘る
 * - それ以外は、体をその角度へまっすぐ動かしたときに通るマスを、近い順に掘る
 * 掘る速さは1マスずつ掘るときと同じ。
 */
export type DigKind = "down" | "up" | "side" | "slope";

/** 押しっぱなしの間に掘り続ける線。体が段を下りたり跳んだりしても、同じ線の上を掘る */
export interface DigLine {
  kind: DigKind;
  /** 向き（長さ1） */
  ux: number;
  uy: number;
  /** 線の始点での体の左上（ブロック単位） */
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
/** ほぼ真横・ほぼ真上/真下とみなす角度（sin 10°） */
const STRAIGHT = 0.174;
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
  if (!inRows && (inCols || Math.abs(dx) / d < STRAIGHT)) kind = dy > 0 ? "down" : "up";
  else if (inRows || Math.abs(dy) / d < STRAIGHT) kind = "side";
  return { kind, ux: dx / d, uy: dy / d, ox, oy, shaftTx };
}

/** 前の線をそのまま使えるか（向きがほぼ同じで、体が線から離れていない） */
function sameLine(a: DigLine, b: DigLine): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "side") return a.ux * b.ux > 0;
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
  const open = (tx: number, ty: number) =>
    tx >= 0 && tx < state.width && ty >= 0 && ty < state.height && !solid(tx, ty);

  const seen = new Set<number>();
  const cells: [number, number][] = [];
  const want = (tx: number, ty: number) => {
    const key = ty * state.width + tx;
    if (seen.has(key) || !solid(tx, ty)) return;
    seen.add(key);
    cells.push([tx, ty]);
  };

  // 1) 指しているマス：見えていて手が届くなら最初に掘る
  const ax = Math.floor(aimX);
  const ay = Math.floor(aimY);
  if (inReach && (open(ax - 1, ay) || open(ax + 1, ay) || open(ax, ay - 1) || open(ax, ay + 1))) want(ax, ay);

  // 2) 指しているマスが岩の奥にあるときは、そこに届くまで先を掘る
  const buried = inReach && solid(ax, ay);
  let slideX: number | undefined;

  if (line.kind === "down" || line.kind === "up") {
    const n = buried ? Math.max(LOOKAHEAD, line.kind === "down" ? ay - foot + 1 : foot - PLAYER_H_BLOCKS - ay) : LOOKAHEAD;
    for (let k = 0; k < n; k++) {
      const ty = line.kind === "down" ? foot + k : foot - PLAYER_H_BLOCKS - 1 - k;
      for (let i = 0; i < PLAYER_W_BLOCKS; i++) want(line.shaftTx + i, ty);
    }
    if (line.kind === "down") slideX = (line.shaftTx + (PLAYER_W_BLOCKS - W) / 2) * BLOCK_PX;
  } else if (line.kind === "side") {
    const f = line.ux >= 0 ? 1 : -1;
    const front = f > 0 ? Math.floor(px + W - 0.001) + 1 : Math.floor(px) - 1;
    const n = buried ? Math.max(LOOKAHEAD, (ax - front) * f + 1) : LOOKAHEAD;
    for (let k = 0; k < n; k++) for (let ty = foot - PLAYER_H_BLOCKS; ty < foot; ty++) want(front + f * k, ty);
  } else {
    // 体を線に沿って少しずつ動かし、重なるマスを順に集める
    const t0 = Math.max(0, (px - line.ox) * line.ux + (py - line.oy) * line.uy);
    const ahead = buried ? Math.max(LOOKAHEAD, Math.hypot(aimX - px - W / 2, aimY - py - H / 2)) : LOOKAHEAD;
    const at = (t: number) => {
      const x = line.ox + line.ux * t;
      const y = line.oy + line.uy * t;
      const l = Math.floor(x);
      const r = Math.floor(x + W - 0.001);
      const top = Math.floor(y);
      const bottom = Math.floor(y + H - 0.001);
      for (let i = 0; i <= bottom - top; i++) {
        // 下りは床から上へ掘る（上から掘ると、歩きながらのとき床を掘り残して前へ進んでしまう）
        const ty = line.uy > 0 ? bottom - i : top + i;
        for (let j = 0; j <= r - l; j++) want(line.ux > 0 ? l + j : r - j, ty);
      }
    };
    for (let t = Math.max(0, t0 - 1); t <= t0 + ahead; t += 0.2) at(t);
    // 急な下りは、歩かなくても次の段へ落ちられるように体を寄せる
    if (line.uy > 0.7) slideX = (line.ox + (line.ux * (py + 1 - line.oy)) / line.uy) * BLOCK_PX;
  }
  if (buried) want(ax, ay);
  return { line, cells, slideX };
}

/**
 * 下へ掘っているとき、体が穴に収まるよう少しだけ横へ寄せる（片足が縁に引っかかって落ちないのを防ぐ）。
 * @returns 寄せたあとの x。寄せる先が壁なら元の x
 */
export function slideToward(state: WorldState, goal: number, dt: number): number {
  const p = state.player;
  if (Math.abs(goal - p.x) < 0.5) return p.x;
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
