import type { Axes } from "../data/metals";

/** 装備の軸が対象（母岩・壁など）の必要条件をすべて満たすか判定 */
export function meetsRequirements(axes: Axes, requires: Partial<Axes>): boolean {
  for (const key of Object.keys(requires) as (keyof Axes)[]) {
    const req = requires[key];
    if (req !== undefined && axes[key] < req) return false;
  }
  return true;
}

/** 掘る振り数 = round(5 * ブロックの硬さ / ツルハシの硬さ)、最低2・最大15（ブリーフ§6 案） */
export function calcMiningSwings(blockHardness: number, pickaxeHardness: number): number {
  const raw = Math.round((5 * Math.max(1, blockHardness)) / Math.max(1, pickaxeHardness));
  return Math.max(2, Math.min(15, raw));
}
