import { slopeAt, slopeDrawDrop } from "../systems/slopes";
import { METAL_BY_ID } from "../data/metals";
import { ORE_BY_ID, type OreDefinition } from "../data/ores";
import { PHYSICS } from "../data/physics";
import { ROCK_BY_ID, type RockId } from "../data/rocks";
import { TREE_BY_ID } from "../data/trees";
import {
  BLOCK_PX,
  type Afterimage,
  type BackwallId,
  type HotbarSlot,
  type Particle,
  type PlayerState,
  type TreeInstance,
  type WorldState,
} from "../world/types";
import { getTreeSprite, TREE_SPRITE_H, TREE_SPRITE_W } from "./treeSprites";

export interface ActiveMiningCrack {
  tx: number;
  ty: number;
  /** 0..1 の採掘進捗（破壊中のみ存在し、離すと null） */
  progress: number;
}

export interface RenderEffects {
  particles: readonly Particle[];
  afterimages: readonly Afterimage[];
  heldItem?: HotbarSlot;
  fullbright?: boolean;
  /** 掘り進みで次に掘るマス（あれば、マウスの枠の代わりにこれを囲む） */
  digCells?: readonly (readonly [number, number])[];
}

// ============================================================================
// 決定論PRNG & オフスクリーンCanvasヘルパ
// ============================================================================

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function makeCanvas(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) {
    g.imageSmoothingEnabled = false;
    draw(g);
  }
  return c;
}

function px(g: CanvasRenderingContext2D, x: number, y: number, col: string, w = 1, h = 1): void {
  g.fillStyle = col;
  g.fillRect(x, y, w, h);
}

// ============================================================================
// 岩石・背景壁 16x16 有機パッチテクスチャ（各4バリエーションキャッシュ）
// ============================================================================

interface RockVisualStyle {
  edge: string;
  hi: string;
  mid: string;
  group: "soil" | "rock";
}

const ROCK_VISUAL: Record<Exclude<RockId, "air">, RockVisualStyle> = {
  dirt: { edge: "#3d2515", hi: "#b37c50", mid: "#875836", group: "soil" },
  grass: { edge: "#1f3b1a", hi: "#7ed459", mid: "#875836", group: "soil" },
  sand: { edge: "#6e5124", hi: "#fae5aa", mid: "#deb86d", group: "soil" },
  stone: { edge: "#242933", hi: "#9aa6ba", mid: "#697487", group: "rock" },
  sedimentary: { edge: "#47301a", hi: "#c49e72", mid: "#8a6d4b", group: "rock" },
  hydrothermal: { edge: "#1e1c2b", hi: "#8480a6", mid: "#504e69", group: "rock" },
  plutonic: { edge: "#13161e", hi: "#5c667d", mid: "#323847", group: "rock" },
  hardmode_floor: { edge: "#0b0812", hi: "#4e4170", mid: "#221c33", group: "rock" },
  mud: { edge: "#1f1a12", hi: "#7d6d4e", mid: "#55492f", group: "soil" },
  anomalous: { edge: "#071a1f", hi: "#6fd6c4", mid: "#1f4a4c", group: "rock" },
};

function drawOrganicBase(
  g: CanvasRenderingContext2D,
  seed: number,
  cDark: string,
  cMid: string,
  cLight: string,
  speckles = true,
): void {
  const r = seededRng(seed);
  px(g, 0, 0, cMid, 16, 16);
  // テラリア風の有機的な岩・土パッチ（枠線なしでシームレスに連結）
  for (let i = 0; i < 15; i++) {
    const x = Math.floor(r() * 14);
    const y = Math.floor(r() * 14);
    const w = 2 + Math.floor(r() * 3);
    const h = 2 + Math.floor(r() * 2);
    px(g, x, y, r() > 0.5 ? cDark : cLight, w, h);
  }
  if (speckles) {
    for (let i = 0; i < 12; i++) {
      const x = Math.floor(r() * 16);
      const y = Math.floor(r() * 16);
      px(g, x, y, r() > 0.5 ? cLight : cDark, 1, 1);
    }
  }
}

function buildRockVariant(rock: Exclude<RockId, "air">, variant: number): HTMLCanvasElement {
  const baseSeed = variant * 131 + 17;
  return makeCanvas(16, 16, (g) => {
    switch (rock) {
      case "dirt":
      case "grass": {
        // grass本体も土テクスチャ（上に固体ブロックがあれば自然な土になる）
        drawOrganicBase(g, 1100 + baseSeed, "#6b4428", "#875836", "#a36e46", true);
        break;
      }
      case "sand": {
        drawOrganicBase(g, 1200 + baseSeed, "#c49b52", "#deb86d", "#f2d694", true);
        // 微細な砂筋
        const r = seededRng(1250 + baseSeed);
        for (let i = 0; i < 4; i++) {
          const sx = Math.floor(r() * 11);
          const sy = Math.floor(r() * 15);
          px(g, sx, sy, "#fae6b4", 3 + Math.floor(r() * 3), 1);
        }
        break;
      }
      case "stone": {
        drawOrganicBase(g, 1300 + baseSeed, "#525b6b", "#697487", "#8490a6", true);
        break;
      }
      case "sedimentary": {
        // 層状バンド入り堆積岩
        const bands = ["#8a6d4b", "#735a3d", "#a3835c", "#664e34"];
        const r = seededRng(1400 + baseSeed);
        for (let y = 0; y < 16; y++) {
          const bIdx = Math.floor(y / 2) & 3;
          px(g, 0, y, bands[bIdx], 16, 1);
        }
        for (let i = 0; i < 20; i++) {
          const sx = Math.floor(r() * 14);
          const sy = Math.floor(r() * 16);
          px(g, sx, sy, r() > 0.5 ? "#a3835c" : "#664e34", 2 + Math.floor(r() * 2), 1);
        }
        break;
      }
      case "hydrothermal": {
        drawOrganicBase(g, 1500 + baseSeed, "#3e3c52", "#504e69", "#676482", true);
        const r = seededRng(1550 + baseSeed);
        for (let i = 0; i < 5; i++) {
          px(g, Math.floor(r() * 15), Math.floor(r() * 15), "#7a7699", 1, 1);
        }
        break;
      }
      case "plutonic": {
        drawOrganicBase(g, 1600 + baseSeed, "#252a36", "#323847", "#434b5e", true);
        const r = seededRng(1650 + baseSeed);
        for (let i = 0; i < 6; i++) {
          px(g, Math.floor(r() * 14), Math.floor(r() * 14), r() > 0.5 ? "#545e75" : "#1c2029", 2, 1);
        }
        break;
      }
      case "mud": {
        drawOrganicBase(g, 1800 + baseSeed, "#40371f", "#55492f", "#6a5c3f", true);
        const r = seededRng(1850 + baseSeed);
        for (let i = 0; i < 3; i++) px(g, Math.floor(r() * 12), Math.floor(r() * 15), "#7f8f86", 3, 1); // 水気の照り
        break;
      }
      case "anomalous": {
        // 青緑の岩に、にじむような赤紫の筋
        drawOrganicBase(g, 1900 + baseSeed, "#163638", "#1f4a4c", "#2c6563", true);
        const r = seededRng(1950 + baseSeed);
        let vx = Math.floor(r() * 12);
        for (let y = 0; y < 16; y += 2) {
          px(g, vx, y, r() > 0.4 ? "#7a2f6e" : "#a8489a", 2, 2);
          vx = Math.max(0, Math.min(14, vx + Math.floor(r() * 3) - 1));
        }
        px(g, Math.floor(r() * 15), Math.floor(r() * 15), "#8ff5df", 1, 1);
        break;
      }
      case "hardmode_floor": {
        drawOrganicBase(g, 1700 + baseSeed, "#161221", "#221c33", "#332b4a", true);
        const r = seededRng(1750 + baseSeed);
        for (let i = 0; i < 6; i++) {
          px(g, Math.floor(r() * 14), Math.floor(r() * 14), r() > 0.6 ? "#483c69" : "#100c1a", 2, 1);
        }
        break;
      }
    }
  });
}

let rockTextureCache: Record<Exclude<RockId, "air">, HTMLCanvasElement[]> | null = null;
let backwallDirtCache: HTMLCanvasElement[] | null = null;
let backwallStoneCache: HTMLCanvasElement[] | null = null;
let crackSpritesCache: HTMLCanvasElement[] | null = null;

// ============================================================================
// 暗闇オーバーレイ 256段階 LUT & 空グラデーションキャッシュ（60 FPS 最適化）
// ============================================================================

const DARK_FILL_LUT: readonly string[] = Array.from({ length: 256 }, (_, i) => {
  const lv = i / 255;
  const alpha = Math.pow(1 - lv, 1.15) * 0.96;
  return `rgba(5, 7, 12, ${alpha.toFixed(3)})`;
});

let cachedSkyCtx: CanvasRenderingContext2D | null = null;
let cachedSkyH = -1;
let cachedSkyGrads: [CanvasGradient, CanvasGradient, CanvasGradient] | null = null;

function getSkyGradient(ctx: CanvasRenderingContext2D, viewH: number, undergroundT: number): CanvasGradient {
  if (cachedSkyCtx !== ctx || cachedSkyH !== viewH || !cachedSkyGrads) {
    const gDay = ctx.createLinearGradient(0, 0, 0, viewH);
    gDay.addColorStop(0, "#4c91c7");
    gDay.addColorStop(0.55, "#9bd0eb");
    gDay.addColorStop(1, "#181c26");

    const gMid = ctx.createLinearGradient(0, 0, 0, viewH);
    gMid.addColorStop(0, "#213652");
    gMid.addColorStop(0.55, "#2c4663");
    gMid.addColorStop(1, "#181c26");

    const gDeep = ctx.createLinearGradient(0, 0, 0, viewH);
    gDeep.addColorStop(0, "#0b0e16");
    gDeep.addColorStop(1, "#05070c");

    cachedSkyCtx = ctx;
    cachedSkyH = viewH;
    cachedSkyGrads = [gDay, gMid, gDeep];
  }
  if (undergroundT >= 0.95) return cachedSkyGrads[2];
  if (undergroundT > 0.45) return cachedSkyGrads[1];
  return cachedSkyGrads[0];
}

