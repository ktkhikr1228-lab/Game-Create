import { PHYSICS } from "../data/physics";
import type { WorldState } from "../world/types";

/**
 * 坂：1段の段差の角を、見た目も当たり判定も45°の坂として扱う。
 * マスのデータには持たず、まわりのマスから毎回決める（掘る・置く単位は1マスのまま）。
 * 自分で置いたブロックは坂にしない。
 */
export type SlopeDir = -1 | 0 | 1;

const T = PHYSICS.TILE_SIZE;
const EPS = 0.01;

export function isSolidAt(state: WorldState, tx: number, ty: number): boolean {
  if (tx < 0 || tx >= state.width || ty < 0 || ty >= state.height) return true;
  return state.tiles.at(ty * state.width + tx).rock !== "air";
}

function wetAt(state: WorldState, tx: number, ty: number): boolean {
  return (state.tiles.at(ty * state.width + tx).water ?? 0) >= 0.025;
}

/** このマスが坂なら向き（1＝右へ登る、-1＝左へ登る）。坂でなければ 0 */
export function slopeAt(state: WorldState, tx: number, ty: number): SlopeDir {
  if (tx <= 0 || tx >= state.width - 1 || ty <= 0 || ty >= state.height - 1) return 0;
  const tile = state.tiles.at(ty * state.width + tx);
  if (tile.rock === "air" || tile.placed) return 0;
  if (isSolidAt(state, tx, ty - 1)) return 0;
  const left = isSolidAt(state, tx - 1, ty);
  if (left === isSolidAt(state, tx + 1, ty)) return 0;
  const dir: SlopeDir = left ? -1 : 1;
  // 低い側がちょうど1段下の床であること（2段以上の崖は四角のまま）
  if (!isSolidAt(state, tx - dir, ty + 1)) return 0;
  // 水ぎわは、水面との間に隙間ができるので四角のまま
  if (wetAt(state, tx - dir, ty) || wetAt(state, tx, ty - 1)) return 0;
  const onStation = Math.abs(tx - state.furnaceTx) <= 1 || Math.abs(tx - state.anvilTx) <= 1;
  if (onStation && Math.abs(ty - state.surfaceY[tx]) <= 2) return 0;
  return dir;
}

/** 坂の面の高さ（px）。x0〜x1 の範囲で一番高い所 */
export function slopeTop(tx: number, ty: number, dir: SlopeDir, x0: number, x1: number): number {
  const u = dir > 0 ? x1 - tx * T : (tx + 1) * T - x0;
  return (ty + 1) * T - Math.max(0, Math.min(T, u));
}

const colL = (x: number) => Math.floor((x + EPS) / T);
const colR = (x: number) => Math.floor((x + PHYSICS.PLAYER_W - EPS) / T);
const rowAt = (feet: number) => Math.floor((feet - EPS) / T);

/** 体をこの位置に置けるか（左上の座標） */
export function bodyFits(state: WorldState, x: number, y: number): boolean {
  const feet = y + PHYSICS.PLAYER_H;
  for (let ty = Math.floor((y + EPS) / T); ty <= rowAt(feet); ty++) {
    for (let tx = colL(x); tx <= colR(x); tx++) {
      if (!isSolidAt(state, tx, ty)) continue;
      const s = slopeAt(state, tx, ty);
      if (s === 0 || slopeTop(tx, ty, s, x, x + PHYSICS.PLAYER_W) < feet - 0.05) return false;
    }
  }
  return true;
}

/** 足元から maxDrop 以内にある床の高さ（px）。なければ null */
export function floorBelow(state: WorldState, x: number, feet: number, maxDrop: number): number | null {
  for (let ty = rowAt(feet); ty <= Math.floor((feet + maxDrop) / T); ty++) {
    let best: number | null = null;
    for (let tx = colL(x); tx <= colR(x); tx++) {
      if (!isSolidAt(state, tx, ty)) continue;
      const s = slopeAt(state, tx, ty);
      const top = s === 0 ? ty * T : slopeTop(tx, ty, s, x, x + PHYSICS.PLAYER_W);
      if (best === null || top < best) best = top;
    }
    if (best !== null) return best <= feet + maxDrop ? best : null;
  }
  return null;
}

