export type TreeId =
  | "oak"
  | "hickory"
  | "ash"
  | "teak"
  | "lignum_vitae"
  | "bamboo"
  | "yew";

export type TreeCrownSilhouette =
  | "broad_round"
  | "tall_oval"
  | "slender_upward"
  | "heavy_layered"
  | "gnarled_low"
  | "tall_culm_bamboo"
  | "conifer_triangle";

export type SurfaceBiomeId =
  | "town_plains"
  | "riverbank"
  | "wetland"
  | "temperate_forest"
  | "highland";

export interface TreeDefinition {
  id: TreeId;
  nameJa: string;
  crownSilhouette: TreeCrownSilhouette;
  trunkColors: [string, string];
  barkTextureNote: string;
  foliageColors: [string, string];
  foliageNote: string;
  accentDotColor?: string;
  tier: 1 | 2 | 3;
  enabledInAlpha: boolean;
  /** 生成条件：バイオーム × 標高（基準地表からの高さ差）× レア枠 */
  spawnBiomes: SurfaceBiomeId[];
  minElevation?: number;
  maxElevation?: number;
  isRare?: boolean;
  /** 柄に使ったときの特性メモ（TODO(未決): 数値効果は仮） */
  handleRole: string;
  reachBonusBlocks: number;
  durabilityMul: number;
}

export const TREE_CATALOG: readonly TreeDefinition[] = [
  {
    id: "oak", nameJa: "カシ", crownSilhouette: "broad_round",
    trunkColors: ["#4A2E1B", "#331E10"], barkTextureNote: "濃いこげ茶の縦割れ樹皮",
    foliageColors: ["#2F6B3B", "#1F4D29"], foliageNote: "深い緑のどっしり丸い大樹冠",
    tier: 1, enabledInAlpha: true,
    spawnBiomes: ["town_plains", "temperate_forest"],
    handleRole: "丈夫で扱いやすい基準の柄", reachBonusBlocks: 0, durabilityMul: 1.15,
  },
  {
    id: "bamboo", nameJa: "竹", crownSilhouette: "tall_culm_bamboo",
    trunkColors: ["#55A663", "#1E2229"], barkTextureNote: "青緑の直立茎と黒い横の節",
    foliageColors: ["#68B872", "#93D18E"], foliageNote: "上部に広がる細い笹の葉",
    tier: 1, enabledInAlpha: true,
    spawnBiomes: ["riverbank"], maxElevation: 3,
    handleRole: "軽くて長い柄（リーチ＋1）", reachBonusBlocks: 1, durabilityMul: 0.9,
  },
  {
    id: "teak", nameJa: "チーク", crownSilhouette: "heavy_layered",
    trunkColors: ["#6B3524", "#472014"], barkTextureNote: "赤みのある濃い茶の樹皮",
    foliageColors: ["#1F5E5B", "#144240"], foliageNote: "大きな葉が重なる深い青緑",
    tier: 2, enabledInAlpha: true,
    spawnBiomes: ["wetland", "riverbank"], maxElevation: 2,
    handleRole: "水や湿気に強い耐水の柄", reachBonusBlocks: 0, durabilityMul: 1.2,
  },
  {
    id: "ash", nameJa: "トネリコ", crownSilhouette: "slender_upward",
    trunkColors: ["#9AA0A6", "#767C82"], barkTextureNote: "明るい灰色の滑らかな幹",
    foliageColors: ["#7CC66E", "#A7E08C"], foliageNote: "透け感のある若草色の葉",
    tier: 1, enabledInAlpha: true,
    spawnBiomes: ["town_plains", "temperate_forest"], maxElevation: 5,
    handleRole: "しなりが効く柄", reachBonusBlocks: 0, durabilityMul: 1.05,
  },
  {
    id: "hickory", nameJa: "ヒッコリー", crownSilhouette: "tall_oval",
    trunkColors: ["#7A6A58", "#594B3C"], barkTextureNote: "灰茶色で縦にめくれた樹皮",
    foliageColors: ["#A3C93A", "#E0B838"], foliageNote: "明るい黄緑〜黄金葉の縦長楕円",
    tier: 2, enabledInAlpha: true,
    spawnBiomes: ["town_plains", "temperate_forest", "highland"], minElevation: -1,
    handleRole: "衝撃を吸収する粘り強い柄", reachBonusBlocks: 0, durabilityMul: 1.25,
  },
  {
    id: "yew", nameJa: "イチイ", crownSilhouette: "conifer_triangle",
    trunkColors: ["#7A3828", "#522217"], barkTextureNote: "赤茶色の剥がれ樹皮",
    foliageColors: ["#1E462E", "#122E1D"], foliageNote: "針葉樹の三角形シルエット",
    accentDotColor: "#E03131",
    tier: 2, enabledInAlpha: true,
    spawnBiomes: ["highland"], minElevation: 4,
    handleRole: "弓身に向く弾力材", reachBonusBlocks: 0, durabilityMul: 1.1,
  },
  {
    id: "lignum_vitae", nameJa: "リグナムバイタ", crownSilhouette: "gnarled_low",
    trunkColors: ["#231914", "#140E0B"], barkTextureNote: "黒に近い超濃茶の曲がり幹",
    foliageColors: ["#1B3B2B", "#10261B"], foliageNote: "密な暗緑色の葉冠",
    accentDotColor: "#4EA8DE",
    tier: 3, enabledInAlpha: true,
    spawnBiomes: ["wetland", "highland"], isRare: true,
    handleRole: "最重量級の極めて頑丈な柄", reachBonusBlocks: 0, durabilityMul: 1.4,
  },
] as const;

export const TREE_BY_ID: Record<TreeId, TreeDefinition> = Object.fromEntries(
  TREE_CATALOG.map((t) => [t.id, t]),
) as Record<TreeId, TreeDefinition>;