// ============================================================================
// 高コントラスト3段階ヒビ割れテクスチャ（濃い亀裂コア #06080d ＋ 明破断面エッジ）
// ============================================================================

function buildCrackTextures(): HTMLCanvasElement[] {
  const CORE_COL = "#06080d";
  const EDGE_COL = "rgba(242, 248, 255, 0.78)";
  const SHATTER_COL = "rgba(242, 248, 255, 0.92)";

  // 角落としタイル(C=3)でも外にはみ出さないよう四隅の極端な2x2領域は避ける
  const isCornerCutZone = (x: number, y: number): boolean =>
    (x <= 1 && y <= 1) ||
    (x >= 14 && y <= 1) ||
    (x <= 1 && y >= 14) ||
    (x >= 14 && y >= 14);

  const stageRects: readonly (readonly [number, number, number, number][])[] = [
    // Stage 1: 中央から斜めに走る明確な2px太さの亀裂
    [
      [4, 4, 2, 2],
      [5, 5, 2, 2],
      [7, 6, 2, 2],
      [8, 8, 2, 2],
      [10, 9, 2, 2],
      [11, 11, 2, 1],
      [6, 8, 2, 1],
    ],
    // Stage 2: 4方向へ枝分かれする広い亀裂＋中央の破片欠け
    [
      // 中央コア拡大
      [6, 6, 3, 3],
      [7, 7, 3, 2],
      // 左上枝
      [4, 4, 2, 2],
      [3, 3, 2, 2],
      [2, 2, 2, 1],
      // 右上枝
      [9, 5, 2, 2],
      [11, 4, 2, 2],
      [12, 3, 2, 1],
      // 左下枝
      [5, 9, 2, 2],
      [4, 11, 2, 2],
      [3, 12, 1, 2],
      // 右下枝
      [9, 9, 2, 2],
      [11, 10, 2, 2],
      [12, 12, 2, 2],
    ],
    // Stage 3: ブロック外周4辺まで貫通する激しい網状亀裂＋砕けエッジ
    [
      // 中央大欠け
      [6, 6, 4, 3],
      [5, 7, 2, 2],
      // 上辺貫通
      [7, 0, 2, 3],
      [6, 2, 2, 2],
      [8, 4, 2, 2],
      // 下辺貫通
      [7, 10, 2, 3],
      [6, 13, 2, 3],
      [11, 12, 2, 4],
      // 左辺貫通
      [0, 6, 3, 2],
      [2, 7, 2, 2],
      [0, 11, 3, 2],
      [2, 11, 2, 2],
      // 右辺貫通
      [13, 4, 3, 2],
      [11, 5, 2, 2],
      [13, 10, 3, 2],
      [11, 9, 2, 2],
      // 4方向主枝＋網状クロス連結
      [2, 2, 2, 2],
      [3, 3, 2, 2],
      [4, 5, 2, 2],
      [11, 2, 2, 2],
      [10, 4, 2, 2],
      [4, 9, 2, 2],
      [3, 12, 2, 2],
      [9, 10, 2, 2],
      [4, 7, 2, 2],
      [10, 7, 2, 2],
    ],
  ];

  return stageRects.map((rects, stageIdx) =>
    makeCanvas(16, 16, (g) => {
      const core = new Uint8Array(16 * 16);
      for (const [rx, ry, rw, rh] of rects) {
        for (let y = ry; y < ry + rh; y++) {
          for (let x = rx; x < rx + rw; x++) {
            if (x < 0 || x >= 16 || y < 0 || y >= 16) continue;
            if (isCornerCutZone(x, y)) continue;
            core[y * 16 + x] = 1;
          }
        }
      }

      // 明るい破断面エッジをコアのすぐ上・右に添えて、暗い岩・石炭・洞窟でもくっきり浮かび上がらせる
      g.fillStyle = EDGE_COL;
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          if (core[y * 16 + x]) continue;
          if (isCornerCutZone(x, y)) continue;
          const belowCore = y + 1 < 16 && core[(y + 1) * 16 + x] === 1;
          const leftCore = x > 0 && core[y * 16 + (x - 1)] === 1;
          if (belowCore || leftCore) {
            g.fillRect(x, y, 1, 1);
          }
        }
      }

      // 濃い亀裂コア本体
      g.fillStyle = CORE_COL;
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          if (core[y * 16 + x]) {
            g.fillRect(x, y, 1, 1);
          }
        }
      }

      // Stage 2/3 の砕け破片ハイライト（中央・分岐の欠けエッジを強調）
      if (stageIdx >= 1) {
        px(g, 8, 5, SHATTER_COL, 1, 1);
        px(g, 5, 8, SHATTER_COL, 1, 1);
      }
      if (stageIdx === 2) {
        px(g, 9, 4, SHATTER_COL, 1, 1);
        px(g, 5, 10, SHATTER_COL, 1, 1);
        px(g, 11, 7, SHATTER_COL, 1, 1);
        px(g, 6, 12, SHATTER_COL, 1, 1);
      }
    }),
  );
}

function ensureTileCaches(): void {
  if (rockTextureCache) return;

  const rocks: Exclude<RockId, "air">[] = [
    "dirt",
    "grass",
    "sand",
    "stone",
    "sedimentary",
    "hydrothermal",
    "plutonic",
    "hardmode_floor",
    "mud",
    "anomalous",
  ];
  const map = {} as Record<Exclude<RockId, "air">, HTMLCanvasElement[]>;
  for (const r of rocks) {
    map[r] = [0, 1, 2, 3].map((v) => buildRockVariant(r, v));
  }
  rockTextureCache = map;

  backwallDirtCache = [0, 1, 2, 3].map((v) =>
    makeCanvas(16, 16, (g) => drawOrganicBase(g, 2100 + v * 97, "#2b1b11", "#382417", "#452e1e", true)),
  );
  backwallStoneCache = [0, 1, 2, 3].map((v) =>
    makeCanvas(16, 16, (g) => drawOrganicBase(g, 2200 + v * 97, "#1c2029", "#252a36", "#2e3542", true)),
  );

  crackSpritesCache = buildCrackTextures();
}

// ============================================================================
// 鉱石26種 4階調パレット（prototype/alpha-ore-tree-catalog.html 準拠）＆6シルエット
// ============================================================================

type OrePalette4 = readonly [string, string, string, string]; // [c0 暗縁, c1 主色, c2 明面, c3 光沢]

const ORE_PALETTE_4: Record<string, OrePalette4> = {
  // 銅(5)
  copper_stain: ["#2a5f4a", "#3f9a72", "#74c39b", "#a9dcc0"],
  iron_stain: ["#5e2c17", "#9c5128", "#c67a41", "#dca268"],
  native_copper: ["#632a14", "#d46b35", "#f5a66c", "#ffe0b8"],
  malachite: ["#12472e", "#268c58", "#56cf85", "#b5ffd0"],
  azurite: ["#112459", "#244fb8", "#548bf5", "#b8d8ff"],
  cuprite: ["#4f1018", "#a62635", "#e65564", "#ffb8bf"],
  chalcopyrite: ["#6e5612", "#c9a42c", "#6bd4c6", "#d96be8"],
  // 錫・ヒ素・亜鉛(3)
  cassiterite: ["#241e1c", "#524743", "#96a5b0", "#dcebf5"],
  arsenopyrite: ["#424a52", "#8d9aa6", "#d4e0eb", "#a5f279"],
  sphalerite: ["#2b1a0c", "#6e4219", "#b57733", "#f2c879"],
  // 鉄(4)
  limonite: ["#4d2c12", "#965b26", "#c98842", "#f0c47a"],
  hematite: ["#3d1313", "#8f2d2a", "#c95b4f", "#e3b8b2"],
  magnetite: ["#181224", "#3d3154", "#826eb0", "#d9ccff"],
  siderite: ["#5e4526", "#9e7a49", "#c9a875", "#ede0c4"],
  // 鉛・金(2)
  galena: ["#2b313a", "#6d7887", "#b4c0d1", "#ffffff"],
  native_gold: ["#8c5b08", "#ebad1c", "#ffe047", "#fff9bd"],
  // 燃料・融剤・火(4)
  coal: ["#0b0c0f", "#1b1e24", "#323742", "#505868"],
  limestone: ["#7d7c75", "#b8b6ac", "#dedcd2", "#f7f6f0"],
  fluorite: ["#2e1d5c", "#6748b8", "#56d6b8", "#d4fff5"],
  pyrite: ["#5e4d16", "#a88f2d", "#dec966", "#fff6b8"],
  // 標本(6)
  quartz: ["#6b7c8a", "#b8d2e6", "#e6f4ff", "#ffffff"],
  tourmaline: ["#1a1c21", "#c93864", "#49b87a", "#ffd4e2"],
  cinnabar: ["#5c0909", "#d41c1c", "#ff4a3d", "#ffb0a6"],
  stibnite: ["#1a1e24", "#4a5361", "#9aa6b8", "#e8f0fa"],
  chromite: ["#121417", "#2e343d", "#5c6675", "#99a6ba"],
  scheelite: ["#6e5e46", "#bfb092", "#ebe0c5", "#b8d8ff"],
  // オリジナル(2)
  lantern_stone: ["#805414", "#e8a935", "#ffe97d", "#ffffff"],
  cryo_ore: ["#103c5c", "#298fd4", "#7de8ff", "#e8ffff"],
};

const GLOWING_ORE_IDS = new Set<string>(["lantern_stone", "cryo_ore", "fluorite"]);

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

const oreSpriteCache = new Map<string, HTMLCanvasElement>();

