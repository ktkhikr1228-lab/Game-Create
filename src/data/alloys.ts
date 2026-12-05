import { METAL_BY_ID, type Axes, type TraitId } from "./metals";

/**
 * 銅・錫のるつぼ（合金）データ。
 * 値は v0.1 用の仮決め（antigravity/alloy-casting-brief.md「v0.1 の範囲と仮決め」）。
 * TODO(未決): 6軸の確定値・区画外の補間方法・品質の式はすべて未決。
 */

/** 銅・錫の配合の刻み（%）。確定：10%刻み */
export const CU_SN_STEP = 10;

/** ゲーム全体で最初の1回だけ固定する錫の割合（確定：Cu90:Sn10） */
export const FIRST_ALLOY_SN_PCT = 10;

/** 品質の段：1段＝合計10本を配合どおりに割り振る（確定） */
export const BARS_PER_TIER = 10;

/** 石のかまど（T1）での品質の段の上限（案：3段） */
export const MAX_TIER_T1 = 3;

/** 基礎性能（ツルハシの耐久など）の倍率。6軸は変えない（確定）。値は案 */
export const TIER_BASE_MUL: readonly number[] = [1.0, 1.3, 1.45];

/** 錫の割合（10%刻み）ごとの硬さ・粘り（0〜30%はたたき台、40%以上は v0.1 の仮の値） */
const CU_SN_HARDNESS: Record<number, number> = { 0: 8, 10: 12, 20: 15, 30: 18, 40: 14, 50: 10 };
const CU_SN_TOUGHNESS: Record<number, number> = { 0: 58, 10: 48, 20: 26, 30: 12, 40: 8, 50: 8 };

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 名前つき区画（錫の割合 %） */
interface AlloyZone {
  nameJa: string;
  snMin: number;
  snMax: number;
  traits: TraitId[];
}

const CU_SN_ZONES: readonly AlloyZone[] = [
  { nameJa: "青銅", snMin: 10, snMax: 10, traits: [] },
  { nameJa: "鐘の青銅", snMin: 20, snMax: 30, traits: ["resonance"] },
];

export function cuSnAlloyName(snPct: number): string {
  if (snPct <= 0) return "銅";
  if (snPct >= 100) return "錫";
  const zone = CU_SN_ZONES.find((z) => snPct >= z.snMin && snPct <= z.snMax);
  return zone ? zone.nameJa : "銅錫合金";
}

export function cuSnTraits(snPct: number): TraitId[] {
  const zone = CU_SN_ZONES.find((z) => snPct >= z.snMin && snPct <= z.snMax);
  return zone ? [...zone.traits] : [];
}

/**
 * 錫の割合から6軸を出す。区画外の補間方法は未決なので、この関数1つに閉じ込める。
 * 硬さ・粘りは表、60%以上は錫に向けて直線。ほかの4軸は銅と錫の値を割合で直線補間。
 */
export function computeCuSnAxes(snPct: number): Axes {
  const cu = METAL_BY_ID.copper.axes;
  const sn = METAL_BY_ID.tin.axes;
  const t = Math.max(0, Math.min(100, snPct)) / 100;

  const tableOrLine = (table: Record<number, number>, tinValue: number, from60: number): number => {
    const key = Math.round(snPct / CU_SN_STEP) * CU_SN_STEP;
    if (key in table) return table[key];
    // 60%〜100%：60% の値から錫の値へ直線
    return Math.round(lerp(from60, tinValue, (key - 60) / 40));
  };

  return {
    hardness: tableOrLine(CU_SN_HARDNESS, sn.hardness, 8),
    toughness: tableOrLine(CU_SN_TOUGHNESS, sn.toughness, 8),
    heatRes: Math.round(lerp(cu.heatRes, sn.heatRes, t)),
    corrosionRes: Math.round(lerp(cu.corrosionRes, sn.corrosionRes, t)),
    manaCond: Math.round(lerp(cu.manaCond, sn.manaCond, t)),
    heatCond: Math.round(lerp(cu.heatCond, sn.heatCond, t)),
  };
}

/** 段数と配合から必要な銅・錫の本数 */
export function cuSnCost(snPct: number, tiers: number): { copper: number; tin: number } {
  const total = tiers * BARS_PER_TIER;
  const tin = Math.round((total * snPct) / 100);
  return { copper: total - tin, tin };
}

export const AXIS_LABELS: Record<keyof Axes, string> = {
  hardness: "硬さ",
  toughness: "粘り",
  heatRes: "耐熱",
  corrosionRes: "耐食",
  manaCond: "魔力伝導",
  heatCond: "熱伝導",
};

/**
 * 作る前の予告（方向だけ）。基準は割合が多い方の単体金属（50:50は先に選んだ銅）。
 * 変化の大きい軸を上から返す。
 */
export function cuSnPreviewDirections(snPct: number): { baseNameJa: string; changes: { label: string; up: boolean }[] } {
  const baseId = snPct > 50 ? "tin" : "copper";
  const base = METAL_BY_ID[baseId].axes;
  const next = computeCuSnAxes(snPct);
  const changes = (Object.keys(AXIS_LABELS) as (keyof Axes)[])
    .map((k) => ({ k, d: next[k] - base[k] }))
    .filter((c) => c.d !== 0)
    .sort((a, b) => Math.abs(b.d) - Math.abs(a.d))
    .map((c) => ({ label: AXIS_LABELS[c.k], up: c.d > 0 }));
  return { baseNameJa: `純${METAL_BY_ID[baseId].nameJa}`, changes };
}
