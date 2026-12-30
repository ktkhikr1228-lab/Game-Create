import type { MetalId } from "./metals";

export type OreSilhouetteCategory =
  | "nugget_branch"
  | "banded_stratum"
  | "cube_crystal"
  | "needle_column"
  | "grain_polyhedron"
  | "glow_cryo_vein"
  | "stain";

export type LusterType =
  | "metallic"
  | "vitreous"
  | "resinous"
  | "earthy"
  | "iridescent"
  | "luminescent";

export interface OreDefinition {
  id: string;
  nameJa: string;
  silhouette: OreSilhouetteCategory;
  primaryColors: string[];
  glowColor?: string;
  luster: LusterType;
  visualNote: string;
  tier: 1 | 2 | 3 | 4;
  enabledInAlpha: boolean;
  // 精錬・採掘パラメータ（TODO(未決): 歩留まり・硬さは仮値）
  metal: MetalId | null;
  yieldPerOre: number;
  byproducts?: { id: string; nameJa: string; amount: number }[];
  needsRoasting?: boolean;
  noFurnace?: boolean;
  minFurnaceTier: number;
  hardness: number;
  /** 金属ではなく別の鉱石が取れるもの：per 個につき1個（余りは残る） */
  refinesTo?: { oreId: string; per: number };
}