/** @param variant 同じ模様が並んで見えないようにする番号（染みだけで使う） */
function getOreSprite(ore: OreDefinition, variant = 0): HTMLCanvasElement {
  const key = `${ore.id}:${variant}`;
  const cached = oreSpriteCache.get(key);
  if (cached) return cached;

  const pal: OrePalette4 = ORE_PALETTE_4[ore.id] ?? [
    ore.primaryColors[1] ?? ore.primaryColors[0],
    ore.primaryColors[0],
    ore.primaryColors[2] ?? ore.primaryColors[0],
    "#ffffff",
  ];
  const [c0, c1, c2, c3] = pal;
  const seed = hashString(ore.id) + variant * 7919;
  const r = seededRng(seed);

  const canvas = makeCanvas(BLOCK_PX, BLOCK_PX, (g) => {
    // 18x18タイルの中央16x16領域に1px単位で精密描画（縞・層状のみ横幅いっぱい）
    const p = (x: number, y: number, col: string, w = 1, h = 1) => {
      if (x < 0 || x >= 16 || y < 0 || y >= 16) return;
      g.fillStyle = col;
      g.fillRect(x + 1, y + 1, Math.min(w, 16 - x), Math.min(h, 16 - y));
    };

    if (ore.silhouette === "nugget_branch") {
      // ① 塊・枝状（4階調の有機塊）
      const nuggets: readonly [number, number, number, number][] = [
        [2, 2, 5, 4],
        [9, 2, 5, 5],
        [3, 9, 6, 5],
        [10, 10, 4, 4],
      ];
      for (const [x, y, w, h] of nuggets) {
        p(x, y, c0, w, h);
        p(x + 1, y + 1, c1, Math.max(1, w - 2), Math.max(1, h - 2));
        p(x + 1, y + 1, c2, Math.max(1, w - 3), 1);
        p(x + 1, y + 1, c3, 1, 1);
      }
      // 枝の連結ドット
      p(7, 5, c0, 2, 2);
      p(7, 5, c1, 1, 1);
    } else if (ore.silhouette === "banded_stratum") {
      // ② 縞・層状（うねるバンド：左右18pxへ馴染ませる）
      const phase = (seed % 17) * 0.4;
      for (let x = 0; x < BLOCK_PX; x++) {
        const wave = Math.round(Math.sin(x * 0.52 + phase) * 1.2);
        px(g, x, 4 + wave, c0, 1, 4);
        px(g, x, 5 + wave, c1, 1, 2);
        px(g, x, 5 + wave, c2, 1, 1);
        px(g, x, 11 - wave, c0, 1, 4);
        px(g, x, 12 - wave, c1, 1, 2);
        if (x % 3 === 0) px(g, x, 12 - wave, c3, 1, 1);
      }
    } else if (ore.silhouette === "cube_crystal") {
      // ③ 立方体（角ばった4階調キューブ結晶）
      const cubes: readonly [number, number, number][] = [
        [2, 2, 5],
        [9, 3, 4],
        [3, 9, 5],
        [10, 10, 4],
      ];
      for (const [x, y, sz] of cubes) {
        p(x, y, c0, sz, sz);
        p(x + 1, y + 1, c1, sz - 2, sz - 2);
        p(x + 1, y + 1, c2, sz - 2, 1);
        p(x + 1, y + 1, c3, 1, 1);
      }
    } else if (ore.silhouette === "needle_column") {
      // ④ 針・柱状（結晶束・トルマリンは紅緑バイカラー）
      const isTourmaline = ore.id === "tourmaline";
      const needles: readonly [number, number, number][] = [
        [3, 2, 6],
        [5, 4, 7],
        [10, 2, 7],
        [12, 5, 6],
        [7, 9, 6],
      ];
      needles.forEach(([x, y, len], ni) => {
        p(x - 1, y, c0, 3, len);
        if (isTourmaline) {
          const half = Math.ceil(len / 2);
          p(x, y, ni % 2 === 0 ? c1 : c2, 1, half);
          p(x, y + half, ni % 2 === 0 ? c2 : c1, 1, len - half);
          p(x, y, c3, 1, 1);
        } else {
          p(x, y, c1, 1, len);
          p(x, y, c2, 1, Math.max(2, len - 3));
          p(x, y, c3, 1, 1);
        }
      });
    } else if (ore.silhouette === "grain_polyhedron") {
      // ⑤ 粒・多面体（金属・樹脂・玉虫光沢の散らばり粒）
      const isIridescent = ore.luster === "iridescent";
      for (let i = 0; i < 8; i++) {
        const gx = 1 + Math.floor(r() * 12);
        const gy = 1 + Math.floor(r() * 12);
        p(gx, gy, c0, 3, 3);
        p(gx + 1, gy + 1, isIridescent && i % 2 === 1 ? c2 : c1, 2, 2);
        p(gx + 1, gy + 1, isIridescent && i % 3 === 0 ? c3 : c2, 1, 1);
        if (i % 3 === 0 && !isIridescent) {
          p(gx + 1, gy + 1, c3, 1, 1);
        }
      }
    } else if (ore.silhouette === "glow_cryo_vein") {
      // ⑥ 発光・冷気脈（割れ目から光が滲む4階調脈）
      const pts: readonly [number, number][] = [
        [2, 2], [3, 3], [4, 4], [5, 5], [6, 5], [7, 6], [8, 7], [9, 8],
        [10, 8], [11, 9], [12, 10], [13, 11], [7, 8], [6, 9], [5, 10], [4, 11],
      ];
      for (const [x, y] of pts) {
        p(x - 1, y - 1, c0, 3, 3);
      }
      for (const [x, y] of pts) {
        p(x, y, c1, 2, 2);
        p(x, y, c2, 1, 1);
      }
      p(6, 6, c3, 2, 2);
      p(11, 9, c3, 1, 1);
      p(4, 4, c3, 1, 1);
    } else if (ore.silhouette === "stain") {
      // ⑦ 染み：石の地が透けるように、色を薄く重ねて縁までにじませる
      for (let i = 0; i < 13; i++) {
        const w = 4 + Math.floor(r() * 7);
        const x = Math.floor(r() * BLOCK_PX) - 3;
        const y = Math.floor(r() * BLOCK_PX);
        g.globalAlpha = 0.68;
        g.fillStyle = i % 3 === 0 ? c0 : c1;
        g.fillRect(x, y, w, 2 + Math.floor(r() * 2));
        g.globalAlpha = 0.9;
        g.fillStyle = i % 4 === 0 ? c2 : c1;
        g.fillRect(x + 1, y, Math.max(1, w - 3), 1);
      }
      // 上から垂れた筋
      for (let i = 0; i < 3; i++) {
        const x = Math.floor(r() * BLOCK_PX);
        g.globalAlpha = 0.6;
        g.fillStyle = c1;
        g.fillRect(x, 0, 1, 6 + Math.floor(r() * 12));
      }
      g.globalAlpha = 1;
    }
  });

  oreSpriteCache.set(key, canvas);
  return canvas;
}

// ============================================================================
// 背景壁ヘルパ（旧セーブ互換フォールバック込み）
// ============================================================================

function getBackwallAt(state: WorldState, tx: number, ty: number): BackwallId {
  if (tx < 0 || tx >= state.width || ty < 0 || ty >= state.height) return "none";
  const tile = state.tiles.at(ty * state.width + tx);
  if (tile.backwall !== undefined) return tile.backwall;
  const surfY = state.surfaceY?.[tx] ?? state.baseSurfaceY;
  if (ty > surfY) {
    return ty < surfY + 5 ? "dirt" : "stone";
  }
  return "none";
}

function getSurfaceYAt(state: WorldState, tx: number): number {
  if (state.surfaceY && tx >= 0 && tx < state.surfaceY.length) {
    return state.surfaceY[tx];
  }
  return state.baseSurfaceY;
}

// ============================================================================
// 高速フラット配列 深度ライティング（再利用バッファ・ゼロGC）
// ============================================================================

const LIGHT_PAD = 12;
const AIR_DECAY = 0.10;
const SOLID_DECAY = 0.36;

let lightBuf = new Float32Array(0);
let inQueueBuf = new Uint8Array(0);
let queueBuf = new Int32Array(0);

interface LightField {
  minTx: number;
  minTy: number;
  lw: number;
  lh: number;
  data: Float32Array;
}

function ensureLightBuffers(size: number): number {
  if (lightBuf.length < size) {
    lightBuf = new Float32Array(size);
    inQueueBuf = new Uint8Array(size);
  }
  lightBuf.fill(0, 0, size);
  inQueueBuf.fill(0, 0, size);

  let cap = 256;
  while (cap <= size) cap <<= 1;
  if (queueBuf.length < cap) {
    queueBuf = new Int32Array(cap);
  }
  return cap - 1;
}

