export type MetalId = "copper" | "tin" | "iron" | "lead" | "silver" | "gold" | "zinc" | "arsenic";

export type TraitId =
  | "magnetic"     // 磁性
  | "resonance"    // 響き
  | "toxic"        // 毒性
  | "reflective"   // 反射
  | "sharpness"    // 鋭さ
  | "workability"; // 加工しやすさ

/** 6軸（1〜100が目安。100は上限ではないためクランプしない） */
export interface Axes {
  hardness: number;     // 硬さ
  toughness: number;    // 粘り
  heatRes: number;      // 耐熱
  corrosionRes: number; // 耐食
  manaCond: number;     // 魔力伝導
  heatCond: number;     // 熱伝導
}

export interface MetalDefinition {
  id: MetalId;
  nameJa: string;
  color: string;
  /** TODO(未決): 6軸の確定値は未決。硬さのみ確定尺度（銅8 / 鉄20 等）に仮合わせ */
  axes: Axes;
  traits: TraitId[];
}

export const METAL_CATALOG: readonly MetalDefinition[] = [
  {
    id: "copper",
    nameJa: "銅",
    color: "#C86D44",
    // TODO(未決): 仮の6軸値（v0.1 ブリーフのたたき台に合わせた）
    axes: { hardness: 8, toughness: 58, heatRes: 40, corrosionRes: 40, manaCond: 72, heatCond: 74 },
    traits: ["workability"],
  },
  {
    id: "tin",
    nameJa: "錫",
    color: "#B4BCC6",
    // TODO(未決): 仮の6軸値
    axes: { hardness: 3, toughness: 24, heatRes: 8, corrosionRes: 54, manaCond: 18, heatCond: 22 },
    traits: ["workability"],
  },
  {
    id: "iron",
    nameJa: "鉄",
    color: "#8E96A0",
    // TODO(未決): 仮の6軸値
    axes: { hardness: 20, toughness: 55, heatRes: 48, corrosionRes: 18, manaCond: 16, heatCond: 28 },
    traits: ["magnetic"],
  },
  {
    id: "lead",
    nameJa: "鉛",
    color: "#5C636E",
    // TODO(未決): 仮の6軸値
    axes: { hardness: 3, toughness: 15, heatRes: 12, corrosionRes: 45, manaCond: 8, heatCond: 18 },
    traits: ["toxic"],
  },
  {
    id: "silver",
    nameJa: "銀",
    color: "#E2E8F0",
    // TODO(未決): 仮の6軸値
    axes: { hardness: 6, toughness: 22, heatRes: 26, corrosionRes: 55, manaCond: 80, heatCond: 80 },
    traits: ["reflective"],
  },
  {
    id: "gold",
    nameJa: "金",
    color: "#F5B82E",
    // TODO(未決): 仮の6軸値
    axes: { hardness: 5, toughness: 20, heatRes: 30, corrosionRes: 75, manaCond: 72, heatCond: 70 },
    traits: ["workability"],
  },
  {
    id: "zinc",
    nameJa: "亜鉛",
    color: "#9AA8B5",
    // TODO(未決): 仮の6軸値
    axes: { hardness: 6, toughness: 14, heatRes: 16, corrosionRes: 42, manaCond: 24, heatCond: 35 },
    traits: [],
  },
  {
    id: "arsenic",
    nameJa: "ヒ素",
    color: "#6B7280",
    // TODO(未決): 仮の6軸値
    axes: { hardness: 7, toughness: 8, heatRes: 14, corrosionRes: 20, manaCond: 12, heatCond: 15 },
    traits: ["toxic"],
  },
] as const;

export const METAL_BY_ID: Record<MetalId, MetalDefinition> = Object.fromEntries(
  METAL_CATALOG.map((m) => [m.id, m]),
) as Record<MetalId, MetalDefinition>;

/** ツルハシ先端の硬さ目安（確定尺度） */
export const PICKAXE_HARDNESS_SCALE = {
  starter: 5,
  copper: 8,
  bronze: 12,
  highTinBronze: 15,
  iron: 20,
  steel: 40,
  quenchedSteel: 72,
} as const;
