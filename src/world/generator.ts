import { METAL_CATALOG, PICKAXE_HARDNESS_SCALE, type MetalId } from "../data/metals";
import { PHYSICS } from "../data/physics";
import type { RockId } from "../data/rocks";
import { TREE_CATALOG, type SurfaceBiomeId, type TreeId } from "../data/trees";
import { SeededRng } from "./rng";
import { TileStore } from "./tileStore";
import {
  BLOCK_PX,
  type StarterEntranceKind,
  type Inventory,
  type TreeInstance,
  type WorldState,
} from "./types";

const TREE_SCALE_RANGE: Record<TreeId, readonly [number, number]> = {
  oak: [0.88, 1.24],
  hickory: [0.96, 1.3],
  ash: [0.85, 1.2],
  teak: [0.92, 1.22],
  lignum_vitae: [0.76, 0.96],
  bamboo: [0.92, 1.32],
  yew: [0.84, 1.2],
};

/** 深さ15マス以内に出現許可された3系統（銅・錫・石炭）のみ（石炭を厚めに配分） */
const SHALLOW_ORE_POOL = [
  "native_copper",
  "malachite",
  "coal",
  "coal",
  "cassiterite",
] as const;

/** まわりが染みる鉱脈の割合（仮） */
const VEIN_STAIN_SHARE = 0.25;
/** 鉱石ごとの、まわりの岩に付く染み */
const VEIN_STAIN: Record<string, string | undefined> = {
  native_copper: "copper_stain", malachite: "copper_stain", azurite: "copper_stain",
  cuprite: "copper_stain", chalcopyrite: "copper_stain",
  limonite: "iron_stain", siderite: "iron_stain", hematite: "iron_stain", magnetite: "iron_stain", pyrite: "iron_stain",
};

/** 石帯下部（深さ16〜24）の鉱石プール（石炭を厚めに配分） */
const MID_UPPER_ORE_POOL = [
  "native_copper",
  "malachite",
  "cassiterite",
  "coal",
  "coal",
  "coal",
  "pyrite",
  "limonite",
  "quartz",
  "lantern_stone",
] as const;

/** 石〜堆積岩遷移帯（深さ25〜33）の鉱石プール */
const MID_LOWER_ORE_POOL = [
  "cuprite",
  "siderite",
  "hematite",
  "pyrite",
  "limonite",
  "quartz",
  "lantern_stone",
  "coal",
  "coal",
  "native_copper",
  "malachite",
  "limestone",
] as const;

/** 堆積岩中層（深さ34〜43）の鉱石プール */
const SEDIMENTARY_MID_POOL = [
  "hematite",
  "siderite",
  "limonite",
  "coal",
  "coal",
  "limestone",
  "azurite",
  "cuprite",
  "pyrite",
  "quartz",
  "galena",
] as const;

/** 堆積岩下部（深さ44〜55）の鉱石プール */
const DEEP_UPPER_ORE_POOL = [
  "hematite",
  "magnetite",
  "cuprite",
  "siderite",
  "galena",
  "fluorite",
  "sphalerite",
  "chalcopyrite",
  "azurite",
  "coal",
] as const;

/** 熱水母岩上部（深さ56〜64）の鉱石プール */
const HYDRO_UPPER_ORE_POOL = [
  "chalcopyrite",
  "galena",
  "sphalerite",
  "fluorite",
  "hematite",
  "magnetite",
  "pyrite",
  "quartz",
  "lantern_stone",
  "arsenopyrite",
] as const;

/** 熱水母岩中層（深さ65〜74）の鉱石プール */
const HYDRO_MID_ORE_POOL = [
  "chalcopyrite",
  "galena",
  "sphalerite",
  "fluorite",
  "tourmaline",
  "cinnabar",
  "stibnite",
  "arsenopyrite",
  "native_gold",
  "lantern_stone",
] as const;

/** 熱水母岩下部（深さ75〜83）の鉱石プール */
const HYDRO_DEEP_ORE_POOL = [
  "magnetite",
  "chalcopyrite",
  "tourmaline",
  "cinnabar",
  "stibnite",
  "arsenopyrite",
  "native_gold",
  "cryo_ore",
  "fluorite",
] as const;

/** 深成岩上部（深さ84〜90）の鉱石プール */
const PLUTONIC_UPPER_ORE_POOL = [
  "magnetite",
  "chromite",
  "scheelite",
  "native_gold",
  "tourmaline",
  "cinnabar",
  "stibnite",
  "cryo_ore",
  "arsenopyrite",
] as const;

/** 深成岩下部（深さ91〜97）の鉱石プール */
const PLUTONIC_LOWER_ORE_POOL = [
  "magnetite",
  "chromite",
  "scheelite",
  "native_gold",
  "tourmaline",
  "cryo_ore",
  "lantern_stone",
] as const;

const VEIN_SIZE_WEIGHTS = [3, 4, 5, 5, 6, 6] as const;

interface WaterBasinSpec {
  kind: "river" | "wetland_pond" | "forest_spring";
  startTx: number;
  endTx: number;
  maxDepth: number;
  bedRock: "sand" | "dirt";
  bedThickness: number;
  rimY: number;
  waterSurfaceY: number;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const u = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return u * u * (3 - 2 * u);
}

function isStoneRock(rock: RockId): boolean {
  return (
    rock === "stone" ||
    rock === "sedimentary" ||
    rock === "hydrothermal" ||
    rock === "plutonic"
  );
}

/** バイオームの区間（左端〜右端の列） */
interface BiomeSegment {
  biome: SurfaceBiomeId;
  start: number;
  end: number;
}

/** スポーン（町の中心）と世界の端との最小距離 */
const SPAWN_EDGE = 72;

/** バイオームごとの最小幅（中に置く物が収まる幅） */
const BIOME_MIN_W: Record<SurfaceBiomeId, number> = {
  town_plains: 44,
  riverbank: 34,
  wetland: 22,
  temperate_forest: 24,
  highland: 20,
};

/** バイオームごとの標高の傾向（+は低い、-は高い） */
const BIOME_ELEV: Record<SurfaceBiomeId, number> = {
  town_plains: 0,
  riverbank: 2.6,
  wetland: 1.8,
  temperate_forest: -3.6,
  highland: -4.2,
};

/**
 * バイオームの並び・数・幅をシードごとに決める。
 * 町は1つだけ。ほかのバイオームは0〜2回出てよく、同じバイオームは隣り合わない。
 * 区間の数は5〜9、幅は重みでばらばらに割り振る（極端に細い・太いものも出る）。
 */
function rollBiomeLayout(rng: SeededRng, width: number): BiomeSegment[] {
  const others: SurfaceBiomeId[] = ["riverbank", "wetland", "temperate_forest", "highland"];
  for (let attempt = 0; attempt < 200; attempt++) {
    const count = rng.int(5, 9);
    const seq: SurfaceBiomeId[] = [];
    const used: Partial<Record<SurfaceBiomeId, number>> = {};
    const townAt = rng.int(0, count - 1);
    let ok = true;
    for (let i = 0; i < count; i++) {
      if (i === townAt) {
        if (seq[i - 1] === "town_plains") { ok = false; break; }
        seq.push("town_plains");
        continue;
      }
      const cands = others.filter((b) => b !== seq[i - 1] && (used[b] ?? 0) < 2);
      if (cands.length === 0) { ok = false; break; }
      const b = rng.pick(cands);
      used[b] = (used[b] ?? 0) + 1;
      seq.push(b);
    }
    if (!ok) continue;
    // 川辺は最低1つ（川は目印の1つ）。森か町に木が生えるので木は足りる
    if (!seq.includes("riverbank")) continue;
    const minSum = seq.reduce((n, b) => n + BIOME_MIN_W[b], 0);
    if (minSum > width - 6) continue;
    // 余りの幅を重み（0.2〜3.0）で配る：区間の大きさがシードごとに大きく変わる
    const weights = seq.map(() => 0.2 + Math.pow(rng.next(), 1.6) * 2.8);
    const wSum = weights.reduce((n, w) => n + w, 0);
    const spare = width - minSum;
    const widths = seq.map((b, i) => BIOME_MIN_W[b] + Math.floor((spare * weights[i]) / wSum));
    widths[widths.length - 1] += width - widths.reduce((n, w) => n + w, 0);
    const segs: BiomeSegment[] = [];
    let x = 0;
    for (let i = 0; i < seq.length; i++) {
      segs.push({ biome: seq[i], start: x, end: x + widths[i] - 1 });
      x += widths[i];
    }
    // 町は世界の端に寄りすぎない（序盤の洞窟が伸びる余地を残す）。町の区間自体はどこにあってもよい
    const town = segs.find((g) => g.biome === "town_plains")!;
    if (Math.min(town.end - 12, width - 1 - SPAWN_EDGE) < Math.max(town.start + 12, SPAWN_EDGE)) continue;
    return segs;
  }
  // ここには来ない想定（念のための最小構成）
  const w5 = Math.floor(width / 5);
  return (["wetland", "riverbank", "town_plains", "temperate_forest", "highland"] as SurfaceBiomeId[]).map((biome, i) => ({
    biome,
    start: i * w5,
    end: i === 4 ? width - 1 : i * w5 + w5 - 1,
  }));
}

function rollTreeScale(treeId: TreeId, rng: SeededRng): number {
  const [min, max] = TREE_SCALE_RANGE[treeId];
  return Math.round((min + rng.next() * (max - min)) * 100) / 100;
}

function chooseTreeForSpot(
  biome: SurfaceBiomeId,
  elevation: number,
  rng: SeededRng,
  prevTreeId: TreeId | null,
): TreeId | null {
  const candidates = TREE_CATALOG.filter((t) => {
    if (!t.enabledInAlpha || t.isRare) return false;
    if (!t.spawnBiomes.includes(biome)) return false;
    if (t.minElevation !== undefined && elevation < t.minElevation) return false;
    if (t.maxElevation !== undefined && elevation > t.maxElevation) return false;
    return true;
  });
  if (candidates.length === 0) return null;
  if (candidates.length > 1 && prevTreeId && rng.next() < 0.72) {
    const varied = candidates.filter((t) => t.id !== prevTreeId);
    if (varied.length > 0) return rng.pick(varied).id;
  }
  return rng.pick(candidates).id;
}

function createEmptyInventory(): Inventory {
  const metals = Object.fromEntries(METAL_CATALOG.map((m) => [m.id, 0])) as Record<MetalId, number>;
  const woods = Object.fromEntries(TREE_CATALOG.map((t) => [t.id, 0])) as Record<TreeId, number>;
  return {
    ores: {},
    metals,
    byproducts: {},
    woods,
    blocks: { dirt: 12, stone: 8 },
  };
}

/** 熱水母岩の下のほう（晶洞が出るあたり）の鉱石プール */
const CRYSTAL_ORE_POOL = [
  "quartz",
  "quartz",
  "tourmaline",
  "tourmaline",
  "fluorite",
  "lantern_stone",
  "scheelite",
  "native_gold",
  "chromite",
] as const;

/** 異層（大の世界の5つ目の層。専用の鉱石が決まるまでの仮） */
const ANOMALOUS_ORE_POOL = ["cryo_ore", "cryo_ore", "lantern_stone", "native_gold", "scheelite", "tourmaline"] as const;

interface OreBand {
  minDepth: number;
  maxDepth: number;
  pool: readonly string[];
}

/** 世界の大きさ（ブロック）。小は今までの世界、大は 2026-12-29 の試し（docs/design.md §4 の広げた案） */
export const WORLD_SIZES = {
  small: { width: 320, height: 168 },
  large: { width: 12000, height: 1250 },
} as const;
export type WorldSizeId = keyof typeof WORLD_SIZES;

/** 生成の結果が変わる直しを入れたら上げる（大の世界のセーブは「シード＋差分」なので、版が違うと復元できない） */
export const GEN_VERSION = 4;
/** これより前の版のセーブは復元できない。2＝露頭も染みもない、3＝露頭だけある。ほかは同じ */
export const GEN_VERSION_MIN = 2;

/** 縦方向の決まり（地表からの深さ、ブロック単位） */
interface DepthProfile {
  baseSurfaceY: number;
  /** 地表の高さの上限（y の最小値） */
  minSurfaceY: number;
  /** 地層の境目：石→堆積岩→熱水母岩→深成岩→硬床 */
  sedimentary: number;
  hydrothermal: number;
  plutonic: number;
  floor: number;
}
const SMALL_DEPTHS: DepthProfile = {
  baseSurfaceY: 40, minSurfaceY: 14, sedimentary: 30, hydrothermal: 64, plutonic: 100, floor: 120,
};
/** 5つの層：石200／堆積岩200／熱水母岩250（下のほうに晶洞）／深成岩200／（硬床25）／異層 約200 */
const LARGE_DEPTHS: DepthProfile = {
  baseSurfaceY: 140, minSurfaceY: 40, sedimentary: 200, hydrothermal: 400, plutonic: 650, floor: 850,
};
/** 硬床の厚さ。ここは洞窟で抜けない */
const LARGE_FLOOR_THICKNESS = 25;

/** 大の世界の鉱石の帯：1つの地層の中を上・中・下などに分け、少しずつ中身を変える */
const LARGE_ORE_ZONES: readonly OreBand[] = [
  { minDepth: 5, maxDepth: 15, pool: SHALLOW_ORE_POOL },
  { minDepth: 16, maxDepth: 80, pool: MID_UPPER_ORE_POOL },
  { minDepth: 81, maxDepth: 199, pool: MID_LOWER_ORE_POOL },
  { minDepth: 200, maxDepth: 299, pool: SEDIMENTARY_MID_POOL },
  { minDepth: 300, maxDepth: 399, pool: DEEP_UPPER_ORE_POOL },
  { minDepth: 400, maxDepth: 459, pool: HYDRO_UPPER_ORE_POOL },
  { minDepth: 460, maxDepth: 519, pool: HYDRO_MID_ORE_POOL },
  { minDepth: 520, maxDepth: 569, pool: HYDRO_DEEP_ORE_POOL },
  { minDepth: 570, maxDepth: 649, pool: CRYSTAL_ORE_POOL },
  { minDepth: 650, maxDepth: 749, pool: PLUTONIC_UPPER_ORE_POOL },
  { minDepth: 750, maxDepth: 849, pool: PLUTONIC_LOWER_ORE_POOL },
  { minDepth: 875, maxDepth: 1090, pool: ANOMALOUS_ORE_POOL },
];