function computeViewportLight(
  state: WorldState,
  startTx: number,
  endTx: number,
  startTy: number,
  endTy: number,
  pTx: number,
  pTy: number,
  furnaceAirY: number,
): LightField {
  const minTx = Math.max(0, startTx - LIGHT_PAD);
  const maxTx = Math.min(state.width - 1, endTx + LIGHT_PAD);
  const minTy = Math.max(0, startTy - LIGHT_PAD);
  const maxTy = Math.min(state.height - 1, endTy + LIGHT_PAD);
  const lw = maxTx - minTx + 1;
  const lh = maxTy - minTy + 1;
  const size = lw * lh;
  const qMask = ensureLightBuffers(size);

  let qHead = 0;
  let qTail = 0;

  const seedCell = (lx: number, ly: number, level: number): void => {
    if (lx < 0 || lx >= lw || ly < 0 || ly >= lh) return;
    const i = ly * lw + lx;
    if (level > lightBuf[i]) {
      lightBuf[i] = level;
      if (!inQueueBuf[i]) {
        inQueueBuf[i] = 1;
        queueBuf[qTail] = i;
        qTail = (qTail + 1) & qMask;
      }
    }
  };

  const w = state.width;
  const tiles = state.tiles;

  // 1) 空の光（air かつ 背景壁なし かつ 地表ライン上、または空に開いた地表の水タイル）
  for (let ty = minTy; ty <= maxTy; ty++) {
    const ly = ty - minTy;
    const rowOff = ty * w;
    for (let tx = minTx; tx <= maxTx; tx++) {
      const tile = tiles.at(rowOff + tx);
      if (tile.rock === "air") {
        const hasNoWall = getBackwallAt(state, tx, ty) === "none";
        if (hasNoWall) {
          seedCell(tx - minTx, ly, 1.0);
        }
      }
    }
  }

  // 2) プレイヤー周囲の携帯ランタン光源（中心0.95＋周囲1マスの空気にソフト補助光0.88）
  seedCell(pTx - minTx, pTy - minTy, 0.95);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const nx = pTx + dx;
      const ny = pTy + dy;
      if (nx < minTx || nx > maxTx || ny < minTy || ny > maxTy) continue;
      if (tiles.at(ny * w + nx).rock === "air") {
        seedCell(nx - minTx, ny - minTy, 0.88);
      }
    }
  }

  // 3) かまど光源（地表1マス上に0.85）
  if (
    state.furnaceTx >= minTx &&
    state.furnaceTx <= maxTx &&
    furnaceAirY >= minTy &&
    furnaceAirY <= maxTy
  ) {
    seedCell(state.furnaceTx - minTx, furnaceAirY - minTy, 0.85);
  }

  const runBfs = (): void => {
    while (qHead !== qTail) {
      const cur = queueBuf[qHead];
      qHead = (qHead + 1) & qMask;
      inQueueBuf[cur] = 0;

      const lv = lightBuf[cur];
      if (lv <= 0.04) continue;

      const lx = cur % lw;
      const ly = (cur - lx) / lw;
      const tx = minTx + lx;
      const ty = minTy + ly;
      const srcIsAir = tiles.at(ty * w + tx).rock === "air";
      const srcSkyBright = srcIsAir && lv >= 0.99;

      const relax = (ni: number, ntx: number, nty: number): void => {
        const dstIsAir = tiles.at(nty * w + ntx).rock === "air";
        // 空光(1.0)に直接面した露出ブロックは昼光そのまま、
        // 空気→露出壁の1歩目はAIR_DECAY、固体内部からの伝播はSOLID_DECAYで急減衰
        const decay = srcSkyBright && !dstIsAir ? 0 : srcIsAir ? AIR_DECAY : SOLID_DECAY;
        const nl = lv - decay;
        if (nl > lightBuf[ni] + 0.004) {
          lightBuf[ni] = nl;
          if (!inQueueBuf[ni]) {
            inQueueBuf[ni] = 1;
            queueBuf[qTail] = ni;
            qTail = (qTail + 1) & qMask;
          }
        }
      };

      if (lx + 1 < lw) relax(cur + 1, tx + 1, ty);
      if (lx > 0) relax(cur - 1, tx - 1, ty);
      if (ly + 1 < lh) relax(cur + lw, tx, ty + 1);
      if (ly > 0) relax(cur - lw, tx, ty - 1);
    }
  };

  // パス1：空・プレイヤー・かまどからの光伝播
  runBfs();

  // パス2：発光鉱石（未到達の奥深くがネタバレしないよう、既到達の光域内or空洞露出＋近距離のみ0.52発光）
  let addedGlow = false;
  for (let ty = minTy; ty <= maxTy; ty++) {
    const ly = ty - minTy;
    const rowOff = ty * w;
    for (let tx = minTx; tx <= maxTx; tx++) {
      const tile = tiles.at(rowOff + tx);
      if (!tile.oreId || !GLOWING_ORE_IDS.has(tile.oreId)) continue;

      const lx = tx - minTx;
      const idx = ly * lw + lx;
      const dx = tx - pTx;
      const dy = ty - pTy;
      const nearPlayer = dx * dx + dy * dy <= 100; // 10マス以内

      // 到達済みの光が届いているか、既到達の空洞に隣接している場合のみ弱く発光
      let exposedToLitAir = false;
      if (lx > 0 && tiles.at(rowOff + tx - 1).rock === "air" && lightBuf[idx - 1] > 0.06) exposedToLitAir = true;
      else if (lx + 1 < lw && tiles.at(rowOff + tx + 1).rock === "air" && lightBuf[idx + 1] > 0.06) exposedToLitAir = true;
      else if (ly > 0 && tiles.at(rowOff - w + tx).rock === "air" && lightBuf[idx - lw] > 0.06) exposedToLitAir = true;
      else if (ly + 1 < lh && tiles.at(rowOff + w + tx).rock === "air" && lightBuf[idx + lw] > 0.06) exposedToLitAir = true;

      if ((nearPlayer && lightBuf[idx] > 0.03) || exposedToLitAir) {
        if (0.52 > lightBuf[idx]) {
          seedCell(lx, ly, 0.52);
          addedGlow = true;
        }
      }
    }
  }

  if (addedGlow) {
    runBfs();
  }

  return { minTx, minTy, lw, lh, data: lightBuf };
}

// ============================================================================
// 木の描画（scale・variant・伐採HPバー）
// ============================================================================

function drawTreeSprite(
  ctx: CanvasRenderingContext2D,
  tree: TreeInstance,
  screenX: number,
  screenY: number,
): void {
  const variant = tree.variant ?? (tree.id & 3);
  const sprite = getTreeSprite(tree.treeId, variant);
  const s = tree.scale ?? 1;
  const drawW = Math.round(TREE_SPRITE_W * s);
  const drawH = Math.round(TREE_SPRITE_H * s);
  const cx = Math.floor(screenX + BLOCK_PX / 2);
  const gy = Math.floor(screenY);

  const drawX = Math.floor(cx - drawW / 2);
  const drawY = Math.floor(gy - drawH);
  ctx.drawImage(sprite, drawX, drawY, drawW, drawH);

  // 幹の付け根に1pxの極薄い接地影（地面タイルの直上ラインのみ）
  const shadowW = Math.max(12, Math.round(22 * s));
  ctx.fillStyle = "rgba(10, 14, 18, 0.22)";
  ctx.fillRect(Math.floor(cx - shadowW / 2), gy - 1, shadowW, 1);

  // 伐採中HPバー
  if (tree.hp < tree.maxHp) {
    ctx.fillStyle = "#111";
    ctx.fillRect(cx - 12, gy - 10, 24, 5);
    ctx.fillStyle = "#e5a93c";
    ctx.fillRect(cx - 11, gy - 9, Math.round((22 * tree.hp) / tree.maxHp), 3);
  }
}

// ============================================================================
// 地層ブレンド縁（土系と石系の異種隣接エッジ）
// ============================================================================

function drawStrataBlendEdge(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  side: "top" | "bottom" | "left" | "right",
  neighborMidColor: string,
  hash: number,
): void {
  const shadowCol = "rgba(12, 10, 14, 0.30)";
  if (side === "top" || side === "bottom") {
    const baseY = side === "top" ? sy : sy + BLOCK_PX - 1;
    const innerY = side === "top" ? sy + 1 : sy + BLOCK_PX - 2;
    for (let i = 0; i < BLOCK_PX; i += 2) {
      const h = (hash + i * 13) & 7;
      if (h < 3) {
        ctx.fillStyle = neighborMidColor;
        ctx.fillRect(sx + i, baseY, 2, 1);
        ctx.fillStyle = shadowCol;
        ctx.fillRect(sx + i, innerY, 2, 1);
      } else if (h < 6) {
        ctx.fillStyle = shadowCol;
        ctx.fillRect(sx + i, baseY, 2, 1);
      }
    }
  } else {
    const baseX = side === "left" ? sx : sx + BLOCK_PX - 1;
    const innerX = side === "left" ? sx + 1 : sx + BLOCK_PX - 2;
    for (let i = 0; i < BLOCK_PX; i += 2) {
      const h = (hash + i * 17) & 7;
      if (h < 3) {
        ctx.fillStyle = neighborMidColor;
        ctx.fillRect(baseX, sy + i, 1, 2);
        ctx.fillStyle = shadowCol;
        ctx.fillRect(innerX, sy + i, 1, 2);
      } else if (h < 6) {
        ctx.fillStyle = shadowCol;
        ctx.fillRect(baseX, sy + i, 1, 2);
      }
    }
  }
}

// ============================================================================
// 関節分離キャラクター描画（幅2×高さ3ブロック準拠：実幅~28.3px × 全高~52.7px）
// ============================================================================

const CHAR_SCALE = 1.85; // ローカル高さ 28.5 × 1.85 = 52.7px（3ブロック通路54pxに綺麗に収まる）
const CHAR_FOOT_OFFSET_Y = 10.5 * CHAR_SCALE; // 足元 y = 1 + 9.5 = 10.5 → footY にピタッと接地

function drawArmLimb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  w: number,
  h: number,
  sleeveColor: string,
  armColor: string,
  isGhost: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (isGhost) {
    ctx.fillStyle = armColor;
    ctx.fillRect(-w / 2, 0, w, h);
  } else {
    ctx.fillStyle = sleeveColor;
    ctx.fillRect(-w / 2, 0, w, 3.6);
    ctx.fillStyle = armColor;
    ctx.fillRect(-w / 2, 3.6, w, h - 3.6);
  }
  ctx.restore();
}

function drawLegLimb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  angle: number,
  w: number,
  h: number,
  pantsColor: string,
  bootColor: string,
  bootToeColor: string,
  isGhost: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (isGhost) {
    ctx.fillStyle = pantsColor;
    ctx.fillRect(-w / 2, 0, w, h);
  } else {
    // 太めのズボン
    ctx.fillStyle = pantsColor;
    ctx.fillRect(-w / 2, 0, w, h - 2.7);
    // 暗い鉱夫ブーツ先端（つま先を少し前へ張り出して接地感を強化）
    ctx.fillStyle = bootColor;
    ctx.fillRect(-w / 2, h - 3.0, w + 0.6, 3.0);
    ctx.fillStyle = bootToeColor;
    ctx.fillRect(-w / 2 + 0.8, h - 2.6, w - 0.8, 1.0);
  }
  ctx.restore();
}