export const ORE_CATALOG: readonly OreDefinition[] = [
  // ① 塊・枝状（ナゲット）
  {
    id: "native_copper", nameJa: "自然銅", silhouette: "nugget_branch",
    primaryColors: ["#B85D3B", "#8C3F25"], luster: "metallic",
    visualNote: "赤銅色の枝分かれした塊", tier: 1, enabledInAlpha: true,
    metal: "copper", yieldPerOre: 2, noFurnace: true, minFurnaceTier: 1, hardness: 5,
  },
  {
    id: "native_gold", nameJa: "自然金", silhouette: "nugget_branch",
    primaryColors: ["#F5B82E", "#D99216"], luster: "metallic",
    visualNote: "明るい山吹色の丸いナゲット粒", tier: 2, enabledInAlpha: true,
    metal: "gold", yieldPerOre: 1, minFurnaceTier: 1, hardness: 4,
  },
  {
    id: "limonite", nameJa: "褐鉄鉱", silhouette: "nugget_branch",
    primaryColors: ["#6E472B", "#4A2E1B"], luster: "earthy",
    visualNote: "沼底・湿潤地にたまる茶色い塊", tier: 1, enabledInAlpha: true,
    metal: "iron", yieldPerOre: 1, minFurnaceTier: 2, hardness: 6,
  },
  {
    id: "azurite", nameJa: "藍銅鉱", silhouette: "nugget_branch",
    primaryColors: ["#1D3F8A", "#122659"], luster: "vitreous",
    visualNote: "深い群青色の塊状結晶", tier: 2, enabledInAlpha: true,
    metal: "copper", yieldPerOre: 2, byproducts: [{ id: "blue_pigment", nameJa: "青の顔料", amount: 1 }],
    minFurnaceTier: 1, hardness: 6,
  },
  {
    id: "cuprite", nameJa: "赤銅鉱", silhouette: "nugget_branch",
    primaryColors: ["#7A1F2B", "#4E1119"], luster: "vitreous",
    visualNote: "暗紅色の塊・枝状脈", tier: 2, enabledInAlpha: true,
    metal: "copper", yieldPerOre: 4, minFurnaceTier: 1, hardness: 7,
  },

  // ② 縞・層状（バンド）
  {
    id: "malachite", nameJa: "孔雀石", silhouette: "banded_stratum",
    primaryColors: ["#1F6E43", "#58B368"], luster: "vitreous",
    visualNote: "濃緑と明緑が交互に走る縞模様", tier: 1, enabledInAlpha: true,
    metal: "copper", yieldPerOre: 3, byproducts: [{ id: "green_pigment", nameJa: "緑の顔料", amount: 1 }],
    minFurnaceTier: 1, hardness: 6,
  },
  {
    id: "coal", nameJa: "石炭", silhouette: "banded_stratum",
    primaryColors: ["#181A1F", "#2C303A"], luster: "earthy",
    visualNote: "漆黒の層状バンド", tier: 1, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 1, hardness: 4,
  },
  {
    id: "limestone", nameJa: "石灰石", silhouette: "banded_stratum",
    primaryColors: ["#C8CCD0", "#9EA4AB"], luster: "earthy",
    visualNote: "白灰色の堆積層バンド", tier: 1, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 1, hardness: 5,
  },
  {
    id: "siderite", nameJa: "菱鉄鉱", silhouette: "banded_stratum",
    primaryColors: ["#9C7A54", "#6E5235"], luster: "vitreous",
    visualNote: "淡茶〜黄褐色の層状模様", tier: 2, enabledInAlpha: true,
    metal: "iron", yieldPerOre: 2, needsRoasting: true, minFurnaceTier: 2, hardness: 8,
  },

  // ③ 立方体（キューブ）
  {
    id: "pyrite", nameJa: "黄鉄鉱", silhouette: "cube_crystal",
    primaryColors: ["#D4AF37", "#A6841E"], luster: "metallic",
    visualNote: "真鍮金の四角い立方体結晶", tier: 1, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 1, hardness: 8,
  },
  {
    id: "galena", nameJa: "方鉛鉱", silhouette: "cube_crystal",
    primaryColors: ["#7D8590", "#555C66"], luster: "metallic",
    visualNote: "銀灰色の角張った立方体結晶", tier: 2, enabledInAlpha: true,
    metal: "lead", yieldPerOre: 2, byproducts: [{ id: "silver_grain", nameJa: "銀粒", amount: 1 }],
    minFurnaceTier: 2, hardness: 5,
  },
  {
    id: "fluorite", nameJa: "蛍石", silhouette: "cube_crystal",
    primaryColors: ["#7B4FD6", "#38B2AC"], luster: "vitreous",
    visualNote: "紫〜青緑に透ける立方体結晶", tier: 2, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 1, hardness: 7,
  },

  // ④ 針・柱状（トゲ結晶）
  {
    id: "quartz", nameJa: "水晶", silhouette: "needle_column",
    primaryColors: ["#E8EEF2", "#B8C4CE"], luster: "vitreous",
    visualNote: "白透明の六角柱が束になって突き出す", tier: 1, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 1, hardness: 9,
  },
  {
    id: "tourmaline", nameJa: "トルマリン", silhouette: "needle_column",
    primaryColors: ["#1F2328", "#C93B5B", "#2E8B57"], luster: "vitreous",
    visualNote: "黒・紅・緑の縦縞を持つ柱状結晶", tier: 3, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 2, hardness: 11,
  },
  {
    id: "stibnite", nameJa: "輝安鉱", silhouette: "needle_column",
    primaryColors: ["#49505A", "#8A94A6"], luster: "metallic",
    visualNote: "銀黒色の鋭い針状結晶の束", tier: 3, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 2, hardness: 6,
  },

  // ⑤ 粒・多面体
  {
    id: "chalcopyrite", nameJa: "黄銅鉱", silhouette: "grain_polyhedron",
    primaryColors: ["#C9A227", "#6B8E23", "#4B7BEC"], luster: "iridescent",
    visualNote: "真鍮色に虹色の光沢が混じる多面体粒", tier: 2, enabledInAlpha: true,
    metal: "copper", yieldPerOre: 4, needsRoasting: true, minFurnaceTier: 2, hardness: 7,
  },
  {
    id: "cassiterite", nameJa: "錫石", silhouette: "grain_polyhedron",
    primaryColors: ["#2B2420", "#5A606A"], luster: "metallic",
    visualNote: "黒茶〜暗銀の重い粒", tier: 1, enabledInAlpha: true,
    metal: "tin", yieldPerOre: 2, minFurnaceTier: 1, hardness: 8,
  },
  {
    id: "hematite", nameJa: "赤鉄鉱", silhouette: "grain_polyhedron",
    primaryColors: ["#8F2D2A", "#C95B4F"], luster: "metallic",
    visualNote: "赤錆色と鈍い金属灰の粒塊", tier: 2, enabledInAlpha: true,
    metal: "iron", yieldPerOre: 3, minFurnaceTier: 2, hardness: 9,
  },
  {
    id: "magnetite", nameJa: "磁鉄鉱", silhouette: "grain_polyhedron",
    primaryColors: ["#241E2E", "#463D54"], luster: "metallic",
    visualNote: "黒紫色の強い金属粒", tier: 2, enabledInAlpha: true,
    metal: "iron", yieldPerOre: 3, minFurnaceTier: 2, hardness: 10,
  },
  {
    id: "sphalerite", nameJa: "閃亜鉛鉱", silhouette: "grain_polyhedron",
    primaryColors: ["#3A281E", "#6E472B"], luster: "resinous",
    visualNote: "樹脂のような艶を持つ茶黒色の粒", tier: 2, enabledInAlpha: true,
    metal: "zinc", yieldPerOre: 2, minFurnaceTier: 2, hardness: 7,
  },
  {
    id: "arsenopyrite", nameJa: "硫砒鉄鉱", silhouette: "grain_polyhedron",
    primaryColors: ["#D0D7DE", "#8C959F"], luster: "metallic",
    visualNote: "銀白色の鋭い粒状結晶", tier: 3, enabledInAlpha: true,
    metal: "arsenic", yieldPerOre: 2, minFurnaceTier: 2, hardness: 9,
  },
  {
    id: "cinnabar", nameJa: "辰砂", silhouette: "grain_polyhedron",
    primaryColors: ["#D92B2B", "#9E1919"], luster: "vitreous",
    visualNote: "鮮烈な朱赤色の粒・結晶塊", tier: 3, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 2, hardness: 5,
  },
  {
    id: "chromite", nameJa: "クロム鉄鉱", silhouette: "grain_polyhedron",
    primaryColors: ["#34383E", "#6E7681"], luster: "metallic",
    visualNote: "黒鉄光沢の硬質な粒", tier: 3, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 3, hardness: 12,
  },
  {
    id: "scheelite", nameJa: "灰重石", silhouette: "grain_polyhedron",
    primaryColors: ["#EFECE1", "#E6D58E"], luster: "vitreous",
    visualNote: "乳白〜淡黄色の重い多面体塊", tier: 4, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 3, hardness: 10,
  },

  // ⑥ 発光・冷気脈（オリジナル）
  {
    id: "lantern_stone", nameJa: "灯晶石", silhouette: "glow_cryo_vein",
    primaryColors: ["#FFF3B0", "#F7C948"], glowColor: "#FFE066", luster: "luminescent",
    visualNote: "岩の割れ目から温かく光る白黄色の脈", tier: 2, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 3, hardness: 8,
  },
  {
    id: "cryo_ore", nameJa: "冷鉱", silhouette: "glow_cryo_vein",
    primaryColors: ["#D8F3FF", "#74C0FC"], glowColor: "#A5D8FF", luster: "luminescent",
    visualNote: "青白い冷気が滲む結晶脈", tier: 3, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 3, hardness: 12,
  },

  // ⑦ 染み（鉱脈の露頭と、鉱脈のまわりの岩。名前・個数は仮）
  // セーブは並び順の番号で持つので、新しい鉱石は必ず最後に足す
  {
    id: "copper_stain", nameJa: "緑に染みた石", silhouette: "stain",
    primaryColors: ["#3f9a72", "#2a6f55"], luster: "earthy",
    visualNote: "割れ目に沿って緑がにじんだ石", tier: 1, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 1, hardness: 5,
    refinesTo: { oreId: "malachite", per: 4 },
  },
  {
    id: "iron_stain", nameJa: "赤茶に焼けた石", silhouette: "stain",
    primaryColors: ["#a3552a", "#6f3419"], luster: "earthy",
    visualNote: "錆びたように赤茶けた、もろい石", tier: 1, enabledInAlpha: true,
    metal: null, yieldPerOre: 0, minFurnaceTier: 1, hardness: 5,
    refinesTo: { oreId: "limonite", per: 4 },
  },
] as const;

export const ORE_BY_ID: Record<string, OreDefinition> = Object.fromEntries(
  ORE_CATALOG.map((o) => [o.id, o]),
);