/** 大の世界のバイオームの並び：1区間 110〜300 マス。同じものは隣り合わない。町は1つで、世界の中ほど */
function rollLargeBiomeLayout(rng: SeededRng, width: number): BiomeSegment[] {
  const others: SurfaceBiomeId[] = ["riverbank", "wetland", "temperate_forest", "highland"];
  const segs: BiomeSegment[] = [];
  const townFrom = Math.floor(width * (0.35 + rng.next() * 0.3));
  let hasTown = false;
  for (let x = 0; x < width; ) {
    const prev = segs[segs.length - 1]?.biome;
    const isTown = !hasTown && x >= townFrom;
    const biome: SurfaceBiomeId = isTown ? "town_plains" : rng.pick(others.filter((b) => b !== prev));
    if (isTown) hasTown = true;
    let end = x + rng.int(110, 300) - 1;
    if (width - 1 - end < 110) end = width - 1;
    segs.push({ biome, start: x, end });
    x = end + 1;
  }
  return segs;
}

/** 地域ごとの地形タイプ */
type TerrainKind = "plains" | "hills" | "rugged" | "mountain" | "mesa";

export function generateWorld(seed: number, width = 320, height = 168, genVersion = GEN_VERSION): WorldState {
  const rng = new SeededRng(seed);
  const large = height >= 600;
  const D = large ? LARGE_DEPTHS : SMALL_DEPTHS;
  const { baseSurfaceY, minSurfaceY } = D;
  /** 小の世界の地表（y=40）を基準に書かれた高さを、この世界の地表に合わせてずらす量 */
  const yo = baseSurfaceY - 40;
  /** 横幅が小の世界の何倍か（地表に置く物の数に使う） */
  const wMul = width / WORLD_SIZES.small.width;
  /** 地下の広さが小の世界の何倍か（洞窟の数に使う） */
  const areaMul = (width * (height - baseSurfaceY)) / (WORLD_SIZES.small.width * 128);
  const count = (small: number, largeCount: () => number) => (large ? Math.max(1, Math.round(largeCount())) : small);
  /** 大の世界の地層の境目（列ごとの行。地表の形とは別にゆるく波打つ） */
  const bound = {
    sedimentary: new Int32Array(width),
    hydrothermal: new Int32Array(width),
    plutonic: new Int32Array(width),
    floor: new Int32Array(width),
  };
  /** 洞窟を掘ってよい所か（小：硬床の手前まで。大：硬床の層だけは抜かない） */
  const caveOk = (tx: number, ty: number, smallMax: number) =>
    large
      ? ty < bound.floor[tx] - 4 || (ty >= bound.floor[tx] + LARGE_FLOOR_THICKNESS + 3 && ty < height - 20)
      : ty - surfaceY[tx] < smallMax;
  // バイオームの並び・数・幅（シードごと）
  const layout = large ? rollLargeBiomeLayout(rng, width) : rollBiomeLayout(rng, width);
  const biomeOfCol: SurfaceBiomeId[] = new Array(width);
  for (const seg of layout) for (let x = seg.start; x <= seg.end; x++) biomeOfCol[x] = seg.biome;
  const townSeg = layout.find((g) => g.biome === "town_plains")!;
  // スポーン位置：町の区間の中のどこか（区間の端から12マス以上内側）
  const spawnLo = Math.max(townSeg.start + 12, SPAWN_EDGE);
  const spawnTx = rng.int(spawnLo, Math.max(spawnLo, Math.min(townSeg.end - 12, width - 1 - SPAWN_EDGE)));
  const furnaceTx = spawnTx - 3;
  const anvilTx = spawnTx + 3;
  const townMinTx = spawnTx - 8;
  const townMaxTx = spawnTx + 7;

  // 0) 序盤洞窟の入口計画（シードごとに 入口の側・町からの距離・入口の形・洞窟の伸びる向き が変わる）
  // 地表の起伏・丘・入口は水盆（川・湿地池・森の泉）の予定範囲とは重ねない
  // 1b') 地表水盆（川・湿地池・森の泉）の横の位置を、バイオームの区間ごとに先に決める
  const waterBasins: WaterBasinSpec[] = [];
  const newBasin = (kind: WaterBasinSpec["kind"], startTx: number, endTx: number, maxDepth: number, bedRock: "sand" | "dirt", bedThickness: number): WaterBasinSpec => ({
    kind, startTx, endTx, maxDepth, bedRock, bedThickness, rimY: baseSurfaceY, waterSurfaceY: baseSurfaceY + 1,
  });
  for (const seg of layout) {
    const lo = Math.max(13, seg.start + 4);
    const hi = Math.min(width - 14, seg.end - 4);
    const room = hi - lo + 1;
    if (seg.biome === "riverbank" && room >= 22) {
      // 川：区間のどこか（中央とは限らない）。幅22〜26、深さ6〜7
      const w = Math.min(room, rng.int(22, 26));
      const s0 = rng.int(lo, hi - w + 1);
      waterBasins.push(newBasin("river", s0, s0 + w - 1, rng.int(6, 7), "sand", 3));
    } else if (seg.biome === "wetland" && room >= 12) {
      // 湿地池：区間の広さに応じて1〜3個
      const maxPonds = Math.max(1, Math.min(large ? 12 : 3, Math.floor(room / 26)));
      const n = large ? maxPonds : rng.int(1, maxPonds);
      let x = lo;
      for (let k = 0; k < n; k++) {
        const w = large ? rng.int(12, 24) : rng.int(10, 15);
        const left = hi - x + 1;
        if (left < w) break;
        const slack = left - w - (n - k - 1) * 16;
        const s0 = x + (slack > 0 ? rng.int(0, Math.min(slack, large ? 8 : 20)) : 0);
        if (s0 + w - 1 > hi) break;
        waterBasins.push(newBasin("wetland_pond", s0, s0 + w - 1, rng.int(2, 3), "dirt", 2));
        x = s0 + w + 6;
      }
    } else if (seg.biome === "temperate_forest" && room >= 12 && rng.next() < 0.75) {
      const w = Math.min(room, rng.int(10, 14));
      const s0 = rng.int(lo, hi - w + 1);
      waterBasins.push(newBasin("forest_spring", s0, s0 + w - 1, rng.int(2, 3), "sand", 2));
    }
  }
  // 町が水盆にかかったら、その水盆は取り除く（町は平地）
  for (let i = waterBasins.length - 1; i >= 0; i--) {
    const wb = waterBasins[i];
    if (wb.endTx >= townMinTx - 3 && wb.startTx <= townMaxTx + 3) waterBasins.splice(i, 1);
  }
  // 洞窟の入口・丘を置ける範囲：町を含み、左右の一番近い水盆の手前まで
  let featureMinTx = 10;
  let featureMaxTx = width - 11;
  for (const wb of waterBasins) {
    if (wb.endTx < townMinTx) featureMinTx = Math.max(featureMinTx, wb.endTx + 6);
    if (wb.startTx > townMaxTx) featureMaxTx = Math.min(featureMaxTx, wb.startTx - 6);
  }
  const entranceRoll = rng.next();
  const rolledKind: StarterEntranceKind =
    entranceRoll < 0.4 ? "ramp" : entranceRoll < 0.7 ? "hillside" : "sinkhole";
  // 入口の側はランダム。選んだ側で洞窟が伸ばせないときだけ、もう片側も試す
  const firstSide: 1 | -1 = rng.next() < 0.5 ? 1 : -1;
  const hillRise = rng.int(9, 13);
  const rolledPlateau = rng.int(6, 14);
  // 入口の手前（洞窟と逆側）に平らな足場 padBefore マス。丘の横穴なら洞窟の向きに丘が続く
  const padBefore = 4;
  const preferAway = rng.next() < 0.6;
  let entranceKind: StarterEntranceKind = rolledKind;
  let mouthSide: 1 | -1 = firstSide;
  let hillLen = 0;
  let hillMargin = 0;
  let caveDir: 1 | -1 = firstSide;
  let mouthTx = Number.NaN;
  let planSlack = -Infinity;
  // 水盆を無視すれば洞窟が伸ばせる案（水盆のほうをどける最後の手段）
  let edgeOnly: { kind: StarterEntranceKind; side: 1 | -1; hLen: number; hMargin: number; dir: 1 | -1; mouth: number } | null = null;
  // 水盆の範囲と、その下を潜るのに必要な床の深さ（保守的な見積もり）
  const predictedBasinZones = waterBasins.map((wb) => ({
    min: wb.startTx - 2,
    max: wb.endTx + 2,
    req: (wb.kind === "river" ? 66 : 58) + yo,
  }));
  for (const side of [firstSide, -firstSide as 1 | -1]) {
    let kind: StarterEntranceKind = rolledKind;
    let plateau = rolledPlateau;
    if (kind === "hillside") {
      // 町と地表計画範囲の端の間に丘が収まらないときは丘を短くし、それでも無理なら坂道の入口にする
      const sideSpace = side > 0 ? featureMaxTx - townMaxTx : townMinTx - featureMinTx;
      const fitPlateau = sideSpace - padBefore - 3 - hillRise * 2;
      if (fitPlateau < 3) kind = "ramp";
      else plateau = Math.min(plateau, fitPlateau);
    }
    const hLen = kind === "hillside" ? hillRise * 2 + plateau : 0;
    const hMargin = kind === "hillside" ? Math.ceil((hillRise + 6) / 2) * 2 + 2 : 0;
    // 向き d に洞窟を伸ばせる余裕（負なら足りない）：世界の端までの長さと、水盆の下へ潜る助走距離
    const dirSlack = (m: number, d: number) => {
      if (Number.isNaN(m)) return -Infinity;
      const room = d > 0 ? width - 8 - m : m - 7;
      let slack = room - 110;
      for (const z of predictedBasinZones) {
        const dist = d > 0 ? z.min - m : m - z.max;
        if (dist < 0) continue;
        // 2列で1段降りる前提で、入口の高さ（最悪 y=35）から必要な深さまで降りる距離
        const need = 2 * (z.req - 35 - yo) + hMargin + 4;
        slack = Math.min(slack, dist - need);
      }
      return slack;
    };
    // 町へ向かう洞窟では、空に開いた入口部分（坂の前半・縦穴・丘）が町にかからない距離が必要
    const openLenTowardTown = kind === "hillside" ? hLen : kind === "sinkhole" ? 34 : 26;
    const rollMouth = (d: 1 | -1): number => {
      const towardTown = d !== side;
      const minGap = towardTown ? openLenTowardTown + 4 : 5;
      const outer = towardTown ? padBefore : hLen; // 町と反対側に張り出す長さ
      const farEdge = side > 0 ? featureMaxTx - outer : featureMinTx + outer;
      const maxGap = Math.min(Math.max(rng.int(40, 110), minGap), side > 0 ? farEdge - townMaxTx : townMinTx - farEdge);
      if (maxGap < minGap) return Number.NaN;
      const gap = rng.int(minGap, maxGap);
      return side > 0 ? townMaxTx + gap : townMinTx - gap;
    };
    // 洞窟は町から離れる向きか、町の下へ潜り込む向き
    const d0: 1 | -1 = preferAway ? side : (-side as 1 | -1);
    let bestDir = d0;
    let bestMouth = rollMouth(d0);
    let bestSlack = dirSlack(bestMouth, d0);
    // 足りなければ距離の振り直し → 向きの反転 の順に試す（固定の配置には戻さない）
    for (let attempt = 0; attempt < 10 && bestSlack < 0; attempt++) {
      const d = (attempt < 4 ? d0 : -d0) as 1 | -1;
      const m = rollMouth(d);
      const sl = dirSlack(m, d);
      if (!edgeOnly && !Number.isNaN(m) && (d > 0 ? width - 8 - m : m - 7) >= 110) {
        edgeOnly = { kind, side, hLen, hMargin, dir: d, mouth: m };
      }
      if (sl > bestSlack) {
        bestSlack = sl;
        bestDir = d;
        bestMouth = m;
      }
    }
    if (bestSlack > planSlack) {
      planSlack = bestSlack;
      entranceKind = kind;
      mouthSide = side;
      hillLen = hLen;
      hillMargin = hMargin;
      caveDir = bestDir;
      mouthTx = bestMouth;
    }
    if (planSlack >= 0) break;
  }
  if (planSlack < 0 && edgeOnly) {
    entranceKind = edgeOnly.kind;
    mouthSide = edgeOnly.side;
    hillLen = edgeOnly.hLen;
    hillMargin = edgeOnly.hMargin;
    caveDir = edgeOnly.dir;
    mouthTx = edgeOnly.mouth;
  }
  if (Number.isNaN(mouthTx)) {
    // どちらの側も収まらない（まれ）：町から離れる向き・最小距離
    caveDir = mouthSide;
    mouthTx = mouthSide > 0 ? townMaxTx + 5 : townMinTx - 5;
  }
  // 序盤の洞窟が伸びる先（入口から130マス）に、潜る助走が足りない水盆があれば取り除く。
  // 保証（町→洞窟→最初の鉱石）のために水盆の方をどける。固定の配置には戻さない
  for (let i = waterBasins.length - 1; i >= 0; i--) {
    const wb = waterBasins[i];
    const dist = caveDir > 0 ? wb.startTx - 2 - mouthTx : mouthTx - wb.endTx - 2;
    if (dist < -4 || dist > 130) continue;
    const req = (wb.kind === "river" ? 66 : 58) + yo;
    const need = 2 * (req - 35 - yo) + hillMargin + 4;
    if (dist < need) waterBasins.splice(i, 1);
  }

  // 1) 地表地形の生成（町は完全な平地、町外はスムーズステップで滑らかな起伏へ接続）
  // 起伏の強さ・波長・丘や窪地の配置もシードごとに変える
  const biomes: SurfaceBiomeId[] = [];
  const surfaceY: number[] = [];
  const phase1 = rng.next() * Math.PI * 2;
  const phase2 = rng.next() * Math.PI * 2;
  const phase3 = rng.next() * Math.PI * 2;
  const freqScale1 = 0.6 + rng.next() * 0.8;
  const freqScale2 = 0.6 + rng.next() * 0.8;

  // 地域ごとの地形タイプ：世界を幅40〜90の区間に分け、区間ごとに 平原／丘陵／起伏の激しい土地／山／台地 を割り当てる
  const terrainKinds: TerrainKind[] = [];
  const regionStarts: number[] = [];
  const regionAmp: number[] = [];
  const reliefFeatures: { cx: number; h: number; w: number; mesa?: boolean }[] = [];
  const isFeatureBlocked = (cx: number, margin: number) =>
    (cx > townMinTx - margin && cx < townMaxTx + margin) || Math.abs(cx - mouthTx) < margin + 4;
  /** 山・台地の大きさ：大の世界は約2.4倍 */
  const rs = large ? 2.4 : 1;
  const addRelief = (f: { cx: number; h: number; w: number; mesa?: boolean }) =>
    reliefFeatures.push(large ? { ...f, h: Math.round(f.h * rs), w: Math.round(f.w * rs) } : f);
  for (let start = 0; start < width; ) {
    const len = large ? rng.int(100, 240) : rng.int(40, 90);
    const roll = rng.next();
    const kind: TerrainKind =
      roll < 0.2 ? "plains" : roll < 0.45 ? "hills" : roll < 0.62 ? "rugged" : roll < 0.84 ? "mountain" : "mesa";
    terrainKinds.push(kind);
    regionStarts.push(start);
    regionAmp.push(kind === "plains" ? 0.2 : kind === "hills" ? 1.0 : kind === "rugged" ? 2.4 : kind === "mountain" ? 0.9 : 0.4);
    const end = Math.min(width - 1, start + len - 1);
    const mid = Math.floor((start + end) / 2);
    if (kind === "mountain") {
      // 1〜2峰の山（高さ12〜24）
      const peaks = rng.int(1, 2);
      for (let p = 0; p < peaks; p++) {
        const cx = rng.int(start + 6, Math.max(start + 6, end - 6));
        if (isFeatureBlocked(cx, 22 * rs)) continue;
        addRelief({ cx, h: -rng.int(12, 24), w: rng.int(9, 17) });
      }
    } else if (kind === "mesa") {
      // 台地：上が平らな高まり（高さ6〜12、幅18〜36）
      const cx = mid + rng.int(-8, 8);
      if (!isFeatureBlocked(cx, 26 * rs)) addRelief({ cx, h: -rng.int(6, 12), w: rng.int(9, 18), mesa: true });
    } else if (kind === "rugged") {
      const n = rng.int(2, 4);
      for (let p = 0; p < n; p++) {
        const cx = rng.int(start, end);
        if (isFeatureBlocked(cx, 16 * rs)) continue;
        addRelief({ cx, h: rng.next() < 0.6 ? -rng.int(4, 10) : rng.int(2, 5), w: rng.int(4, 9) });
      }
    } else if (kind === "hills") {
      const n = rng.int(1, 2);
      for (let p = 0; p < n; p++) {
        const cx = rng.int(start, end);
        if (isFeatureBlocked(cx, 16 * rs)) continue;
        addRelief({ cx, h: -rng.int(3, 8), w: rng.int(8, 16) });
      }
    }
    start = end + 1;
  }
  const ampAt = (tx: number): number => {
    // 区間の境目10マスで滑らかに切り替える
    let r = 0;
    while (r + 1 < regionStarts.length && regionStarts[r + 1] <= tx) r++;
    const next = r + 1 < regionStarts.length ? r + 1 : r;
    const toNext = next !== r ? regionStarts[next] - tx : Infinity;
    if (toNext <= 10) {
      const t = smoothstep(10, 0, toNext) * 0.5;
      return regionAmp[r] * (1 - t) + regionAmp[next] * t;
    }
    const fromStart = tx - regionStarts[r];
    if (r > 0 && fromStart < 10) {
      const t = 0.5 + smoothstep(0, 10, fromStart) * 0.5;
      return regionAmp[r - 1] * (1 - t) + regionAmp[r] * t;
    }
    return regionAmp[r];
  };

  const maxAllowedSy = large ? baseSurfaceY + 12 : Math.max(18, Math.min(height - 35, height - 123));

  for (let tx = 0; tx < width; tx++) {
    const b = biomeOfCol[tx];
    biomes.push(b);
    // バイオームごとの標高傾向（+は低い地形、-は高い地形）。境目は前後12マスでならす
    let elevSum = 0;
    let elevN = 0;
    for (let k = -12; k <= 12; k += 3) {
      const x = Math.max(0, Math.min(width - 1, tx + k));
      elevSum += BIOME_ELEV[biomeOfCol[x]];
      elevN++;
    }
    const biomeOffset = elevSum / elevN;

    // 複数波長の滑らかな起伏
    const wave =
      (Math.sin(tx * 0.055 * freqScale1 + phase1) * 1.45 +
        Math.cos(tx * 0.12 * freqScale2 + phase2) * 0.75 +
        Math.sin(tx * 0.23 + phase3) * 0.3) *
      ampAt(tx);
    let relief = 0;
    for (const f of reliefFeatures) {
      const d = (tx - f.cx) / f.w;
      // 台地は上が平らで縁が急な形、それ以外はなだらかな山形
      relief += f.mesa ? f.h * (1 - smoothstep(0.8, 1.15, Math.abs(d))) : f.h * Math.exp(-d * d);
    }

    const distFromTown =
      tx < townMinTx ? townMinTx - tx : tx > townMaxTx ? tx - townMaxTx : 0;
    const townBlend = smoothstep(0, 10, distFromTown);

    let offset = Math.round((biomeOffset + wave + relief) * townBlend);
    // town_plains ではヒッコリー（minElevation: -1）も混ざるよう低すぎないように抑制
    if (b === "town_plains" && offset > 1) {
      offset = 1;
    }
    if (tx >= townMinTx && tx <= townMaxTx) {
      offset = 0;
    }
    surfaceY.push(Math.max(minSurfaceY, Math.min(maxAllowedSy, baseSurfaceY + offset)));
  }

  // 入口の足場の高さ：自然な高さを使うが、町との間を段差1以下で必ず歩いて繋げられる範囲に収める
  // 足場・丘（固定する列）の中で町に一番近い列と町の端との距離
  const lockA = mouthTx - caveDir * padBefore;
  const lockB = mouthTx + caveDir * hillLen;
  const nearestLocked = mouthSide > 0 ? Math.min(lockA, lockB) : Math.max(lockA, lockB);
  const gapToTown = mouthSide > 0 ? nearestLocked - townMaxTx : townMinTx - nearestLocked;
  const padSlack = Math.max(0, gapToTown - 2);
  const mouthSy = Math.max(
    Math.max(35 + yo, baseSurfaceY - padSlack),
    Math.min(baseSurfaceY + Math.min(padSlack, 3), Math.max(35 + yo, surfaceY[mouthTx])),
  );
  const lockedCols = new Uint8Array(width);
  for (let tx = townMinTx; tx <= townMaxTx; tx++) {
    lockedCols[tx] = 1;
  }
  // 足場：入口の手前（洞窟と逆側）padBefore マス＋入口列
  for (let i = -padBefore; i <= 0; i++) {
    const tx = mouthTx + caveDir * i;
    if (tx < 1 || tx >= width - 1) continue;
    surfaceY[tx] = mouthSy;
    lockedCols[tx] = 1;
  }
  // 丘の横穴：入口から洞窟の向きへ 1マス1段で盛り上がる丘を作る
  if (entranceKind === "hillside") {
    for (let k = 1; k <= hillLen; k++) {
      const tx = mouthTx + caveDir * k;
      if (tx < 1 || tx >= width - 1) break;
      const up = Math.min(k, hillRise, hillLen - k + 1);
      surfaceY[tx] = Math.max(minSurfaceY, mouthSy - up);
      lockedCols[tx] = 1;
    }
  }

  // 隣接列の段差が必ず1以下に収まるよう平滑化（固定列は動かさない）
  const smoothSurface = () => {
    for (let pass = 0; pass < 40; pass++) {
      let adjusted = false;
      for (let tx = 1; tx < width; tx++) {
        if (lockedCols[tx]) continue;
        const prev = surfaceY[tx - 1];
        if (surfaceY[tx] > prev + 1) {
          surfaceY[tx] = prev + 1;
          adjusted = true;
        } else if (surfaceY[tx] < prev - 1) {
          surfaceY[tx] = prev - 1;
          adjusted = true;
        }
      }
      for (let tx = width - 2; tx >= 0; tx--) {
        if (lockedCols[tx]) continue;
        const next = surfaceY[tx + 1];
        if (surfaceY[tx] > next + 1) {
          surfaceY[tx] = next + 1;
          adjusted = true;
        } else if (surfaceY[tx] < next - 1) {
          surfaceY[tx] = next - 1;
          adjusted = true;
        }
      }
      if (!adjusted) break;
    }
  };
  smoothSurface();

  // 水盆の両岸と町〜洞窟入口を固定し、周囲地形の段差が1以下になるよう再平滑化
  for (const basin of waterBasins) {
    const leftRim = surfaceY[Math.max(0, basin.startTx - 1)];
    const rightRim = surfaceY[Math.min(width - 1, basin.endTx + 1)];
    const rimY = Math.max(15, Math.min(maxAllowedSy, Math.round((leftRim + rightRim) / 2)));
    basin.rimY = rimY;
    basin.waterSurfaceY = rimY + 1;
    const spanMin = Math.max(1, basin.startTx - 2);
    const spanMax = Math.min(width - 2, basin.endTx + 2);
    for (let tx = spanMin; tx <= spanMax; tx++) {
      surfaceY[tx] = rimY;
      if (tx >= basin.startTx - 1 && tx <= basin.endTx + 1) {
        lockedCols[tx] = 1;
      }
    }
  }

  smoothSurface();

  // 2) タイルおよび背景壁（backwall）の初期生成（縦168対応・5段階の地下地層）
  const tiles = new TileStore(width * height); // 初期値は空気・背景壁なし
  const idx = (tx: number, ty: number) => ty * width + tx;

  /** ゆるい波（-1..1 くらい）。周期の違う3つの波を重ねる */
  const makeWave = (period: number) => {
    const p1 = rng.next() * 6.28, p2 = rng.next() * 6.28, p3 = rng.next() * 6.28;
    const k = 6.28 / period;
    return (x: number) => 0.55 * Math.sin(x * k + p1) + 0.3 * Math.sin(x * k * 2.3 + p2) + 0.15 * Math.sin(x * k * 6.1 + p3);
  };
  if (large) {
    // 地層の境目：地表の山の形は3割だけ写し、層ごとに別々の波でうねらせる（厚さも場所で変わる）
    for (const [key, amp, period] of [
      ["sedimentary", 34, 900],
      ["hydrothermal", 42, 1300],
      ["plutonic", 40, 1100],
      ["floor", 22, 1600],
    ] as const) {
      const wave = makeWave(period);
      for (let tx = 0; tx < width; tx++) {
        bound[key][tx] = Math.round(baseSurfaceY + D[key] + (surfaceY[tx] - baseSurfaceY) * 0.3 + wave(tx) * amp);
      }
    }
  }
  const soilWave = large ? makeWave(120) : () => 0;
  /** 地表の下の土の厚さ（大の世界は場所で5〜8、小の世界は今までどおり3） */
  const soilDepth = (tx: number): number => {
    if (!large) return 3;
    const b = biomes[tx];
    const base = b === "temperate_forest" || b === "wetland" ? 7 : b === "highland" ? 5.4 : 6.2;
    return Math.max(5, Math.min(8, Math.round(base + soilWave(tx) * 1.6)));
  };
  for (let tx = 0; tx < width; tx++) {
    const sy = surfaceY[tx];
    const b = biomes[tx];
    const soil = soilDepth(tx);
    const soilRock: RockId = b === "riverbank" ? "sand" : large && b === "wetland" ? "mud" : "dirt";
    const yS = large ? bound.sedimentary[tx] : sy + D.sedimentary;
    const yH = large ? bound.hydrothermal[tx] : sy + D.hydrothermal;
    const yP = large ? bound.plutonic[tx] : sy + D.plutonic;
    const yF = large ? bound.floor[tx] : sy + D.floor;
    for (let ty = 0; ty < height; ty++) {
      const depth = ty - sy;
      if (depth < 0) {
        tiles.set(idx(tx, ty), { rock: "air", backwall: "none" });
      } else if (depth === 0) {
        tiles.set(idx(tx, ty), {
          rock: soilRock === "dirt" ? "grass" : soilRock,
          backwall: "none",
        });
      } else if (depth <= soil) {
        tiles.set(idx(tx, ty), {
          rock: soilRock,
          backwall: "dirt",
        });
      } else if (depth === soil + 1) {
        // 深さ4は石ブロックだが、地表から5マス未満のため背景壁は土壁
        tiles.set(idx(tx, ty), { rock: "stone", backwall: "dirt" });
      } else if (ty < yS) {
        // 序盤帯：石（硬さ5）
        tiles.set(idx(tx, ty), { rock: "stone", backwall: "stone" });
      } else if (ty < yH) {
        // 堆積岩帯（硬さ10）
        tiles.set(idx(tx, ty), { rock: "sedimentary", backwall: "stone" });
      } else if (ty < yP) {
        // 熱水母岩帯（硬さ15）
        tiles.set(idx(tx, ty), { rock: "hydrothermal", backwall: "stone" });
      } else if (ty < yF) {
        // 深成岩帯（硬さ40）
        tiles.set(idx(tx, ty), { rock: "plutonic", backwall: "stone" });
      } else if (large && ty >= yF + LARGE_FLOOR_THICKNESS) {
        // 異層（硬さ76）
        tiles.set(idx(tx, ty), { rock: "anomalous", backwall: "stone" });
      } else {
        // 深層硬床（硬さ72・鉱石なし）
        tiles.set(idx(tx, ty), { rock: "hardmode_floor", backwall: "stone" });
      }
    }
  }

  // 2b) 地表水盆の掘削と水充填（空光が川底まで届くよう backwall="none"、底4マス以上不透水保証）
  for (const basin of waterBasins) {
    const bWidth = basin.endTx - basin.startTx + 1;
    const { rimY, waterSurfaceY } = basin;
    for (let i = 0; i < bWidth; i++) {
      const tx = basin.startTx + i;
      const t = (i + 0.5) / bWidth;
      const shaped = Math.round(basin.maxDepth * Math.pow(Math.sin(Math.PI * t), 0.72));
      const waterDepth =
        i === 0 || i === bWidth - 1
          ? 1
          : Math.max(1, Math.min(basin.maxDepth, shaped));
      const bedY = Math.min(height - 10, waterSurfaceY + waterDepth);

      // 岸ライン(rimY)〜川底手前までを空洞化し、backwall="none" にする
      for (let ty = rimY; ty < bedY; ty++) {
        const tile = tiles.at(idx(tx, ty));
        tile.rock = "air";
        tile.oreId = undefined;
        tile.backwall = "none";
        if (ty >= waterSurfaceY) {
          tile.water = ty === waterSurfaceY ? 0.85 : 1.0;
        } else if (tile.water !== undefined) {
          tile.water = undefined;
        }
      }

      // 川底・池底の敷材（川は砂3マス、湿地池は土2マス、森の泉は砂2マス）
      for (let k = 0; k < basin.bedThickness; k++) {
        const ty = bedY + k;
        if (ty >= height - 2) break;
        const tile = tiles.at(idx(tx, ty));
        tile.rock = basin.bedRock;
        tile.oreId = undefined;
        if (tile.water !== undefined) tile.water = undefined;
        tile.backwall = "dirt";
      }

      // 敷材の下にも不透水層（合計4マス以上、敷材下にも最低4マス）を保証
      const impermRows = Math.max(4, basin.bedThickness + 4);
      for (let k = basin.bedThickness; k < impermRows; k++) {
        const ty = bedY + k;
        if (ty >= height - 2) break;
        const tile = tiles.at(idx(tx, ty));
        if (tile.rock === "air") {
          tile.rock = basin.bedRock === "sand" ? "dirt" : "stone";
          if (tile.water !== undefined) tile.water = undefined;
        }
      }
    }
  }

  /** 列ごとの、水盆を守るために掘ってはいけない一番下の行（水盆がない列は -1） */
  const basinGuardY = new Int32Array(width).fill(-1);
  for (const basin of waterBasins) {
    const limit = basin.waterSurfaceY + basin.maxDepth + 6;
    for (let tx = Math.max(0, basin.startTx - 4); tx <= Math.min(width - 1, basin.endTx + 4); tx++) {
      basinGuardY[tx] = Math.max(basinGuardY[tx], limit);
    }
  }
  const isUnderWaterBasinProtection = (tx: number, ty: number): boolean =>
    tx >= 0 && tx < width && ty <= basinGuardY[tx];

  // 3) 洞窟の掘削（地表開口の空端のみ backwall="none"、地表より下は backwall を維持）
  const carveAir = (tx: number, ty: number) => {
    if (tx < 1 || tx >= width - 1 || ty < 1 || ty >= height - 2) return;
    if (isUnderWaterBasinProtection(tx, ty)) return;
    const t = tiles.at(idx(tx, ty));
    t.rock = "air";
    t.oreId = undefined;
    if (t.water !== undefined) t.water = undefined;
    if (ty <= surfaceY[tx]) {
      t.backwall = "none";
    }
  };

  // 3a) 序盤洞窟：入口（坂道／丘の横穴／縦穴）→ 中継広間 → 横穴 → 自然空洞 → 下層への坂 → 堆積岩帯入口広間
  // 1本道で、床の段差は「2列で1段」以下・天井クリアランス7以上を全区間で守る。向きは caveDir（左右どちらも）
  interface StarterCol {
    tx: number;
    ceil: number;
    floor: number;
    k: number;
  }
  const starterCols: StarterCol[] = [];
  const starterColsAt: StarterCol[][] = Array.from({ length: width }, () => []);
  const carveStarterCol = (tx: number, ceilY: number, floorY: number) => {
    if (tx < 2 || tx >= width - 3) return false;
    const clampedFloor = Math.min(height - 6, floorY);
    const clampedCeil = Math.max(1, ceilY);
    for (let ty = clampedCeil; ty < clampedFloor; ty++) {
      carveAir(tx, ty);
    }
    const col: StarterCol = { tx, ceil: clampedCeil, floor: clampedFloor, k: starterCols.length };
    starterCols.push(col);
    starterColsAt[tx].push(col);
    return true;
  };

  // 水盆の保護範囲（carveAir が削らない領域）の下をくぐるための必要床高さ。
  // 洞窟の進む向きに沿って「2列で1段」の傾きで前倒しし、手前から余裕を持って潜れるようにする
  const basinBottomAt = new Int16Array(width).fill(-1);
  for (const basin of waterBasins) {
    const bottom = basin.waterSurfaceY + basin.maxDepth + 6;
    for (let tx = Math.max(0, basin.startTx - 4); tx <= Math.min(width - 1, basin.endTx + 4); tx++) {
      basinBottomAt[tx] = Math.max(basinBottomAt[tx], bottom);
    }
  }
  const minFloorEnv = new Float32Array(width);
  {
    const order: number[] = [];
    for (let i = 0; i < width; i++) order.push(caveDir > 0 ? width - 1 - i : i);
    let carry = 0;
    for (const tx of order) {
      let req = basinBottomAt[tx] >= 0 ? basinBottomAt[tx] + 8 : 0;
      // 町の下をくぐるときは天井が町の地面を抜かないよう深さ13以上を保つ
      if (tx >= townMinTx - 1 && tx <= townMaxTx + 1) req = Math.max(req, surfaceY[tx] + 13);
      carry = Math.max(req, carry - 0.5);
      minFloorEnv[tx] = carry;
    }
  }
  const envAhead = (tx: number) => {
    // 水盆・町の下の必要深さに加えて、地表から屋根3＋高さ7（＝深さ10）以上をなるべく保つ
    let best = 0;
    for (const dk of [0, 1, 2]) {
      const t = tx + caveDir * dk;
      if (t < 0 || t >= width) continue;
      best = Math.max(best, Math.ceil(minFloorEnv[t]), surfaceY[t] + 10);
    }
    return best;
  };
  const ceilFor = (tx: number, wanted: number, roof: number, floor: number) => {
    let c = Math.max(surfaceY[tx] + roof, wanted);
    // 地表の窪みの下などで屋根を残すと天井が低くなりすぎるときは、地表まで開けた切り通しにする
    if (floor - c < 7) c = Math.min(surfaceY[tx], wanted);
    if (basinBottomAt[tx] >= 0) c = Math.max(c, basinBottomAt[tx] + 1);
    return c;
  };

  let cursorTx = mouthTx;
  const atEdge = () => cursorTx < 5 || cursorTx > width - 6;
  const advance = () => {
    cursorTx += caveDir;
  };

  // --- 入口 ---
  let curFloor: number;
  const entranceStartK = 0;
  if (entranceKind === "ramp") {
    // 地表の坂道：最初の数列は空に開き、その先は屋根付きの下り坂
    const slopeLength = rng.int(18, 30);
    const openSkyCols = rng.int(5, 10);
    curFloor = mouthSy + 1;
    for (let k = 0; k < slopeLength && !atEdge(); k++) {
      const sy = surfaceY[cursorTx];
      curFloor = Math.max(mouthSy + 1 + Math.floor(k / 2), Math.ceil(minFloorEnv[cursorTx]));
      const roofCeil = Math.max(sy + 2, curFloor - 7);
      const ceil = k < openSkyCols || curFloor - roofCeil < 7 ? Math.min(sy, mouthSy) : roofCeil;
      carveStarterCol(cursorTx, ceil, curFloor);
      advance();
    }
  } else if (entranceKind === "sinkhole") {
    // 縦穴：空に開いた段々の穴を降り、底の崖の根元に横穴が口を開ける
    const pitDepth = rng.int(9, 12);
    const pitCols = pitDepth * 2;
    curFloor = mouthSy + 1;
    for (let k = 0; k < pitCols && !atEdge(); k++) {
      const sy = surfaceY[cursorTx];
      curFloor = Math.max(mouthSy + 1 + Math.floor(k / 2), Math.ceil(minFloorEnv[cursorTx]));
      carveStarterCol(cursorTx, Math.min(sy, mouthSy), curFloor);
      advance();
    }
    // 穴の底（平ら3〜5列、空に開いたまま）
    const bottomCols = rng.int(3, 5);
    for (let k = 0; k < bottomCols && !atEdge(); k++) {
      carveStarterCol(cursorTx, Math.min(surfaceY[cursorTx], mouthSy), curFloor);
      advance();
    }
  } else {
    // 丘の横穴：足場の高さのまま丘の斜面へ水平に入り、丘の中で下り坂になる
    curFloor = mouthSy;
    const flatCols = hillRise + rng.int(1, 5);
    for (let k = 0; k < flatCols && !atEdge(); k++) {
      if (envAhead(cursorTx) > curFloor + Math.floor((flatCols - k) / 2)) break;
      const sy = surfaceY[cursorTx];
      const tunnelTop = curFloor - 6;
      const ceil = sy > tunnelTop - 2 ? Math.min(sy, tunnelTop) : tunnelTop;
      carveStarterCol(cursorTx, ceil, curFloor);
      advance();
    }
    const slopeCols = rng.int(18, 28);
    const slopeTop = curFloor;
    for (let k = 0; k < slopeCols && !atEdge(); k++) {
      const sy = surfaceY[cursorTx];
      curFloor = Math.max(slopeTop + 1 + Math.floor(k / 2), Math.ceil(minFloorEnv[cursorTx]));
      // 丘の下り斜面で屋根が薄くなるところは天井を下げずに地表まで開ける
      const roofCeil = curFloor - 7;
      const ceil = roofCeil < sy + 2 ? Math.min(sy, roofCeil) : roofCeil;
      carveStarterCol(cursorTx, ceil, curFloor);
      advance();
    }
  }
  // 入口が浅すぎる（坂が短い等）ときは、広間に入る前に深さ12付近まで下る
  {
    const wantFloor = () => surfaceY[cursorTx] + rng.int(11, 14);
    const target = wantFloor();
    let run = 0;
    while (curFloor < target && !atEdge()) {
      if (run >= 1) {
        curFloor += 1;
        run = 0;
      } else run++;
      curFloor = Math.max(curFloor, Math.ceil(minFloorEnv[cursorTx]));
      carveStarterCol(cursorTx, ceilFor(cursorTx, curFloor - 7, 2, curFloor), curFloor);
      advance();
    }
  }
  const entranceEndK = starterCols.length - 1;

  // 部屋（広間・空洞）：床はほぼ平らで、天井はドーム＋でこぼこ
  const carveRoom = (roomW: number, extraHeight: number, bumpy: boolean) => {
    let prevCeil = Number.NaN;
    let flat = 2;
    for (let i = 0; i < roomW && !atEdge(); i++) {
      const env = envAhead(cursorTx);
      if (env > curFloor && flat >= 1) {
        curFloor += 1;
        flat = 0;
      } else if (bumpy && flat >= 2 && i > 1 && i < roomW - 2 && rng.next() < 0.25) {
        // 床の小さな起伏（1段）
        const dir = rng.next() < 0.5 ? 1 : -1;
        if (dir < 0 && curFloor - 1 >= env) curFloor -= 1;
        else curFloor += 1;
        flat = 0;
      } else flat++;
      curFloor = Math.max(curFloor, Math.ceil(minFloorEnv[cursorTx]));
      const t = (i + 0.5) / roomW;
      const dome = Math.round(Math.sin(Math.PI * t) * extraHeight);
      let wanted = curFloor - 7 - dome - (bumpy ? rng.int(0, 1) : 0);
      if (!Number.isNaN(prevCeil)) wanted = Math.max(prevCeil - 2, Math.min(prevCeil + 2, wanted));
      const ceil = ceilFor(cursorTx, wanted, 3, curFloor);
      prevCeil = ceil;
      carveStarterCol(cursorTx, ceil, curFloor);
      advance();
    }
  };

  // --- 中継広間 ---
  const chamberStartK = starterCols.length;
  carveRoom(rng.int(10, 18), rng.int(1, 3), false);
  const chamberEndK = starterCols.length - 1;

  // 洞窟全体を世界の端までに収めるため、残りの長さで横穴・空洞の長さを調整
  const remainingCols = () => (caveDir > 0 ? width - 8 - cursorTx : cursorTx - 7);

  // --- 横穴（緩やかな起伏、2列で1段まで） ---
  const tunnelStartK = starterCols.length;
  {
    const wantLen = rng.int(16, 36);
    const tunnelLength = Math.max(8, Math.min(wantLen, remainingCols() - 70));
    const minY = curFloor - 2;
    const maxY = curFloor + rng.int(2, 6);
    let flatRun = 2;
    for (let i = 0; i < tunnelLength && !atEdge(); i++) {
      const env = envAhead(cursorTx);
      if (flatRun >= 2) {
        if (curFloor < env) {
          curFloor += 1;
          flatRun = 0;
        } else if (flatRun >= 2 && tunnelLength - i > 3) {
          const roll = rng.next();
          const syNext = surfaceY[Math.max(0, Math.min(width - 1, cursorTx + caveDir))];
          if (roll < 0.3 && curFloor < Math.max(maxY, env)) {
            curFloor += 1;
            flatRun = 0;
          } else if (roll < 0.5 && curFloor > minY && curFloor - 1 >= Math.max(env, syNext + 10)) {
            curFloor -= 1;
            flatRun = 0;
          }
        }
      }
      flatRun++;
      curFloor = Math.max(curFloor, Math.ceil(minFloorEnv[cursorTx]));
      const height7 = rng.next() < 0.2 ? 8 : 7;
      carveStarterCol(cursorTx, ceilFor(cursorTx, curFloor - height7, 3, curFloor), curFloor);
      advance();
    }
  }

  // --- 自然空洞 ---
  carveRoom(Math.max(8, Math.min(rng.int(10, 17), remainingCols() - 50)), rng.int(2, 4), true);
  const cavernEndK = starterCols.length - 1;

  // --- 下層への坂（2列で1段、深さ27〜29付近の堆積岩帯入口まで） ---
  {
    const lowerTargetDepth = rng.int(27, 29);
    const refTx = Math.max(4, Math.min(width - 5, cursorTx + caveDir * 18));
    const targetFloor = Math.max(curFloor + 6, Math.min(height - 16, surfaceY[refTx] + lowerTargetDepth));
    const maxCols = Math.max(10, remainingCols() - 14);
    let s = 0;
    const start = curFloor;
    while (curFloor < targetFloor && s < maxCols && !atEdge()) {
      curFloor = Math.max(start + 1 + Math.floor(s / 2), Math.ceil(minFloorEnv[cursorTx]));
      carveStarterCol(cursorTx, ceilFor(cursorTx, curFloor - 7, 4, curFloor), curFloor);
      advance();
      s++;
    }
  }

  // --- 堆積岩帯入口広間 ---
  carveRoom(Math.max(6, Math.min(rng.int(10, 14), remainingCols() - 2)), rng.int(1, 2), true);
  void entranceStartK;

  const isNearStarterCave = (tx: number, ty: number): boolean => {
    for (let dx = -3; dx <= 3; dx++) {
      const nx = tx + dx;
      if (nx < 0 || nx >= width) continue;
      for (const c of starterColsAt[nx]) {
        if (ty >= c.ceil - 4 && ty <= c.floor + 5) return true;
      }
    }
    return false;
  };

  // 3a') 地表の裂け目と、別の洞窟網（地表から入れる口を含む）。数・形・密度はシードごとに大きく変わる
  // 町〜序盤洞窟入口の間の地表と、序盤洞窟のまわりには穴を開けない（序盤の道を壊さない）
  const corridorPts = [
    townMinTx - 6,
    townMaxTx + 6,
    mouthTx - caveDir * (padBefore + 3),
    mouthTx + caveDir * (hillLen + 3),
  ];
  const corridorMin = Math.min(...corridorPts);
  const corridorMax = Math.max(...corridorPts);
  const nearBasin = (tx: number, margin: number) => {
    for (const b of waterBasins) if (tx >= b.startTx - margin && tx <= b.endTx + margin) return true;
    return false;
  };
  const surfaceOpenOk = (tx: number, margin: number) =>
    tx > 6 && tx < width - 7 && (tx < corridorMin - margin || tx > corridorMax + margin) && !nearBasin(tx, margin);
  const carveIfAllowed = (tx: number, ty: number) => {
    if (tx < 3 || tx >= width - 3) return;
    const depth = ty - surfaceY[tx];
    if (!caveOk(tx, ty, 116)) return;
    if (tx >= townMinTx - 4 && tx <= townMaxTx + 4 && depth < 30) return;
    if (tx >= corridorMin && tx <= corridorMax && depth < 6) return;
    if (isNearStarterCave(tx, ty)) return;
    carveAir(tx, ty);
  };

  // 洞窟の作風（シードごと）：トンネルの太さ・曲がり具合・長さ・横長か縦長か、ポケットの数と大きさ
  const caveStyle = {
    tunnelR: 0.9 + rng.next() * 1.8, // 細い〜太い
    wiggle: 0.15 + rng.next() * 0.8, // まっすぐ〜くねくね
    lengthMul: 0.5 + rng.next() * 1.6,
    flatness: 0.45 + rng.next() * 0.85, // 小さいほど横に長く平たい
    pocketCountMul: 0.3 + rng.next() * 1.7,
    pocketSizeMul: 0.6 + rng.next() * 1.4,
  };

  /** 大の世界で、地下のどこか（硬床の層を除く）の深さを広さに比例して選ぶ */
  const rollLargeDepth = (min: number): number => {
    const upper = D.floor - 12 - min;
    const lowerFrom = D.floor + LARGE_FLOOR_THICKNESS + 12;
    const lower = height - baseSurfaceY - 40 - lowerFrom;
    const r = rng.next() * (upper + lower);
    return Math.floor(r < upper ? min + r : lowerFrom + r - upper);
  };

  /** 洞窟の多さの地図（0..1）。密集地帯と空白地帯を作る。横320・縦110ほどの升の値をなめらかにつなぐ */
  const denseCols = Math.ceil(width / 320) + 2;
  const denseRows = Math.ceil(height / 110) + 2;
  const denseGrid = large ? Float32Array.from({ length: denseCols * denseRows }, () => rng.next()) : new Float32Array(0);
  const caveDenseAt = (x: number, y: number): number => {
    const gx = x / 320, gy = y / 110;
    const ix = Math.floor(gx), iy = Math.floor(gy);
    const u = smoothstep(0, 1, gx - ix), v = smoothstep(0, 1, gy - iy);
    const g = (a: number, b: number) => denseGrid[Math.min(denseRows - 1, b) * denseCols + Math.min(denseCols - 1, a)];
    const top = g(ix, iy) * (1 - u) + g(ix + 1, iy) * u;
    const bot = g(ix, iy + 1) * (1 - u) + g(ix + 1, iy + 1) * u;
    return smoothstep(0.3, 0.78, top * (1 - v) + bot * v);
  };
  /** 大の世界で洞窟を始める場所を選ぶ（密集地帯に寄せる） */
  const pickCaveSpot = (margin: number, minDepth: number): { cx: number; depth: number } => {
    let cx = 0, depth = 0;
    for (let k = 0; k < 24; k++) {
      cx = rng.int(margin, width - 1 - margin);
      depth = rollLargeDepth(minDepth);
      if (rng.next() < 0.02 + caveDenseAt(cx, surfaceY[cx] + depth)) break;
    }
    return { cx, depth };
  };

  // 裂け目（幅3〜10、深さ14〜50、壁はでこぼこ）：0〜5本
  const chasmCount = count([0, 0, 1, 1, 2, 3, 4, 5][rng.int(0, 7)], () => wMul * (0.3 + rng.next() * 0.6));
  let chasmsMade = 0;
  for (let attempt = 0; attempt < 30 * Math.max(1, Math.ceil(wMul)) && chasmsMade < chasmCount; attempt++) {
    const cx = rng.int(8, width - 9);
    if (!surfaceOpenOk(cx, 8)) continue;
    const w0 = rng.int(3, 10);
    const depth = large ? rng.int(20, 150) : rng.int(14, 50);
    let left = cx - Math.floor(w0 / 2);
    let right = left + w0 - 1;
    const top = Math.min(surfaceY[left], surfaceY[right]);
    for (let d = 0; d <= depth; d++) {
      const ty = top + d;
      // 下ほど細く、壁は1マスずつ揺らぐ
      if (d > 1 && rng.next() < 0.6) left += rng.int(-1, 1);
      if (d > 1 && rng.next() < 0.6) right += rng.int(-1, 1);
      if (d > depth * 0.4 && right - left > 1 && rng.next() < 0.35) {
        if (rng.next() < 0.5) left++;
        else right--;
      }
      if (right - left < 1) right = left + 1;
      // 口は少し広がった漏斗形
      const flare = d < 4 ? 4 - d : 0;
      for (let tx = left - flare; tx <= right + flare; tx++) {
        if (!surfaceOpenOk(tx, 4)) continue;
        for (let yy = Math.min(ty, surfaceY[tx]); yy <= ty; yy++) carveIfAllowed(tx, yy);
      }
    }
    chasmsMade++;
  }

  // 洞窟網（ミミズ状のトンネル）：密度は まばら／ふつう／穴だらけ
  const densityRoll = rng.next();
  const caveDensity = densityRoll < 0.3 ? "sparse" : densityRoll < 0.75 ? "normal" : "dense";
  const smallWorms =
    caveDensity === "sparse" ? rng.int(0, 3) : caveDensity === "normal" ? rng.int(3, 7) : rng.int(7, 14);
  // 大の世界は1本ずつが長く太いので、広さの割に本数は少なめ
  const wormCount = count(
    smallWorms,
    () =>
      (areaMul * (caveDensity === "sparse" ? 1 : caveDensity === "normal" ? 1.7 : 2.6)) /
      // 太くて長い作風のシードでは本数を減らし、掘る所が残るようにする
      Math.max(1, (caveStyle.tunnelR * caveStyle.lengthMul) / 2.2),
  );
  const surfaceEntranceTarget = count([0, 1, 1, 2, 2, 3, 4, 5, 6][rng.int(0, 8)], () => wMul * (0.8 + rng.next() * 0.8));
  /** トンネルが跳ね返る深さ（浅い側・深い側）。硬床より下のトンネルは下だけで回る */
  let wormLo = large ? 32 : 10;
  let wormHi = large ? D.floor - 12 : 108;
  /** トンネルごとの太さの倍率（大の世界は人が歩ける太さを中心に、細いものから大きいものまで） */
  let wormR = 1;
  let surfaceEntrances = 0;
  const digWorm = (sx: number, sy: number, angle: number, length: number, fromSurface: boolean, branchBudget: number) => {
    let x = sx;
    let y = sy;
    let a = angle;
    let r = caveStyle.tunnelR * wormR * (0.8 + rng.next() * 0.5);
    length = Math.round(length * caveStyle.lengthMul);
    for (let step = 0; step < length; step++) {
      const ix = Math.round(x);
      const iy = Math.round(y);
      if (ix < 4 || ix > width - 5) break;
      const depth = iy - surfaceY[ix];
      const ri = Math.ceil(r);
      for (let dy = -ri; dy <= ri; dy++) {
        for (let dx = -ri; dx <= ri; dx++) {
          if (dx * dx + dy * dy > r * r) continue;
          const tx = ix + dx;
          const ty = iy + dy;
          if (tx < 3 || tx >= width - 3 || ty < 2 || ty >= height - 3) continue;
          // 地表の口以外では地表近く（深さ6未満）を削らない
          if (!(fromSurface && step < 14) && ty - surfaceY[tx] < 6) continue;
          // 大の世界：地表から入る道のほかは、浅い所（深さ22未満）を空けない（歩く地面のすぐ下が穴だらけになるのを防ぐ）
          if (large && !(fromSurface && step < 90) && ty - surfaceY[tx] < 22) continue;
          if (fromSurface && step < 14 && !surfaceOpenOk(tx, 2)) continue;
          carveIfAllowed(tx, ty);
        }
      }
      // 向きのゆらぎ。浅すぎ・深すぎは跳ね返す
      a += (rng.next() - 0.5) * caveStyle.wiggle;
      if (!(fromSurface && step < 14) && depth < wormLo) a += Math.sin(a) < 0.2 ? 0.25 * Math.sign(Math.cos(a) || 1) : 0;
      if (depth < wormLo && Math.sin(a) < 0.25 && !(fromSurface && step < 14)) a = Math.atan2(0.6, Math.cos(a));
      if (depth > wormHi && Math.sin(a) > -0.2) a = Math.atan2(-0.6, Math.cos(a));
      r = Math.max(0.9, Math.min(caveStyle.tunnelR * wormR * 1.6 + 0.4, r + (rng.next() - 0.5) * 0.35));
      x += Math.cos(a);
      y += Math.sin(a) * caveStyle.flatness;
      if (branchBudget > 0 && step > 10 && rng.next() < 0.025) {
        branchBudget--;
        digWorm(x, y, a + (rng.next() < 0.5 ? 1 : -1) * (0.8 + rng.next() * 0.8), Math.floor(length * 0.5), false, 0);
      }
    }
  };
  const setWorm = (startDepth: number) => {
    if (!large) return;
    wormR = Math.min(0.8 + rng.next() * rng.next() * 2.2, 4.2 / caveStyle.tunnelR);
    const below = startDepth > D.floor;
    wormLo = below ? D.floor + LARGE_FLOOR_THICKNESS + 10 : 32;
    wormHi = below ? height - baseSurfaceY - 40 : D.floor - 12;
  };
  for (let i = 0; i < wormCount; i++) {
    const wantSurface = surfaceEntrances < surfaceEntranceTarget;
    if (wantSurface) {
      let placed = false;
      for (let attempt = 0; attempt < 20 && !placed; attempt++) {
        const cx = rng.int(8, width - 9);
        if (!surfaceOpenOk(cx, 6)) continue;
        const dir = rng.next() < 0.5 ? 1 : -1;
        const angle = Math.atan2(1, dir * (0.3 + rng.next() * 0.9));
        setWorm(0);
        digWorm(cx, surfaceY[cx] - 1, angle, large ? rng.int(120, 420) : rng.int(60, 180), true, rng.int(0, 2));
        surfaceEntrances++;
        placed = true;
      }
      if (placed) continue;
    }
    const spot = large ? pickCaveSpot(8, 40) : null;
    const cx = spot ? spot.cx : rng.int(8, width - 9);
    const startDepth = spot ? spot.depth : rng.int(18, 100);
    setWorm(startDepth);
    const cy = surfaceY[cx] + startDepth;
    digWorm(cx, cy, rng.next() * Math.PI * 2, large ? rng.int(80, 360) : rng.int(50, 160), false, rng.int(0, 3));
  }
  // 地表の口の数が足りなければ追加の短い口を掘る（地表から入れる洞窟の数をシードの目標どおりにする）
  for (let attempt = 0; attempt < 30 * Math.max(1, Math.ceil(wMul)) && surfaceEntrances < surfaceEntranceTarget; attempt++) {
    const cx = rng.int(8, width - 9);
    if (!surfaceOpenOk(cx, 6)) continue;
    const dir = rng.next() < 0.5 ? 1 : -1;
    setWorm(0);
    digWorm(cx, surfaceY[cx] - 1, Math.atan2(1, dir * (0.3 + rng.next() * 0.9)), rng.int(40, 90), true, 1);
    surfaceEntrances++;
  }

  // 3b) ワールド地下全体（深さ15〜112）に自然な小〜中規模の洞窟ポケット群を生成
  const pockets: { cx: number; cy: number; rx: number; ry: number }[] = [];
  const undergroundSpan = Math.max(40, height - baseSurfaceY);
  const pocketScale = (caveDensity === "sparse" ? 0.6 : caveDensity === "dense" ? 1.35 : 1) * caveStyle.pocketCountMul;
  // 大の世界は広いぶん差が効きすぎるので、小さな洞窟の多さと大きさに上限を置く（穴だらけで掘る所がなくなるのを防ぐ）
  const pocketSizeMul = large ? Math.min(1.5, caveStyle.pocketSizeMul) : caveStyle.pocketSizeMul;
  const targetPockets = Math.max(
    4,
    Math.round(((width * undergroundSpan) / 1150) * (large ? Math.min(0.9, pocketScale) * 0.5 : pocketScale)),
  );

  // 近くのポケットだけを調べるための升目（大の世界は数千個になるので総当たりしない）
  const pocketGrid = new Map<number, { cx: number; cy: number; rx: number; ry: number }[]>();
  const PG = 40;
  const pocketCrowded = (cx: number, cy: number): boolean => {
    const gx = Math.floor(cx / PG);
    const gy = Math.floor(cy / PG);
    for (let y = gy - 1; y <= gy + 1; y++) {
      for (let x = gx - 1; x <= gx + 1; x++) {
        const list = pocketGrid.get(y * 4096 + x);
        if (list?.some((p) => Math.abs(p.cx - cx) < 8 + p.rx && Math.abs(p.cy - cy) < 5 + p.ry)) return true;
      }
    }
    return false;
  };
  for (let attempt = 0; attempt < targetPockets * 6 && pockets.length < targetPockets; attempt++) {
    const pSpot = large ? pickCaveSpot(12, 32) : null;
    const cx = pSpot ? pSpot.cx : rng.int(12, width - 13);
    const sy = surfaceY[cx];
    const minDepth = 15;
    const maxDepth = Math.min(110, height - sy - 8);
    if (maxDepth < minDepth + 4) continue;

    // 浅・中・深の各層にバランスよく分布させる
    const layerSlot = pockets.length % 3;
    const bandLow =
      layerSlot === 0
        ? minDepth
        : layerSlot === 1
          ? Math.min(maxDepth, 46)
          : Math.min(maxDepth, 80);
    const bandHigh =
      layerSlot === 0
        ? Math.min(maxDepth, 46)
        : layerSlot === 1
          ? Math.min(maxDepth, 80)
          : maxDepth;
    const depth = pSpot ? pSpot.depth : bandLow < bandHigh ? rng.int(bandLow, bandHigh) : rng.int(minDepth, maxDepth);
    const cy = sy + depth;

    // 町の真下（浅〜中層）、序盤洞窟の周囲、水盆直下は避ける
    if (cx >= townMinTx - 4 && cx <= townMaxTx + 4 && depth < 32) continue;
    if (isNearStarterCave(cx, cy)) continue;
    if (isUnderWaterBasinProtection(cx, cy - 4)) continue;

    // 他のポケットと近すぎないよう間隔を保つ
    if (pocketCrowded(cx, cy)) continue;

    // 大の世界：小さな穴から広間まで、大きさをばらつかせる
    const vary = large ? 0.55 + rng.next() * rng.next() * 2.6 : 1;
    const rx = Math.max(2, Math.round(vary * (depth >= 60 ? rng.int(5, 8) : rng.int(4, 7)) * pocketSizeMul));
    const ry = Math.max(2, Math.round((large ? vary * (0.8 + rng.next() * 0.7) : 1) * (depth >= 60 ? rng.int(2, 4) : rng.int(2, 3)) * pocketSizeMul));
    const lobeDx = rng.int(-3, 3);
    const lobeDy = rng.int(-1, 1);

    for (let dx = -rx - 3; dx <= rx + 3; dx++) {
      const tx = cx + dx;
      if (tx < 3 || tx >= width - 3) continue;
      const colSy = surfaceY[tx];
      for (let dy = -ry - 2; dy <= ry + 2; dy++) {
        const ty = cy + dy;
        // 地表付近・深層硬床(depth >= 116)・町直下・序盤洞窟周辺・水盆直下は削らない
        if (ty < colSy + (large ? 24 : 12) || ty >= height - 4 || !caveOk(tx, ty, 116)) continue;
        if (tx >= townMinTx - 2 && tx <= townMaxTx + 2 && ty - colSy < 28) continue;
        if (isNearStarterCave(tx, ty)) continue;
        if (isUnderWaterBasinProtection(tx, ty)) continue;

        const d1 = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        const ldx = dx - lobeDx;
        const ldy = dy - lobeDy;
        const d2 = (ldx * ldx) / Math.max(4, (rx - 1) * (rx - 1)) + (ldy * ldy) / (ry * ry);
        if (d1 <= 1.0 || d2 <= 0.88) {
          carveAir(tx, ty);
        }
      }
    }
    const pocket = { cx, cy, rx, ry };
    if (large && rng.next() < 0.7) {
      // 近くの空洞と、人が通れる太さ（高さ4〜5）の曲がった道でつなぐ
      let near: { cx: number; cy: number } | null = null;
      let best = 70 * 70;
      const gx = Math.floor(cx / PG), gy = Math.floor(cy / PG);
      for (let y = gy - 2; y <= gy + 2; y++) for (let x = gx - 2; x <= gx + 2; x++) {
        for (const q of pocketGrid.get(y * 4096 + x) ?? []) {
          const d = (q.cx - cx) ** 2 + (q.cy - cy) ** 2;
          if (d < best) { best = d; near = q; }
        }
      }
      if (near) {
        const len = Math.max(1, Math.hypot(near.cx - cx, near.cy - cy));
        const bend = (rng.next() - 0.5) * len * 0.5;
        const nx = -(near.cy - cy) / len, ny = (near.cx - cx) / len;
        const ph = rng.next() * 6.28;
        for (let k = 0; k <= len; k++) {
          const t = k / len;
          const off = Math.sin(t * Math.PI) * bend + Math.sin(k * 0.35 + ph) * 1.2;
          const px = cx + (near.cx - cx) * t + nx * off;
          const py = cy + (near.cy - cy) * t + ny * off;
          const r = 2.1 + Math.sin(k * 0.21 + ph) * 0.4;
          for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
            if (dx * dx + dy * dy > r * r) continue;
            const tx = Math.round(px) + dx, ty = Math.round(py) + dy;
            if (tx < 3 || tx >= width - 3 || ty >= height - 4 || ty - surfaceY[tx] < 24) continue;
            carveIfAllowed(tx, ty);
          }
        }
      }
    }
    pockets.push(pocket);
    const gk = Math.floor(cy / PG) * 4096 + Math.floor(cx / PG);
    const cell = pocketGrid.get(gk);
    if (cell) cell.push(pocket);
    else pocketGrid.set(gk, [pocket]);
  }

  // 3c) 大空洞（0〜3個。横20〜60・縦10〜26のでこぼこな大部屋）
  const cavernTarget = count([0, 0, 1, 1, 1, 2, 3][rng.int(0, 6)], () => areaMul * (0.25 + rng.next() * 0.25));
  let caverns = 0;
  /** 晶洞（熱水母岩の下のほうの、壁が結晶で埋まった空洞）。鉱石を置いたあとに壁を結晶にする */
  const geodes: { cx: number; cy: number; rx: number; ry: number }[] = [];
  for (let attempt = 0; attempt < 40 * Math.max(1, Math.ceil(areaMul / 8)) && caverns < cavernTarget; attempt++) {
    const cSpot = large ? pickCaveSpot(80, 60) : null;
    const cx = cSpot ? cSpot.cx : rng.int(30, width - 31);
    const rx = large ? rng.int(16, 76) : rng.int(10, 30);
    const ry = large ? Math.min(rng.int(8, 30), Math.round(rx * 0.7)) : rng.int(5, 13);
    const cy = surfaceY[cx] + (cSpot ? Math.max(cSpot.depth, 30 + ry) : rng.int(30 + ry, 100 - ry));
    // 大の世界の大空洞の3つに1つは、底に水がたまった地底湖
    const lakeY = large && rng.next() < 0.34 ? cy + Math.round(ry * 0.2) : Infinity;
    if (cx + rx >= townMinTx - 4 && cx - rx <= townMaxTx + 4 && cy - ry - surfaceY[cx] < 34) continue;
    const phaseA = rng.next() * 6.28;
    const phaseB = rng.next() * 6.28;
    for (let dx = -rx; dx <= rx; dx++) {
      const tx = cx + dx;
      if (tx < 4 || tx >= width - 4) continue;
      // 天井と床を波打たせる（床は平らめ、天井はつらら状に）
      const edge = Math.sqrt(Math.max(0, 1 - (dx * dx) / (rx * rx)));
      // 大の世界は大きいので、ゆるい波に短いつらら（まばら）を混ぜる
      const ceilShape = large
        ? 0.82 + 0.12 * Math.sin(dx * 0.11 + phaseA) + 0.06 * Math.sin(dx * 0.37 + phaseB) - (rng.next() < 0.12 ? rng.next() * 0.35 : 0)
        : 0.75 + 0.25 * Math.sin(dx * 0.45 + phaseA);
      const top = Math.round(cy - ry * edge * ceilShape - (rng.next() < 0.2 ? 1 : 0));
      const bot = Math.round(cy + ry * edge * (0.55 + 0.15 * Math.sin(dx * 0.3 + phaseB)));
      for (let ty = top; ty <= bot; ty++) {
        if (ty - surfaceY[tx] < (large ? 24 : 14) || !caveOk(tx, ty, 114)) continue;
        if (isNearStarterCave(tx, ty) || isUnderWaterBasinProtection(tx, ty)) continue;
        carveAir(tx, ty);
        if (ty >= lakeY) tiles.at(idx(tx, ty)).water = 1;
      }
    }
    caverns++;
  }

  if (large) {
    // 晶洞：熱水母岩の下 100 マスほどの範囲に、横400マスに1つくらい
    const n = Math.round((width / 400) * (0.7 + rng.next() * 0.6));
    for (let k = 0; k < n; k++) {
      const cx = rng.int(60, width - 61);
      const rx = rng.int(9, 24);
      const ry = Math.max(6, Math.round(rx * (0.45 + rng.next() * 0.25)));
      const cy = bound.plutonic[cx] - rng.int(ry + 8, 95);
      for (let dy = -ry; dy <= ry; dy++) {
        for (let dx = -rx; dx <= rx; dx++) {
          if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) <= 1) carveIfAllowed(cx + dx, cy + dy);
        }
      }
      geodes.push({ cx, cy, rx, ry });
    }
  }

  // 3d) 縦穴（0〜4本。地下で上下につながる細い縦の穴、深さ20〜60）
  const shaftTarget = count([0, 0, 1, 2, 3, 4][rng.int(0, 5)], () => areaMul * (0.1 + rng.next() * 0.2));
  let shafts = 0;
  for (let attempt = 0; attempt < 40 * Math.max(1, Math.ceil(areaMul / 8)) && shafts < shaftTarget; attempt++) {
    let x = rng.int(10, width - 11);
    const y0 = surfaceY[x] + (large ? rollLargeDepth(12) : rng.int(12, 50));
    const len = large ? rng.int(30, 160) : rng.int(20, 60);
    let w = large ? rng.int(3, 5) : rng.int(1, 3);
    let drift = 0;
    if (x >= townMinTx - 6 && x <= townMaxTx + 6) continue;
    for (let d = 0; d < len; d++) {
      const ty = y0 + d;
      if (large) {
        // まっすぐな筒にしない：しばらく同じ向きに流れ、太さも変わる
        if (rng.next() < 0.07) drift = (rng.next() - 0.5) * 1.8;
        if (rng.next() < Math.abs(drift)) x += Math.sign(drift);
        if (rng.next() < 0.12) w = Math.max(2, Math.min(7, w + rng.int(-1, 1)));
      } else if (rng.next() < 0.18) x += rng.int(-1, 1);
      for (let k = 0; k < w; k++) {
        const tx = x + k;
        if (tx < 4 || tx >= width - 4 || ty >= height - 4 || ty - surfaceY[tx] < (large ? 24 : 12) || !caveOk(tx, ty, 114)) continue;
        if (isNearStarterCave(tx, ty) || isUnderWaterBasinProtection(tx, ty)) continue;
        carveAir(tx, ty);
      }
    }
    shafts++;
  }

  // 4) 鉱脈生成（4近傍連結 3〜6マス、孤立1〜2マス禁止、厳密な深度帯ルール）
  const DIRS: readonly [number, number][] = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  const hasExternalOreNeighbor = (x: number, y: number, placedSet: Set<number>): boolean => {
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      const nIdx = idx(nx, ny);
      if (placedSet.has(nIdx)) continue;
      if (tiles.at(nIdx).oreId !== undefined) return true;
    }
    return false;
  };

  const placeContiguousVein = (
    cx: number,
    cy: number,
    oreId: string,
    targetSize: number,
    minDepth: number,
    maxDepth: number,
    allowSand = false,
    extraPredicate?: (x: number, y: number) => boolean,
  ): number => {
    const clampedTarget = Math.max(3, Math.min(6, targetSize));

    const canOccupy = (x: number, y: number, placedSet: Set<number>): boolean => {
      if (x < 1 || x >= width - 1 || y < 1 || y >= height - 2) return false;
      const depth = y - surfaceY[x];
      if (depth < minDepth || depth > maxDepth) return false;
      if (extraPredicate && !extraPredicate(x, y)) return false;
      const tIdx = idx(x, y);
      if (placedSet.has(tIdx)) return false;
      const tile = tiles.at(tIdx);
      if (tile.oreId !== undefined) return false;
      if (allowSand) {
        if (tile.rock !== "sand") return false;
      } else {
        if (!isStoneRock(tile.rock) && tile.rock !== "anomalous") return false;
      }
      if (hasExternalOreNeighbor(x, y, placedSet)) return false;
      return true;
    };

    const placed: { x: number; y: number }[] = [];
    const placedSet = new Set<number>();

    if (!canOccupy(cx, cy, placedSet)) return 0;
    placed.push({ x: cx, y: cy });
    placedSet.add(idx(cx, cy));

    while (placed.length < clampedTarget) {
      const frontier: { x: number; y: number }[] = [];
      const seenFrontier = new Set<number>();
      for (const cell of placed) {
        for (const [dx, dy] of DIRS) {
          const nx = cell.x + dx;
          const ny = cell.y + dy;
          const nIdx = idx(nx, ny);
          if (seenFrontier.has(nIdx)) continue;
          seenFrontier.add(nIdx);
          if (canOccupy(nx, ny, placedSet)) {
            frontier.push({ x: nx, y: ny });
          }
        }
      }
      if (frontier.length === 0) break;
      const next = rng.pick(frontier);
      placed.push(next);
      placedSet.add(idx(next.x, next.y));
    }

    // 3マス未満ならロールバックして1マスも配置しない
    if (placed.length < 3) return 0;

    for (const cell of placed) {
      tiles.at(idx(cell.x, cell.y)).oreId = oreId;
    }
    return placed.length;
  };

  const isAdjacentToAir = (x: number, y: number): boolean => {
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      if (tiles.at(idx(nx, ny)).rock === "air") return true;
    }
    return false;
  };

  // 4a) 序盤洞窟の「確実に届く床〜腰高の側壁」（floorY - 3 .. floorY + 1、深さ6〜15）に確定4鉱脈を配置
  // 天井側（floorY - 5 より上）には一切置かず、歩くだけでリーチ5.2以内に4種すべて届くことを保証
  const isStarterFloorReachableCell = (x: number, y: number): boolean => {
    // 自列または隣接列が序盤洞窟なら、その床から高さ3マス以内（床下2マスまで）を許可
    for (const dx of [0, -1, 1]) {
      const nx = x + dx;
      if (nx < 0 || nx >= width) continue;
      for (const c of starterColsAt[nx]) {
        if (y >= c.floor - 3 && y <= c.floor + 2) return true;
      }
    }
    return false;
  };

  // 洞窟の通り道の順番（k）の範囲 [minK, maxK] の床〜低側壁に鉱脈を置く
  const placeStarterCaveVein = (
    oreId: string,
    minK: number,
    maxK: number,
    targetSize: number,
    minDepth = 6,
    maxDepth = 15,
  ): boolean => {
    const floorExposed: { x: number; y: number }[] = [];
    const lowWallExposed: { x: number; y: number }[] = [];
    const floorSub: { x: number; y: number }[] = [];

    for (const c of starterCols) {
      if (c.k < minK || c.k > maxK) continue;
      const tx = c.tx;
      const fy = c.floor;
      const sy = surfaceY[tx];
      for (let ty = fy - 3; ty <= fy + 1; ty++) {
        const d = ty - sy;
        if (d < minDepth || d > maxDepth || ty >= height - 2) continue;
        const tile = tiles.at(idx(tx, ty));
        if (!isStoneRock(tile.rock) || tile.oreId) continue;
        if (ty === fy && tiles.at(idx(tx, ty - 1)).rock === "air") {
          floorExposed.push({ x: tx, y: ty });
        } else if (ty <= fy && isAdjacentToAir(tx, ty)) {
          lowWallExposed.push({ x: tx, y: ty });
        } else if (ty === fy + 1) {
          floorSub.push({ x: tx, y: ty });
        }
      }
      // 隣の列の壁面（洞窟の左右の端の壁）
      for (const dx of [-1, 1]) {
        const nx = tx + dx;
        if (nx < 1 || nx >= width - 1 || starterColsAt[nx].length > 0) continue;
        for (let ty = fy - 3; ty <= fy - 1; ty++) {
          const d = ty - surfaceY[nx];
          if (d < minDepth || d > maxDepth) continue;
          const tile = tiles.at(idx(nx, ty));
          if (!isStoneRock(tile.rock) || tile.oreId) continue;
          lowWallExposed.push({ x: nx, y: ty });
        }
      }
    }

    const tryList = (list: { x: number; y: number }[]): boolean => {
      const pool = [...list];
      while (pool.length > 0) {
        const pickIdx = rng.int(0, pool.length - 1);
        const cand = pool.splice(pickIdx, 1)[0];
        if (
          placeContiguousVein(
            cand.x,
            cand.y,
            oreId,
            targetSize,
            minDepth,
            maxDepth,
            false,
            isStarterFloorReachableCell,
          ) >= 3
        ) {
          return true;
        }
      }
      return false;
    };

    return tryList(floorExposed) || tryList(lowWallExposed) || tryList(floorSub);
  };

  // 4つの区間（入口の後半／入口の終わり〜広間の入り口／広間の前半／広間の後半〜横穴の入り口）に
  // 4種を1つずつ置く。どの区間にどの鉱石が来るかはシードごとに入れ替わる
  const entranceLen = entranceEndK + 1;
  const chamberMidK = Math.floor((chamberStartK + chamberEndK) / 2);
  const starterZones: [number, number][] = [
    [Math.floor(entranceLen * 0.35), Math.max(Math.floor(entranceLen * 0.35), entranceEndK - 6)],
    [Math.max(0, entranceEndK - 5), chamberStartK + 2],
    [chamberStartK, chamberMidK],
    [chamberMidK + 1, tunnelStartK + 4],
  ];
  const starterOres = ["native_copper", "coal", "malachite", "cassiterite"];
  for (let i = starterOres.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [starterOres[i], starterOres[j]] = [starterOres[j], starterOres[i]];
  }
  const upperCaveEndK = Math.min(starterCols.length - 1, cavernEndK);
  starterOres.forEach((oreId, i) => {
    const [minK, maxK] = starterZones[i];
    const size = oreId === "cassiterite" ? rng.int(4, 5) : 5;
    if (placeStarterCaveVein(oreId, minK, maxK, size)) return;
    // 区間で見つからなければ序盤洞窟の上半分全体（深さ6〜15）→ 深さの幅を少し広げて再挑戦
    if (placeStarterCaveVein(oreId, 0, tunnelStartK + 6, size)) return;
    if (placeStarterCaveVein(oreId, 0, upperCaveEndK, size)) return;
    placeStarterCaveVein(oreId, 0, upperCaveEndK, 3, 4, 20);
  });

  // 4b) 川底（river）の川砂に砂錫（cassiterite）を確実に1〜2塊配置＋川岸にも自然配置
  // 小の世界は最初の川だけ、大の世界はすべての川
  const rivers = waterBasins.filter((b) => b.kind === "river");
  for (const riverBasin of large ? rivers : rivers.slice(0, 1)) {
    const targetBedVeins = rng.int(1, 2);
    const bedCols: number[] = [];
    for (let tx = riverBasin.startTx + 2; tx <= riverBasin.endTx - 2; tx++) {
      bedCols.push(tx);
    }
    let placedBedVeins = 0;
    for (let attempt = 0; attempt < 24 && placedBedVeins < targetBedVeins && bedCols.length > 0; attempt++) {
      const pickIdx = rng.int(0, bedCols.length - 1);
      const cx = bedCols.splice(pickIdx, 1)[0];
      const sy = surfaceY[cx];
      let sandTopY = -1;
      for (let d = 1; d <= 12; d++) {
        const ty = sy + d;
        if (ty >= height - 2) break;
        if (tiles.at(idx(cx, ty)).rock === "sand") {
          sandTopY = ty;
          break;
        }
      }
      if (sandTopY !== -1) {
        if (placeContiguousVein(cx, sandTopY, "cassiterite", rng.int(3, 4), 1, 13, true) >= 3) {
          placedBedVeins++;
        }
      }
    }
  }

  for (let tx = 4; tx < width - 4; tx += 11) {
    const cx = tx + rng.int(0, 5);
    if (cx >= width - 3 || biomes[cx] !== "riverbank") continue;
    const sy = surfaceY[cx];
    let sandTopY = -1;
    for (let d = 1; d <= 12; d++) {
      const ty = sy + d;
      if (ty >= height - 2) break;
      if (tiles.at(idx(cx, ty)).rock === "sand") {
        sandTopY = ty;
        break;
      }
    }
    if (sandTopY !== -1) {
      placeContiguousVein(cx, sandTopY, "cassiterite", rng.int(3, 4), 1, 13, true);
    }
  }

  // 4c) 地下全体（stone/sedimentary/hydrothermal/plutonic、深さ5〜119）をジッターグリッドで走査
  // 各セル最大1塊（3〜6マス連結）で石系タイル対鉱石率 5.5%〜7.0% を安定達成
  const smallBands: readonly OreBand[] = [
    // 浅層（深さ5〜15）：銅・錫・石炭のみ厳守
    { minDepth: 5, maxDepth: 15, pool: SHALLOW_ORE_POOL },
    // 石帯下部（深さ16〜24）
    { minDepth: 16, maxDepth: 24, pool: MID_UPPER_ORE_POOL },
    // 石〜堆積岩遷移（深さ25〜34、境界30）
    { minDepth: 25, maxDepth: 34, pool: MID_LOWER_ORE_POOL },
    // 堆積岩上部（深さ35〜44）
    { minDepth: 35, maxDepth: 44, pool: SEDIMENTARY_MID_POOL },
    // 堆積岩中層（深さ45〜54）
    { minDepth: 45, maxDepth: 54, pool: SEDIMENTARY_MID_POOL },
    // 堆積岩下部（深さ55〜63、境界64）
    { minDepth: 55, maxDepth: 63, pool: DEEP_UPPER_ORE_POOL },
    // 熱水母岩上部（深さ64〜72）
    { minDepth: 64, maxDepth: 72, pool: HYDRO_UPPER_ORE_POOL },
    // 熱水母岩中層（深さ73〜81）
    { minDepth: 73, maxDepth: 81, pool: HYDRO_MID_ORE_POOL },
    // 熱水母岩中下部（深さ82〜90）
    { minDepth: 82, maxDepth: 90, pool: HYDRO_MID_ORE_POOL },
    // 熱水母岩下部（深さ91〜99、境界100）
    { minDepth: 91, maxDepth: 99, pool: HYDRO_DEEP_ORE_POOL },
    // 深成岩上部（深さ100〜109）
    { minDepth: 100, maxDepth: 109, pool: PLUTONIC_UPPER_ORE_POOL },
    // 深成岩下部（深さ110〜119、hardmode_floor手前まで）
    { minDepth: 110, maxDepth: 119, pool: PLUTONIC_LOWER_ORE_POOL },
  ];
  // 大の世界：帯を9〜10段ごとに刻み、鉱石の密度を小の世界とそろえる
  const largeBands = (): OreBand[] =>
    LARGE_ORE_ZONES.flatMap((z) => {
      const n = Math.max(1, Math.round((z.maxDepth - z.minDepth + 1) / 9.5));
      const step = (z.maxDepth - z.minDepth + 1) / n;
      return Array.from({ length: n }, (_, k) => ({
        minDepth: z.minDepth + Math.round(k * step),
        maxDepth: z.minDepth + Math.round((k + 1) * step) - 1,
        pool: z.pool,
      }));
    });
  const depthBands = large ? largeBands() : smallBands;

  const isNotStarterCaveCeiling = (x: number, y: number): boolean => {
    for (const c of starterColsAt[x]) {
      if (y >= c.ceil - 3 && y < c.floor - 4) return false;
    }
    return true;
  };

  // 序盤洞窟の上半分（確定鉱脈を置いた区間）の列範囲
  let upperMinTx = width;
  let upperMaxTx = -1;
  for (const c of starterCols) {
    if (c.k < 4 || c.k > tunnelStartK + 4) continue;
    upperMinTx = Math.min(upperMinTx, c.tx);
    upperMaxTx = Math.max(upperMaxTx, c.tx);
  }

  const cellW = 9;
  for (const band of depthBands) {
    for (let cellStartX = 2; cellStartX < width - 3; cellStartX += cellW) {
      const cellEndX = Math.min(width - 3, cellStartX + cellW - 1);

      // 序盤洞窟の壁面エリアは既に確定鉱脈を配置済みなので過密化・天井湧きを防ぐ
      if (
        band.maxDepth <= 15 &&
        cellStartX <= upperMaxTx &&
        cellEndX >= upperMinTx
      ) {
        continue;
      }

      const oreId = rng.pick(band.pool);
      const targetSize = rng.pick(VEIN_SIZE_WEIGHTS);

      for (let tries = 0; tries < 10; tries++) {
        const cx = rng.int(cellStartX, cellEndX);
        const sy = surfaceY[cx];
        const maxLocalDepth = Math.min(band.maxDepth, height - 3 - sy);
        if (maxLocalDepth < band.minDepth) continue;
        const depth = rng.int(band.minDepth, maxLocalDepth);
        const cy = sy + depth;
        if (
          placeContiguousVein(
            cx,
            cy,
            oreId,
            targetSize,
            band.minDepth,
            band.maxDepth,
            false,
            isNotStarterCaveCeiling,
          ) >= 3
        ) {
          break;
        }
      }
    }
  }

  // 4d) 晶洞の壁（厚さ2〜3）を結晶で埋める
  for (const g of geodes) {
    for (let dy = -g.ry - 4; dy <= g.ry + 4; dy++) {
      for (let dx = -g.rx - 4; dx <= g.rx + 4; dx++) {
        const x = g.cx + dx, y = g.cy + dy;
        if (x < 2 || x >= width - 2 || y < 2 || y >= height - 3) continue;
        const t = tiles.at(idx(x, y));
        if (!isStoneRock(t.rock)) continue;
        const e = Math.sqrt((dx * dx) / ((g.rx + 2.5) ** 2) + (dy * dy) / ((g.ry + 2.5) ** 2));
        if (e > 1 || rng.next() > 0.86) continue;
        const r = rng.next();
        t.oreId = r < 0.62 ? "quartz" : r < 0.82 ? "tourmaline" : r < 0.95 ? "fluorite" : "lantern_stone";
      }
    }
  }

  // 4e) 鉱脈の露頭（大の世界だけ）：地表に染みた石が顔を出し、そこから鉱脈が斜めに地下へ続く
  // 緑の染み＝銅（上は孔雀石、深くなると黄銅鉱）、赤茶の焼け＝鉄と硫化鉱物（上は褐鉄鉱、下は赤鉄鉱・黄鉄鉱）
  // 木などの配置を変えないよう、乱数は別に持つ
  const surfaceForbidden = new Uint8Array(width);
  const outcrops: number[] = [];
  if (large && genVersion >= 3) {
    const orng = new SeededRng((seed ^ 0x5bd1e995) >>> 0);
    let starterMin = townMinTx;
    let starterMax = townMaxTx;
    for (const c of starterCols) {
      starterMin = Math.min(starterMin, c.tx);
      starterMax = Math.max(starterMax, c.tx);
    }
    const clearAt = (x: number) =>
      (x < starterMin - 12 || x > starterMax + 12) &&
      !waterBasins.some((b) => x >= b.startTx - 8 && x <= b.endTx + 8) &&
      tiles.at(idx(x, surfaceY[x])).rock !== "air";
    for (let x0 = 30 + orng.int(0, 80); x0 < width - 30; x0 += orng.int(90, 210)) {
      let ok = true;
      for (let x = x0 - 6; x <= x0 + 6; x++) if (!clearAt(x)) ok = false;
      if (!ok) continue;
      const copper = orng.next() < 0.5;
      const stain = copper ? "copper_stain" : "iron_stain";
      const dir = orng.next() < 0.5 ? -1 : 1;
      const slant = 0.25 + orng.next() * 0.8; // 1段下がるごとに横へ動く量
      const reach = orng.int(28, 70); // 鉱脈が届く深さ
      const patch = orng.int(3, 5); // 地表に出る岩の半分の幅
      const phase = orng.next() * 6.28;
      const y0 = surfaceY[x0];
      for (let d = -3; d <= reach; d++) {
        const cx = x0 + dir * slant * Math.max(0, d) + Math.sin(d * 0.22 + phase) * 1.5;
        // 鉱脈は太ったり細ったりしながら、先で細くなって終わる
        const core = Math.max(0.6, (1.5 + Math.sin(d * 0.35 + phase * 2) * 0.8) * (d > reach - 10 ? 0.6 : 1));
        const bare = d < 12 ? patch * (1 - Math.max(0, d) / 20) : 0;
        const span = Math.ceil(Math.max(core + 2, bare));
        for (let x = Math.floor(cx) - span; x <= Math.ceil(cx) + span; x++) {
          const y = y0 + d;
          if (x < 2 || x >= width - 2 || y < surfaceY[x] || y >= height - 3) continue;
          const t = tiles.at(idx(x, y));
          const off = Math.abs(x - cx);
          // 地表の近くは、土をはがして岩を出す
          if (off <= bare + orng.next() * 0.8 && (t.rock === "grass" || t.rock === "dirt" || t.rock === "mud" || t.rock === "sand")) t.rock = "stone";
          if (!isStoneRock(t.rock)) continue;
          const depth = y - surfaceY[x];
          const r = orng.next();
          if (depth >= 3 && off <= core && r < 0.72) {
            const pick = orng.next();
            t.oreId = copper
              ? depth < 35 ? (pick < 0.8 ? "malachite" : "native_copper") : (pick < 0.75 ? "chalcopyrite" : "cuprite")
              : depth < 25 ? (pick < 0.85 ? "limonite" : "pyrite") : (pick < 0.55 ? "hematite" : pick < 0.85 ? "pyrite" : "chalcopyrite");
          } else if (t.oreId === undefined && r < (depth < 12 ? (off <= core + 1.5 ? 0.85 : 0.45) : off <= core + 1.6 ? 0.3 : 0)) {
            t.oreId = stain;
          }
        }
      }
      outcrops.push(x0);
      for (let x = x0 - patch; x <= x0 + patch; x++) surfaceForbidden[x] = 1;
    }
  }

  // 4f) 地下の銅・鉄の鉱脈の一部だけ、まわりの岩も少し染みる（大の世界だけ）。浅いほど多く、2層目の底でなくなる
  if (large && genVersion >= 4) {
    const srng = new SeededRng((seed ^ 0x2c1b3c6d) >>> 0);
    const seen = new Set<number>();
    for (let x = 2; x < width - 2; x++) {
      for (let d = 1; d < D.hydrothermal; d++) {
        const start = idx(x, surfaceY[x] + d);
        const oreId = tiles.at(start).oreId;
        const stain = VEIN_STAIN[oreId ?? ""];
        if (!stain || seen.has(start)) continue;
        // つながった鉱石を1つの鉱脈とみなし、染みるかどうかは鉱脈ごとに決める
        const vein = [start];
        seen.add(start);
        for (let i = 0; i < vein.length; i++) {
          for (const [dx, dy] of DIRS) {
            const n = vein[i] + dx + dy * width;
            if (seen.has(n) || tiles.at(n).oreId !== oreId) continue;
            seen.add(n);
            vein.push(n);
          }
        }
        if (srng.next() >= VEIN_STAIN_SHARE) continue;
        const chance = 0.4 * (1 - d / D.hydrothermal);
        for (const c of vein) {
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (srng.next() >= (dx !== 0 && dy !== 0 ? chance * 0.5 : chance)) continue;
              const t = tiles.at(c + dx + dy * width);
              if (t.oreId === undefined && isStoneRock(t.rock)) t.oreId = stain;
            }
          }
        }
      }
    }
  }

  // 5) 木の生成（ランダム間隔 3〜11・個体差 scale/variant・水中木/浮き木ゼロ）
  for (let tx = 0; tx < width; tx++) {
    const sy = surfaceY[tx];
    if (tiles.at(idx(tx, sy)).rock === "air") {
      if (tx - 1 >= 0) surfaceForbidden[tx - 1] = 1;
      surfaceForbidden[tx] = 1;
      if (tx + 1 < width) surfaceForbidden[tx + 1] = 1;
    }
  }
  for (const basin of waterBasins) {
    for (let tx = Math.max(0, basin.startTx - 1); tx <= Math.min(width - 1, basin.endTx + 1); tx++) {
      surfaceForbidden[tx] = 1;
    }
  }

  const columnHasWater = (tx: number): boolean => {
    // 大の世界は地底湖があるので、地表の近くの水だけを見る
    const bottom = large ? Math.min(height, surfaceY[tx] + 12) : height;
    for (let ty = 0; ty < bottom; ty++) {
      if (tiles.at(idx(tx, ty)).water !== undefined) return true;
    }
    return false;
  };

  const canPlaceTreeAt = (tx: number): boolean => {
    if (tx < 2 || tx >= width - 2) return false;
    if (surfaceForbidden[tx] === 1) return false;
    const sy = surfaceY[tx];
    if (sy <= 1 || sy >= height - 1) return false;
    const ground = tiles.at(idx(tx, sy));
    const above = tiles.at(idx(tx, sy - 1));
    if (ground.rock === "air" || above.rock !== "air") return false;
    if (ground.water !== undefined || above.water !== undefined) return false;
    if (columnHasWater(tx)) return false;
    return true;
  };

  const trees: TreeInstance[] = [];
  let nextTreeId = 1;
  const rareSpots = [8, width - 9];
  for (const rx of rareSpots) {
    if (!canPlaceTreeAt(rx)) continue;
    trees.push({
      id: nextTreeId++,
      treeId: "lignum_vitae",
      tx: rx,
      ty: surfaceY[rx],
      hp: PHYSICS.TREE_HP_RARE,
      maxHp: PHYSICS.TREE_HP_RARE,
      scale: rollTreeScale("lignum_vitae", rng),
      variant: rng.int(0, 3),
    });
  }

  let nextTreeTx = 4 + rng.int(0, 3);
  let prevTreeId: TreeId | null = null;
  let wasBlocked = false;

  for (let tx = 4; tx < width - 4; tx++) {
    const blocked =
      (tx >= townMinTx && tx <= townMaxTx) ||
      rareSpots.some((rx) => Math.abs(tx - rx) < 5) ||
      !canPlaceTreeAt(tx);

    if (blocked) {
      wasBlocked = true;
      continue;
    }

    if (wasBlocked) {
      wasBlocked = false;
      if (tx >= nextTreeTx) {
        // 町・洞窟・水辺の出口直後に毎回固定位置で生えないよう軽いランダム余白を入れる
        nextTreeTx = tx + rng.int(0, 3);
      }
    }

    if (tx < nextTreeTx) continue;

    const elevation = baseSurfaceY - surfaceY[tx];
    const treeId = chooseTreeForSpot(biomes[tx], elevation, rng, prevTreeId);
    if (treeId) {
      trees.push({
        id: nextTreeId++,
        treeId,
        tx,
        ty: surfaceY[tx],
        hp: PHYSICS.TREE_HP_NORMAL,
        maxHp: PHYSICS.TREE_HP_NORMAL,
        scale: rollTreeScale(treeId, rng),
        variant: rng.int(0, 3),
      });
      prevTreeId = treeId;
      nextTreeTx = tx + rng.int(3, 11);
    }
  }

  tiles.trackEdits();
  return {
    seed,
    width,
    height,
    baseSurfaceY,
    surfaceY,
    biomes,
    tiles,
    trees,
    furnaceTx,
    anvilTx,
    player: {
      id: "local",
      x: spawnTx * BLOCK_PX,
      y: surfaceY[spawnTx] * BLOCK_PX - PHYSICS.PLAYER_H,
      vx: 0,
      vy: 0,
      onGround: false,
      inWater: false,
      facing: 1,
      running: false,
      runGrace: 0,
      coyoteTimer: 0,
      jumpBuffer: 0,
      dashTime: 0,
      dashCd: 0,
      dashDir: 1,
      stepTimer: 0,
      animPhase: 0,
      animState: "idle",
      swingAnim: 0,
      hp: PHYSICS.MAX_HP,
      maxHp: PHYSICS.MAX_HP,
      sp: PHYSICS.MAX_SP,
      maxSp: PHYSICS.MAX_SP,
      mp: PHYSICS.MAX_MP,
      maxMp: PHYSICS.MAX_MP,
      spRegenDelay: 0,
      exhausted: false,
      pickaxe: {
        nameJa: "石のツルハシ",
        headMetal: "starter",
        handleTree: "oak",
        axes: {
          hardness: PICKAXE_HARDNESS_SCALE.starter,
          toughness: 10,
          heatRes: 10,
          corrosionRes: 10,
          manaCond: 5,
          heatCond: 5,
        },
        reachBlocks: PHYSICS.BASE_REACH_TILES,
        durability: 100,
      },
    },
    inventory: createEmptyInventory(),
    discoveredOres: [],
    discoveredTrees: [],
    starterCaveMouthTx: mouthTx,
    starterCaveDir: caveDir,
    starterCaveKind: entranceKind,
    genVersion,
    genInfo: {
      outcrops,
      biomes: layout.map((g) => `${g.biome}:${g.end - g.start + 1}`),
      terrain: terrainKinds,
      chasms: chasmsMade,
      surfaceEntrances,
      caveDensity,
      caverns,
      shafts,
      pockets: pockets.length,
      caveStyle: Object.fromEntries(Object.entries(caveStyle).map(([k, v]) => [k, Math.round(v * 100) / 100])),
    },
    message: `${mouthSide > 0 ? "右" : "左"}の方に洞窟がある。鉱石を掘ろう（[F]工房 / [I]持ち物）`,
  };
}