function drawHeldItem(ctx: CanvasRenderingContext2D, p: PlayerState, heldItem?: HotbarSlot): void {
  if (!heldItem || heldItem.kind === "pickaxe") {
    const handleCol = TREE_BY_ID[p.pickaxe.handleTree]?.trunkColors[0] ?? "#7a522d";
    const headCol =
      p.pickaxe.headMetal === "starter"
        ? "#b9c8d6"
        : p.pickaxe.headMetal === "bronze"
          ? "#b0813a"
          : (METAL_BY_ID[p.pickaxe.headMetal]?.color ?? "#b9c8d6");
    ctx.fillStyle = handleCol;
    ctx.fillRect(-0.4, 6.2, 10.8, 2.0);
    ctx.fillStyle = headCol;
    ctx.fillRect(8.4, 2.4, 3.0, 9.0);
    ctx.fillStyle = "rgba(255,255,255,0.34)";
    ctx.fillRect(8.9, 2.9, 1.0, 8.0);
    return;
  }

  if (heldItem.kind === "block") {
    const rock = heldItem.rock;
    const vis = rock !== "air" ? ROCK_VISUAL[rock] : undefined;
    const fallback = ROCK_BY_ID[rock]?.colors;
    const edge = vis?.edge ?? fallback?.[1] ?? "#242933";
    const mid = vis?.mid ?? fallback?.[0] ?? "#697487";
    const hi = vis?.hi ?? "#9aa6ba";
    ctx.fillStyle = edge;
    ctx.fillRect(1, 5, 5.2, 5.2);
    ctx.fillStyle = mid;
    ctx.fillRect(1.8, 5.8, 3.6, 3.6);
    ctx.fillStyle = rock === "grass" ? "#5ea844" : hi;
    ctx.fillRect(1.8, 5.8, 3.6, 1.2);
    return;
  }

  if (heldItem.kind === "ore") {
    const pal = ORE_PALETTE_4[heldItem.oreId];
    const oreDef = ORE_BY_ID[heldItem.oreId];
    const c0 = pal?.[0] ?? oreDef?.primaryColors[1] ?? "#2b313a";
    const c1 = pal?.[1] ?? oreDef?.primaryColors[0] ?? "#8d9aa6";
    const c2 = pal?.[2] ?? oreDef?.primaryColors[2] ?? "#d4e0eb";
    const c3 = pal?.[3] ?? "#ffffff";
    ctx.fillStyle = c0;
    ctx.fillRect(1, 5, 5.2, 5.2);
    ctx.fillStyle = c1;
    ctx.fillRect(1.8, 5.8, 3.6, 3.6);
    ctx.fillStyle = c2;
    ctx.fillRect(2, 5.8, 2.1, 1.4);
    ctx.fillStyle = c3;
    ctx.fillRect(2.1, 6, 1, 1);
    return;
  }

  if (heldItem.kind === "wood") {
    const tree = TREE_BY_ID[heldItem.treeId];
    const main = tree?.trunkColors[0] ?? "#8a623b";
    const grain = tree?.trunkColors[1] ?? "#4a2e1b";
    ctx.fillStyle = grain;
    ctx.fillRect(1, 5, 5.2, 5.2);
    ctx.fillStyle = main;
    ctx.fillRect(1.6, 5.6, 4.0, 4.0);
    ctx.fillStyle = grain;
    ctx.fillRect(1.6, 6.9, 4.0, 0.8);
    ctx.fillRect(3.2, 8.1, 1.5, 0.8);
  }
}

function drawCharacter(
  ctx: CanvasRenderingContext2D,
  p: PlayerState,
  pxWorld: number,
  pyWorld: number,
  facing: 1 | -1,
  camXi: number,
  camYi: number,
  isGhost: boolean,
  heldItem?: HotbarSlot,
): void {
  const cx = Math.round(pxWorld + PHYSICS.PLAYER_W / 2 - camXi);
  const footY = Math.round(pyWorld + PHYSICS.PLAYER_H - camYi);
  const phi = p.animPhase;
  const dashing = isGhost || p.animState === "dash" || p.dashTime > 0;

  // 状態ごとの関節角度・体前傾・上下揺れ（docs/character-motion-params.md §5）
  let legA = 0;
  let legB = 0;
  let armBack = 0;
  let armFront = 0;
  let lean = 0;
  let bob = 0;

  if (dashing) {
    lean = 0.34;
    legA = -0.85;
    legB = 0.75;
    armBack = 0.95;
    armFront = -1.15;
  } else if (p.animState === "swim") {
    lean = 0.22;
    legA = Math.sin(phi * 1.4) * 0.65;
    legB = -legA;
    armBack = Math.cos(phi) * 0.9 - 0.5;
    armFront = -Math.cos(phi) * 0.9 - 0.5;
  } else if (p.animState === "jump_up") {
    lean = 0.1;
    legA = -0.55;
    legB = 0.45;
    armBack = -1.1;
    armFront = -1.2;
  } else if (p.animState === "fall") {
    lean = -0.06;
    legA = 0.35;
    legB = -0.3;
    armBack = -1.5;
    armFront = -1.4;
  } else if (p.animState === "run") {
    lean = 0.22;
    bob = Math.abs(Math.sin(phi)) * -2.2;
    legA = Math.sin(phi) * 0.95;
    legB = -legA;
    armBack = -Math.sin(phi) * 1.045;
    armFront = Math.sin(phi) * 1.045;
  } else if (p.animState === "walk") {
    lean = 0.06;
    bob = Math.abs(Math.sin(phi)) * -1.1;
    legA = Math.sin(phi) * 0.55;
    legB = -legA;
    armBack = -Math.sin(phi) * 0.605;
    armFront = Math.sin(phi) * 0.605;
  } else {
    // idle（待機時の呼吸揺れ）
    bob = Math.sin(phi) * 0.6;
    armBack = 0.08 + Math.sin(phi) * 0.05;
    armFront = -0.08 - Math.sin(phi) * 0.05;
  }

  // 採掘・配置時の手前腕スイング上書き
  if (p.swingAnim > 0 && !isGhost) {
    const prog = 1 - p.swingAnim / PHYSICS.SWING_DURATION;
    armFront = -2.1 + prog * 2.4;
  }

  ctx.save();
  ctx.translate(cx, Math.round(footY - CHAR_FOOT_OFFSET_Y + bob * CHAR_SCALE));
  ctx.scale(facing * CHAR_SCALE, CHAR_SCALE);
  ctx.rotate(lean);

  const cLegBack = isGhost ? "#7ec8ff" : "#384861";
  const cLegFront = isGhost ? "#9ee0ff" : "#4f6587";
  const cBootBack = isGhost ? "#7ec8ff" : "#1f1814";
  const cBootFront = isGhost ? "#9ee0ff" : "#2b211b";
  const cArmBack = isGhost ? "#7ec8ff" : "#c48342";
  const cArmFront = isGhost ? "#9ee0ff" : "#e6a55e";
  const cSleeveBack = isGhost ? "#7ec8ff" : "#9c5a21";
  const cSleeveFront = isGhost ? "#9ee0ff" : "#b86d2c";
  const cBody = isGhost ? "#8cd6ff" : "#cf7f38";
  const cPack = isGhost ? "#7ec8ff" : "#5c3b22";
  const cHead = isGhost ? "#b8ebff" : "#f5d2ae";
  const cHair = isGhost ? "#7ec8ff" : "#4a3220";
  const cHelmet = isGhost ? "#7ec8ff" : "#c97b2c";
  const cHelmetBrim = isGhost ? "#7ec8ff" : "#a35e1d";

  // 1) 奥の脚（w=4.6, h=9.5 ＋ 暗いブーツ先端）
  drawLegLimb(ctx, -2.2, 1, legB, 4.6, 9.5, cLegBack, cBootBack, "#302620", isGhost);

  // 2) 奥の腕（肩幅に合わせて太めに）
  drawArmLimb(ctx, -2.5, -7, armBack, 3.8, 8.5, cSleeveBack, cArmBack, isGhost);

  // 3) 背負い鉱夫パック ＋ 胴体（幅12＝描画~22px）＋ 肩・ベルト
  // 背中側の鉱夫パック（x=-8.5, w=3.5）
  ctx.fillStyle = cPack;
  ctx.fillRect(-8.5, -7.2, 3.5, 7.8);
  if (!isGhost) {
    ctx.fillStyle = "#362112";
    ctx.fillRect(-8.5, -7.2, 0.9, 7.8);
    ctx.fillRect(-8.5, -0.4, 3.5, 1.0);
    // パック上部のロール布・留め具
    ctx.fillStyle = "#8a6946";
    ctx.fillRect(-8.2, -8.0, 2.9, 1.5);
    ctx.fillStyle = "#e0ae48";
    ctx.fillRect(-7.2, -4.4, 1.4, 1.2);
  }
  // 胴体本体（12×10）＋肩幅強調
  ctx.fillStyle = cBody;
  ctx.fillRect(-6, -8, 12, 10);
  if (!isGhost) {
    // 背中側の陰影と肩の立体ハイライト
    ctx.fillStyle = "#a86226";
    ctx.fillRect(-6, -8, 2.2, 10);
    ctx.fillStyle = "#e39b54";
    ctx.fillRect(-5, -8, 10.5, 1.6);
    // サスペンダー（リュック肩紐）
    ctx.fillStyle = "#5c3b22";
    ctx.fillRect(-3.4, -8, 1.5, 7);
    ctx.fillRect(2.0, -8, 1.5, 7);
    // ベルト＋真鍮バックル
    ctx.fillStyle = "#47301d";
    ctx.fillRect(-6, -1, 12, 2.2);
    ctx.fillStyle = "#e6b84c";
    ctx.fillRect(0.6, -1, 2.4, 2.2);
  }

  // 4) 手前の脚（w=4.6, h=9.5 ＋ 暗いブーツ先端）
  drawLegLimb(ctx, 2.2, 1, legA, 4.6, 9.5, cLegFront, cBootFront, "#45362c", isGhost);

  // 5) しっかりした頭部（10×9）・つば広ヘルメット（12×3.5）・ヘッドランプ・目
  ctx.fillStyle = cHead;
  ctx.fillRect(-5, -16.5, 10, 9);
  if (!isGhost) {
    // あご・首元の柔らかい影
    ctx.fillStyle = "#d9ae84";
    ctx.fillRect(-5, -8.5, 10, 1.0);
  }
  ctx.fillStyle = cHair;
  ctx.fillRect(-5.6, -15.0, 2.3, 4.8);
  // つば広ヘルメット本体＋つば
  ctx.fillStyle = cHelmet;
  ctx.fillRect(-5.5, -18.0, 11.0, 2.4);
  ctx.fillStyle = cHelmetBrim;
  ctx.fillRect(-5.8, -16.0, 12.4, 1.5);
  if (!isGhost) {
    ctx.fillStyle = "#eba54b";
    ctx.fillRect(-4.5, -18.0, 8.2, 0.9);
    // ヘッドランプ（ハウジング＋明発光レンズ）
    ctx.fillStyle = "#323946";
    ctx.fillRect(3.8, -17.4, 2.6, 2.1);
    ctx.fillStyle = "#fff3b0";
    ctx.fillRect(5.0, -17.1, 1.8, 1.5);
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(5.6, -16.8, 0.9, 0.8);
    // 目
    ctx.fillStyle = "#1b1b1b";
    ctx.fillRect(2.0, -13.2, 2.0, 2.2);
  }

  // 6) 手前の腕＋手持ちアイテム
  ctx.save();
  ctx.translate(2.0, -7);
  ctx.rotate(armFront);
  if (isGhost) {
    ctx.fillStyle = cArmFront;
    ctx.fillRect(-1.9, 0, 3.8, 8.5);
  } else {
    ctx.fillStyle = cSleeveFront;
    ctx.fillRect(-1.9, 0, 3.8, 3.6);
    ctx.fillStyle = cArmFront;
    ctx.fillRect(-1.9, 3.6, 3.8, 4.9);
    drawHeldItem(ctx, p, heldItem);
  }
  ctx.restore();

  ctx.restore();
}