/** 掘って坂の形が変わり、足が地面に埋まったときに、上へ出す */
export function unembed(state: WorldState): void {
  const p = state.player;
  const feet = p.y + PHYSICS.PLAYER_H;
  const ty = rowAt(feet);
  let top = feet;
  for (let tx = colL(p.x); tx <= colR(p.x); tx++) {
    if (!isSolidAt(state, tx, ty)) continue;
    const s = slopeAt(state, tx, ty);
    top = Math.min(top, s === 0 ? ty * T : slopeTop(tx, ty, s, p.x, p.x + PHYSICS.PLAYER_W));
  }
  if (top < feet - 0.05 && bodyFits(state, p.x, top - PHYSICS.PLAYER_H)) p.y = top - PHYSICS.PLAYER_H;
}

/** 横へ動かす。坂なら足を持ち上げる。@returns 壁で止まったら true */
export function moveBodyX(state: WorldState, dx: number): boolean {
  if (dx === 0) return false;
  const p = state.player;
  const pw = PHYSICS.PLAYER_W;
  const ph = PHYSICS.PLAYER_H;
  const dir = dx > 0 ? 1 : -1;
  const nextX = p.x + dx;
  const feet = p.y + ph;
  const topTy = Math.floor((p.y + EPS) / T);
  const botTy = rowAt(feet);

  // 坂を登る：動いた先の坂の面（または坂を登りきった先の床）まで足を上げる
  let top = feet;
  for (let tx = colL(nextX); tx <= colR(nextX); tx++) {
    const s = slopeAt(state, tx, botTy);
    if (s !== 0) top = Math.min(top, slopeTop(tx, botTy, s, nextX, nextX + pw));
    else if (isSolidAt(state, tx, botTy) && slopeAt(state, tx - dir, botTy) === dir) {
      top = Math.min(top, botTy * T);
      const s2 = slopeAt(state, tx, botTy - 1);
      if (s2 !== 0) top = Math.min(top, slopeTop(tx, botTy - 1, s2, nextX, nextX + pw));
    }
  }
  if (top < feet - EPS) {
    if (feet - top > Math.abs(dx) + 4 || !bodyFits(state, nextX, top - ph)) return true;
    p.x = nextX;
    p.y = top - ph;
    return false;
  }

  // 壁
  const from = dx > 0 ? Math.floor((p.x + pw - EPS) / T) : Math.floor((p.x + EPS) / T);
  const to = dx > 0 ? Math.floor((nextX + pw) / T) : Math.floor(nextX / T);
  for (let tx = from; dx > 0 ? tx <= to : tx >= to; tx += dir) {
    for (let ty = topTy; ty <= botTy; ty++) {
      if (!isSolidAt(state, tx, ty)) continue;
      if (ty === botTy && slopeAt(state, tx, ty) !== 0) continue;
      p.x = dx > 0 ? tx * T - pw : (tx + 1) * T;
      return true;
    }
  }
  p.x = nextX;
  return false;
}

/** 体の判定は四角なので、坂では足が浮いて見える。絵だけを下げる量（px） */
export function slopeDrawDrop(state: WorldState): number {
  const p = state.player;
  if (!p.onGround) return 0;
  const feet = p.y + PHYSICS.PLAYER_H;
  const row = rowAt(feet);
  const cx = p.x + PHYSICS.PLAYER_W / 2;
  const ctx = Math.floor(cx / T);
  let near = false;
  for (let tx = colL(p.x); tx <= colR(p.x); tx++) for (let ty = row; ty <= row + 1; ty++) if (slopeAt(state, tx, ty) !== 0) near = true;
  if (!near) return 0;
  for (let ty = row; ty <= row + 2; ty++) {
    if (!isSolidAt(state, ctx, ty)) continue;
    const s = slopeAt(state, ctx, ty);
    const top = s === 0 ? ty * T : slopeTop(ctx, ty, s, cx, cx);
    return Math.max(0, Math.min(T, top - feet));
  }
  return 0;
}