// ============================================================================
// 連続水量ベースの滑らかな水面描画（prototype/terraria-world-prototype.html 準拠）
// ============================================================================

function drawContinuousLiquid(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  tx: number,
  ty: number,
  sx: number,
  sy: number,
  sec: number,
): void {
  const w = state.width;
  const tile = state.tiles.at(ty * w + tx);
  const amt = tile.water ?? 0;
  if (amt < 0.025) return;

  // 上のマスにも水（> 0.05）がある（落下中 or 水中）なら隙間なく満タン表示
  const aboveAmt = ty > 0 ? (state.tiles.at((ty - 1) * w + tx).water ?? 0) : 0;
  const aboveSame = aboveAmt > 0.05;
  const fillH = aboveSame ? BLOCK_PX : Math.max(2, Math.round(BLOCK_PX * Math.min(1, amt)));
  const wave = !aboveSame && amt > 0.25 ? Math.round(Math.sin(sec * 4.2 + tx * 0.75) * 0.8) : 0;
  const topY = Math.max(sy, sy + BLOCK_PX - fillH + wave);
  const drawH = sy + BLOCK_PX - topY;
  if (drawH <= 0) return;

  ctx.fillStyle = "rgba(34, 138, 212, 0.72)";
  ctx.fillRect(sx, topY, BLOCK_PX, drawH);

  // 落下中の滝筋 or 横に流れる光の筋
  if (aboveSame && amt < 0.95) {
    const fy = Math.floor((sec * 48 + tx * 5) % BLOCK_PX);
    const span = Math.max(1, BLOCK_PX - 4);
    ctx.fillStyle = "rgba(195, 240, 255, 0.45)";
    ctx.fillRect(sx + 4, sy + (fy % span), 2, 4);
    ctx.fillRect(sx + 12, sy + ((fy + 9) % span), 2, 4);
  } else if (drawH >= 6) {
    const spanX = Math.max(1, BLOCK_PX - 4);
    const fx = Math.floor((sec * 18 + ty * 7) % spanX);
    ctx.fillStyle = "rgba(155, 228, 255, 0.30)";
    ctx.fillRect(sx + fx, topY + 3, 4, 2);
  }

  // 露出水面の明るいハイライト
  if (!aboveSame) {
    ctx.fillStyle = "rgba(195, 244, 255, 0.9)";
    ctx.fillRect(sx, topY, BLOCK_PX, 2);
  }
}

// ============================================================================
// メインワールド描画（シグネチャは src/main.ts と100%互換）
// ============================================================================

let drawDrop = 0;

export function renderWorld(
  ctx: CanvasRenderingContext2D,
  state: WorldState,
  viewW: number,
  viewH: number,
  camX: number,
  camY: number,
  hoverTx: number,
  hoverTy: number,
  activeMining: ActiveMiningCrack | null,
  inReach: boolean,
  effects?: RenderEffects,
): void {
  ensureTileCaches();
  ctx.imageSmoothingEnabled = false;

  const fullbright = effects?.fullbright === true;
  const camXi = Math.floor(camX);
  const camYi = Math.floor(camY);

  // 空と地下背景（viewH 変化時のみ生成するキャッシュグラデーション）
  const camCenterTy = (camYi + viewH * 0.5) / BLOCK_PX;
  const undergroundT = Math.max(0, Math.min(1, (camCenterTy - state.baseSurfaceY - 2) / 14));
  ctx.fillStyle = getSkyGradient(ctx, viewH, undergroundT);
  ctx.fillRect(0, 0, viewW, viewH);

  const startTx = Math.max(0, Math.floor(camXi / BLOCK_PX) - 1);
  const endTx = Math.min(state.width - 1, Math.ceil((camXi + viewW) / BLOCK_PX) + 1);
  const startTy = Math.max(0, Math.floor(camYi / BLOCK_PX) - 1);
  const endTy = Math.min(state.height - 1, Math.ceil((camYi + viewH) / BLOCK_PX) + 1);

  const w = state.width;
  const h = state.height;
  const tiles = state.tiles;

  const isSolid = (tx: number, ty: number): boolean => {
    if (ty < 0) return false;
    if (tx < 0 || tx >= w || ty >= h) return true;
    return tiles.at(ty * w + tx).rock !== "air";
  };

  // かまどの地表Y位置を先に求める（光源＆描画で共用）
  const findStationGroundY = (tx: number): number => {
    if (tx < 0 || tx >= w) return state.baseSurfaceY;
    let sy = 0;
    while (sy < h && tiles.at(sy * w + tx).rock === "air") sy++;
    return sy;
  };
  const furnaceGroundY = findStationGroundY(state.furnaceTx);
  const anvilGroundY = findStationGroundY(state.anvilTx);

  // プレイヤーのタイル位置（中心・頭部付近）
  const p = state.player;
  const pTx = Math.max(0, Math.min(w - 1, Math.floor((p.x + 15.3) / BLOCK_PX)));
  const pTy = Math.max(0, Math.min(h - 1, Math.floor((p.y + 24) / BLOCK_PX)));

  // 深度ライティング計算（全灯デバッグ時は全セル1.0扱い）
  const lightField = fullbright
    ? null
    : computeViewportLight(
        state,
        startTx,
        endTx,
        startTy,
        endTy,
        pTx,
        pTy,
        Math.max(0, furnaceGroundY - 1),
      );
  const lfData = lightField ? lightField.data : null;
  const lfMinTx = lightField ? lightField.minTx : 0;
  const lfMinTy = lightField ? lightField.minTy : 0;
  const lfW = lightField ? lightField.lw : 0;

  // 1) 木の描画（地表の背景レイヤー・2倍高の大木に合わせてカリング範囲を拡張）
  for (const tree of state.trees) {
    if (tree.tx < startTx - 6 || tree.tx > endTx + 6) continue;
    // 坂に立つ木は、根元が浮かないように1マス埋めて描く（埋まった分は手前の地面に隠れる）
    const sink = slopeAt(state, tree.tx, tree.ty) !== 0 ? BLOCK_PX : 0;
    drawTreeSprite(ctx, tree, tree.tx * BLOCK_PX - camXi, tree.ty * BLOCK_PX - camYi + sink);
  }

  // 2) 背景壁（Backwall）の描画（空洞・掘った跡＋角落とし下の隙間防止）
  const bwDirt = backwallDirtCache!;
  const bwStone = backwallStoneCache!;
  for (let ty = startTy; ty <= endTy; ty++) {
    const sy = ty * BLOCK_PX - camYi;
    const rowOff = ty * w;
    const lightRowOff = lfData ? (ty - lfMinTy) * lfW - lfMinTx : 0;
    for (let tx = startTx; tx <= endTx; tx++) {
      if (lfData && lfData[lightRowOff + tx] <= 0.03) continue; // 完全暗闇タイルは即スキップ

      const tile = tiles.at(rowOff + tx);
      // 坂の空いた三角には、低い側のマスと同じ背景を出す（地表なら空のまま）
      const slope = tile.rock === "air" ? 0 : slopeAt(state, tx, ty);
      const bw = getBackwallAt(state, tx - slope, ty);
      if (bw === "none") continue;

      // 固体タイルでも、周囲4近傍に空気がなければ完全に隠れるのでスキップ
      if (
        tile.rock !== "air" &&
        isSolid(tx, ty - 1) &&
        isSolid(tx, ty + 1) &&
        isSolid(tx - 1, ty) &&
        isSolid(tx + 1, ty)
      ) {
        continue;
      }

      const sx = tx * BLOCK_PX - camXi;
      const v = (tx * 31 + ty * 17) & 3;
      ctx.drawImage(bw === "dirt" ? bwDirt[v] : bwStone[v], sx, sy, BLOCK_PX, BLOCK_PX);

      // 背景壁のあるマスが空（背景壁なし）と接する上端に2pxの柔らかい影エッジ
      if (getBackwallAt(state, tx, ty - 1) === "none") {
        ctx.fillStyle = "rgba(6, 8, 14, 0.50)";
        ctx.fillRect(sx, sy, BLOCK_PX, 1);
        ctx.fillStyle = "rgba(6, 8, 14, 0.24)";
        ctx.fillRect(sx, sy + 1, BLOCK_PX, 1);
      }
    }
  }

  // 3) 町の設備（かまど・金床）
  const drawStation = (tx: number, groundY: number, label: string, bodyCol: string, accentCol: string, isFurnace: boolean) => {
    const sx = tx * BLOCK_PX - camXi;
    const y = groundY * BLOCK_PX - camYi;
    if (sx < -40 || sx > viewW + 40 || y < -40 || y > viewH + 40) return;

    // 外枠＋本体
    ctx.fillStyle = "#141821";
    ctx.fillRect(sx - 5, y - 23, 28, 23);
    ctx.fillStyle = bodyCol;
    ctx.fillRect(sx - 4, y - 22, 26, 22);
    // 上面ハイライト
    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.fillRect(sx - 4, y - 22, 26, 2);
    // 炉口・金属面
    ctx.fillStyle = accentCol;
    ctx.fillRect(sx + 2, y - 14, 14, 10);
    if (isFurnace) {
      ctx.fillStyle = "#ffe896";
      ctx.fillRect(sx + 5, y - 11, 8, 5);
    }
    ctx.fillStyle = "#fff";
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(label, sx + 9, y - 27);
  };
  drawStation(state.furnaceTx, furnaceGroundY, "石のかまど [F]", "#4e545e", "#f7a93b", true);
  drawStation(state.anvilTx, anvilGroundY, "金床 [F]", "#353b45", "#9aa4b2", false);

  // 4) 固体タイル・オートタイル・地層ブレンド・鉱石4階調
  const rockTex = rockTextureCache!;
  const cracks = crackSpritesCache!;
  const E = 2; // 露出面外周輪郭の太さ
  const C = 3; // 露出角の角落としpx
  const sec = performance.now() * 0.001;

  for (let ty = startTy; ty <= endTy; ty++) {
    const sy = ty * BLOCK_PX - camYi;
    const rowOff = ty * w;
    const lightRowOff = lfData ? (ty - lfMinTy) * lfW - lfMinTx : 0;

    for (let tx = startTx; tx <= endTx; tx++) {
      const lv = lfData ? lfData[lightRowOff + tx] : 1.0;
      if (lv <= 0.03) continue; // 完全暗闇は後段で #05070c 一括ランレングス塗りつぶし

      const tile = tiles.at(rowOff + tx);
      if (tile.rock === "air") continue;

      const sx = tx * BLOCK_PX - camXi;
      const rock = tile.rock;
      const vis = ROCK_VISUAL[rock];
      const v = (tx * 31 + ty * 17) & 3;
      const hash = (tx * 37 + ty * 73) & 255;

      // 坂は、空いている面（上と低い側）を塗らず、あとで斜めの面として描く
      const slope = slopeAt(state, tx, ty);
      const up = slope !== 0 || isSolid(tx, ty - 1);
      const dn = isSolid(tx, ty + 1);
      const lt = slope === 1 || isSolid(tx - 1, ty);
      const rt = slope === -1 || isSolid(tx + 1, ty);

      const tl = !up && !lt ? C : 0;
      const tr = !up && !rt ? C : 0;
      const br = !dn && !rt ? C : 0;
      const bl = !dn && !lt ? C : 0;
      const hasCornerCut = (tl | tr | br | bl) !== 0;

      if (slope !== 0) {
        // ドット絵に合わせて1pxずつの階段で切り抜く
        ctx.save();
        ctx.beginPath();
        for (let i = 0; i < BLOCK_PX; i++) {
          const hgt = i + 1;
          ctx.rect(slope > 0 ? sx + i : sx + BLOCK_PX - 1 - i, sy + BLOCK_PX - hgt, 1, hgt);
        }
        ctx.clip();
      }

      if (hasCornerCut) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(sx + tl, sy);
        ctx.lineTo(sx + BLOCK_PX - tr, sy);
        if (tr) ctx.lineTo(sx + BLOCK_PX, sy + tr);
        ctx.lineTo(sx + BLOCK_PX, sy + BLOCK_PX - br);
        if (br) ctx.lineTo(sx + BLOCK_PX - br, sy + BLOCK_PX);
        ctx.lineTo(sx + bl, sy + BLOCK_PX);
        if (bl) ctx.lineTo(sx, sy + BLOCK_PX - bl);
        ctx.lineTo(sx, sy + tl);
        ctx.closePath();
        ctx.clip();
      }

      // 4-a) 有機パッチ本体（ブロック間グリッド線なし）
      ctx.drawImage(rockTex[rock][v], sx, sy, BLOCK_PX, BLOCK_PX);

      // 4-b) 草付き土の上面草層（上に固体ブロックがある草は自然な土のまま）
      if (rock === "grass" && !up) {
        ctx.fillStyle = "#3a7832";
        ctx.fillRect(sx, sy, BLOCK_PX, 5);
        ctx.fillStyle = "#5ea844";
        ctx.fillRect(sx, sy + E, BLOCK_PX, 2);
        // 不規則な草の垂れ下がり歯
        const t1 = 2 + (hash % 4);
        const t2 = 8 + ((hash >> 2) % 4);
        const t3 = 13 + ((hash >> 4) % 3);
        ctx.fillStyle = "#2d5e27";
        ctx.fillRect(sx + t1, sy + 5, 3, 2);
        ctx.fillRect(sx + t2, sy + 5, 4, 1 + (hash & 1));
        ctx.fillStyle = "#3a7832";
        ctx.fillRect(sx + t3, sy + 5, 2, 2);

        // 左右が空気に露出していれば草の垂れ下がりも描画
        if (!lt) {
          ctx.fillStyle = "#3a7832";
          ctx.fillRect(sx + E, sy + 4, 2, 4);
          ctx.fillStyle = "#2d5e27";
          ctx.fillRect(sx + E, sy + 8, 1, 2);
        }
        if (!rt) {
          ctx.fillStyle = "#3a7832";
          ctx.fillRect(sx + BLOCK_PX - E - 2, sy + 4, 2, 4);
          ctx.fillStyle = "#2d5e27";
          ctx.fillRect(sx + BLOCK_PX - E - 1, sy + 8, 1, 2);
        }
      }

      // 4-c) 異種グループ（土系 vs 石系）の自然な地層ブレンド縁
      if (up && slope === 0 && ty > 0) {
        const nr = tiles.at((ty - 1) * w + tx).rock;
        if (nr !== "air" && ROCK_VISUAL[nr].group !== vis.group) {
          drawStrataBlendEdge(ctx, sx, sy, "top", ROCK_VISUAL[nr].mid, hash);
        }
      }
      if (dn && ty + 1 < h) {
        const nr = tiles.at((ty + 1) * w + tx).rock;
        if (nr !== "air" && ROCK_VISUAL[nr].group !== vis.group) {
          drawStrataBlendEdge(ctx, sx, sy, "bottom", ROCK_VISUAL[nr].mid, hash + 19);
        }
      }
      if (lt && tx > 0) {
        const nr = tiles.at(rowOff + tx - 1).rock;
        if (nr !== "air" && ROCK_VISUAL[nr].group !== vis.group) {
          drawStrataBlendEdge(ctx, sx, sy, "left", ROCK_VISUAL[nr].mid, hash + 37);
        }
      }
      if (rt && tx + 1 < w) {
        const nr = tiles.at(rowOff + tx + 1).rock;
        if (nr !== "air" && ROCK_VISUAL[nr].group !== vis.group) {
          drawStrataBlendEdge(ctx, sx, sy, "right", ROCK_VISUAL[nr].mid, hash + 53);
        }
      }

      // 4-d) 鉱石4階調＆6シルエットスプライト
      if (tile.oreId) {
        const ore = ORE_BY_ID[tile.oreId];
        if (ore) {
          if (ore.glowColor && lv > 0.12) {
            ctx.fillStyle = `${ore.glowColor}33`;
            ctx.fillRect(sx, sy, BLOCK_PX, BLOCK_PX);
          }
          ctx.drawImage(getOreSprite(ore, ore.silhouette === "stain" ? (tx * 7 + ty * 13) & 3 : 0), sx, sy);

          // 明るく照らされた金属・発光鉱石の控えめなキラッ演出
          if (lv > 0.35 && (ore.luster === "metallic" || ore.luster === "luminescent" || ore.luster === "iridescent")) {
            const phase = (sec * 1.6 + tx * 0.87 + ty * 1.31) % 4.2;
            if (phase < 0.22) {
              ctx.fillStyle = "rgba(255,255,255,0.78)";
              ctx.fillRect(sx + 5 + (hash % 7), sy + 4 + ((hash >> 3) % 7), 2, 2);
            }
          }
        }
      }

      // 4-e) 空気に接する外周面だけ濃い輪郭線(2px)＋内側ハイライト(1px)/影(1px)
      const edgeCol = rock === "grass" && up && slope === 0 ? ROCK_VISUAL.dirt.edge : vis.edge;
      const hiCol = rock === "grass" && up && slope === 0 ? ROCK_VISUAL.dirt.hi : vis.hi;

      if (!up) {
        ctx.fillStyle = edgeCol;
        ctx.fillRect(sx, sy, BLOCK_PX, E);
        ctx.fillStyle = hiCol;
        ctx.fillRect(sx + (lt ? 0 : E), sy + E, BLOCK_PX - (lt ? 0 : E) - (rt ? 0 : E), 1);
      }
      if (!dn) {
        ctx.fillStyle = edgeCol;
        ctx.fillRect(sx, sy + BLOCK_PX - E, BLOCK_PX, E);
        ctx.fillStyle = "rgba(0,0,0,0.32)";
        ctx.fillRect(sx + (lt ? 0 : E), sy + BLOCK_PX - E - 1, BLOCK_PX - (lt ? 0 : E) - (rt ? 0 : E), 1);
      }
      if (!lt) {
        ctx.fillStyle = edgeCol;
        ctx.fillRect(sx, sy, E, BLOCK_PX);
      }
      if (!rt) {
        ctx.fillStyle = edgeCol;
        ctx.fillRect(sx + BLOCK_PX - E, sy, E, BLOCK_PX);
      }

      // 角落としした斜め辺の輪郭補強
      if (hasCornerCut) {
        ctx.fillStyle = edgeCol;
        if (tl) ctx.fillRect(sx + 1, sy + 1, 3, 3);
        if (tr) ctx.fillRect(sx + BLOCK_PX - 4, sy + 1, 3, 3);
        if (br) ctx.fillRect(sx + BLOCK_PX - 4, sy + BLOCK_PX - 4, 3, 3);
        if (bl) ctx.fillRect(sx + 1, sy + BLOCK_PX - 4, 3, 3);
      }

      if (hasCornerCut) {
        ctx.restore();
      }

      if (slope !== 0) {
        for (let i = 0; i < BLOCK_PX; i++) {
          const x = slope > 0 ? sx + i : sx + BLOCK_PX - 1 - i;
          const y = sy + BLOCK_PX - 1 - i;
          const room = i + 1;
          if (rock === "grass") {
            ctx.fillStyle = "#3a7832";
            ctx.fillRect(x, y, 1, Math.min(room, 7 + ((i * 5 + hash) % 3)));
            ctx.fillStyle = "#5ea844";
            ctx.fillRect(x, y + 2, 1, Math.min(Math.max(0, room - 2), 2));
          } else {
            ctx.fillStyle = hiCol;
            ctx.fillRect(x, y + 2, 1, Math.min(Math.max(0, room - 2), 2));
          }
          ctx.fillStyle = edgeCol;
          ctx.fillRect(x, y, 1, Math.min(room, 3));
        }
        ctx.restore();
      }

      // 4-f) 草付き土の露出上面に小さな草葉ドット（sy - 2 〜 -4）
      if (rock === "grass" && !up) {
        const gx1 = 3 + (hash % 4);
        const gx2 = 9 + ((hash >> 2) % 4);
        const gx3 = 14 + ((hash >> 4) % 2);
        const h1 = 2 + (hash & 1);
        const h2 = 3 + ((hash >> 1) & 1);
        ctx.fillStyle = "#4e963a";
        ctx.fillRect(sx + gx1, sy - h1, 2, h1);
        ctx.fillRect(sx + gx2, sy - h2, 2, h2);
        if ((hash & 3) !== 0) {
          ctx.fillRect(sx + gx3, sy - 2, 2, 2);
        }
        ctx.fillStyle = "#7ed459";
        ctx.fillRect(sx + gx2, sy - h2, 2, 1);
      }
    }
  }

  // 4.5) 連続水面描画（固体タイル直後・暗闇オーバーレイ前）
  for (let ty = startTy; ty <= endTy; ty++) {
    const sy = ty * BLOCK_PX - camYi;
    const rowOff = ty * w;
    const lightRowOff = lfData ? (ty - lfMinTy) * lfW - lfMinTx : 0;
    for (let tx = startTx; tx <= endTx; tx++) {
      if (lfData && lfData[lightRowOff + tx] <= 0.03) continue; // 完全暗闇スキップ
      const tile = tiles.at(rowOff + tx);
      if (tile.rock !== "air" || tile.water === undefined || tile.water < 0.025) continue;
      const sx = tx * BLOCK_PX - camXi;
      drawContinuousLiquid(ctx, state, tx, ty, sx, sy, sec);
    }
  }

  // 5) 地下深度ライティングの暗闇オーバーレイ（LUT参照＋水平ランレングス結合でゼロ文字列生成・描画コール激減）
  if (!fullbright && lfData) {
    const SKIP_KEY = 256;
    const PITCH_BLACK_KEY = -1;
    for (let ty = startTy; ty <= endTy; ty++) {
      const sy = ty * BLOCK_PX - camYi;
      const lightRowOff = (ty - lfMinTy) * lfW - lfMinTx;
      let runStartTx = startTx;
      let runKey = SKIP_KEY;

      for (let tx = startTx; tx <= endTx; tx++) {
        const lv = lfData[lightRowOff + tx];
        const key =
          lv >= 0.99
            ? SKIP_KEY
            : lv <= 0.03
              ? PITCH_BLACK_KEY
              : Math.max(0, Math.min(255, (lv * 255 + 0.5) | 0));

        if (key !== runKey) {
          if (runKey !== SKIP_KEY) {
            ctx.fillStyle = runKey === PITCH_BLACK_KEY ? "#05070c" : DARK_FILL_LUT[runKey];
            ctx.fillRect(runStartTx * BLOCK_PX - camXi, sy, (tx - runStartTx) * BLOCK_PX, BLOCK_PX);
          }
          runStartTx = tx;
          runKey = key;
        }
      }
      if (runKey !== SKIP_KEY) {
        ctx.fillStyle = runKey === PITCH_BLACK_KEY ? "#05070c" : DARK_FILL_LUT[runKey];
        ctx.fillRect(runStartTx * BLOCK_PX - camXi, sy, (endTx + 1 - runStartTx) * BLOCK_PX, BLOCK_PX);
      }
    }
  }

  // 5.5) 高コントラスト3段階ヒビ割れ（暗闇オーバーレイ直後に破壊中1タイル限定で描画・離すと即消滅）
  if (
    activeMining &&
    activeMining.progress > 0.03 &&
    activeMining.tx >= startTx &&
    activeMining.tx <= endTx &&
    activeMining.ty >= startTy &&
    activeMining.ty <= endTy
  ) {
    const mTile = tiles.at(activeMining.ty * w + activeMining.tx);
    if (mTile.rock !== "air") {
      const sx = activeMining.tx * BLOCK_PX - camXi;
      const sy = activeMining.ty * BLOCK_PX - camYi;
      const stage = activeMining.progress >= 0.68 ? 2 : activeMining.progress >= 0.36 ? 1 : 0;
      ctx.drawImage(cracks[stage], sx, sy, BLOCK_PX, BLOCK_PX);
    }
  }

  // 6) 地下にいるときの柔らかい暖色ランタン・ビネット光（暗闇タイルの奥はすでに#05070cで完全遮蔽済み）
  const playerScreenX = Math.round(p.x + 15.3 - camXi);
  const playerScreenY = Math.round(p.y + 24 - camYi);
  const playerSurfY = getSurfaceYAt(state, pTx);
  const playerHasBackwall = getBackwallAt(state, pTx, pTy) !== "none";
  if (!fullbright && pTy > playerSurfY && playerHasBackwall) {
    const depthAlpha = Math.min(1, (pTy - playerSurfY) / 4);
    const lanternRadius = BLOCK_PX * 6.5;
    const halo = ctx.createRadialGradient(
      playerScreenX,
      playerScreenY,
      BLOCK_PX * 0.4,
      playerScreenX,
      playerScreenY,
      lanternRadius,
    );
    halo.addColorStop(0, `rgba(255, 210, 125, ${(0.14 * depthAlpha).toFixed(3)})`);
    halo.addColorStop(0.45, `rgba(255, 178, 86, ${(0.06 * depthAlpha).toFixed(3)})`);
    halo.addColorStop(1, "rgba(255, 160, 70, 0)");
    ctx.fillStyle = halo;
    ctx.fillRect(
      playerScreenX - lanternRadius,
      playerScreenY - lanternRadius,
      lanternRadius * 2,
      lanternRadius * 2,
    );
  }

  // 7) パーティクル（破片・土煙・ダッシュ火花：暗闇オーバーレイ後・プレイヤー直前に描画）
  if (effects && effects.particles.length > 0) {
    ctx.save();
    for (const pt of effects.particles) {
      if (pt.life <= 0) continue;
      const sx = Math.round(pt.x - camXi);
      const sy = Math.round(pt.y - camYi);
      if (sx < -pt.size || sx > viewW + pt.size || sy < -pt.size || sy > viewH + pt.size) {
        continue;
      }
      const fadeWindow = Math.max(0.001, pt.maxLife * 0.35);
      ctx.globalAlpha = Math.max(0, Math.min(1, pt.life / fadeWindow));
      ctx.fillStyle = pt.color;
      ctx.fillRect(sx, sy, pt.size, pt.size);
    }
    ctx.restore();
  }

  // 8) ダッシュ残像＆主人公（スケール1.8＝51.3px・6パーツ関節分離描画）
  if (effects && effects.afterimages.length > 0) {
    for (const ai of effects.afterimages) {
      if (ai.life <= 0) continue;
      const maxLife = ai.maxLife > 0 ? ai.maxLife : PHYSICS.AFTERIMAGE_LIFE;
      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, ai.life / maxLife)) * 0.45;
      drawCharacter(ctx, p, ai.x, ai.y, ai.facing, camXi, camYi, true);
      ctx.restore();
    }
  }
  // 坂では絵だけを地面に合わせて下げる（急に動かないよう少しずつ寄せる）
  drawDrop += (slopeDrawDrop(state) - drawDrop) * 0.4;
  drawCharacter(ctx, p, p.x, p.y + drawDrop, p.facing, camXi, camYi, false, effects?.heldItem);

  // 9) 掘り進み：次に掘るマスをまとめて囲む（最初の1マスは明るく）
  if (effects?.digCells) {
    effects.digCells.forEach(([tx, ty], i) => {
      ctx.strokeStyle = i === 0 ? "#ffd57a" : "rgba(255, 213, 122, 0.45)";
      ctx.lineWidth = i === 0 ? 2 : 1;
      ctx.strokeRect(tx * BLOCK_PX - camXi + 1, ty * BLOCK_PX - camYi + 1, BLOCK_PX - 2, BLOCK_PX - 2);
    });
  } else if (hoverTx >= 0 && hoverTx < state.width && hoverTy >= 0 && hoverTy < state.height) {
    ctx.strokeStyle = inReach ? "#ffd57a" : "rgba(255, 255, 255, 0.35)";
    ctx.lineWidth = inReach ? 2 : 1.5;
    ctx.strokeRect(
      hoverTx * BLOCK_PX - camXi + 1,
      hoverTy * BLOCK_PX - camYi + 1,
      BLOCK_PX - 2,
      BLOCK_PX - 2,
    );
  }
}
