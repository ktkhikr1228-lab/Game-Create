import { METAL_BY_ID, type MetalId } from "../data/metals";
import { ORE_BY_ID } from "../data/ores";
import type { RockId } from "../data/rocks";
import { TREE_BY_ID, type TreeId } from "../data/trees";

/** 16×16 ドット絵アイコンの dataURL キャッシュ（毎フレーム生成ゼロ） */
const iconCache = new Map<string, string>();

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hashString(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

function px(g: CanvasRenderingContext2D, x: number, y: number, col: string, w = 1, h = 1): void {
  g.fillStyle = col;
  g.fillRect(x, y, w, h);
}

function renderIcon16(key: string, draw: (g: CanvasRenderingContext2D) => void): string {
  const cached = iconCache.get(key);
  if (cached) return cached;

  const canvas = document.createElement("canvas");
  canvas.width = 16;
  canvas.height = 16;
  const g = canvas.getContext("2d");
  if (g) {
    g.imageSmoothingEnabled = false;
    draw(g);
  }
  const url = canvas.toDataURL();
  iconCache.set(key, url);
  return url;
}

// ============================================================================
// パレット定義（alpha-ore-tree-catalog.html / renderer.ts 準拠）
// ============================================================================

type Palette4 = readonly [string, string, string, string]; // [暗縁, 主色, 明面, 光沢]
type Palette3 = readonly [string, string, string]; // [暗, 中, 明]

const METAL_PALETTE: Record<MetalId | "starter" | "bronze", Palette4> = {
  bronze: ["#4f3510", "#b0813a", "#d9ab5c", "#f7e0a6"],
  starter: ["#3a404a", "#7c8696", "#aeb8c7", "#e6edf5"],
  copper: ["#5e2812", "#c86d44", "#ed9a6b", "#ffe1c2"],
  tin: ["#4a525e", "#9aa4b2", "#cbd4e0", "#f5f9ff"],
  iron: ["#383e47", "#7f8894", "#b3bcc9", "#e6eef8"],
  lead: ["#262a33", "#545b68", "#7d8696", "#b2bccb"],
  silver: ["#667180", "#c2ccd9", "#e6eef7", "#ffffff"],
  gold: ["#7a4c08", "#e6a71c", "#ffd84d", "#fff8bd"],
  zinc: ["#46515c", "#8c9ba8", "#bdcbd6", "#eaf2f7"],
  arsenic: ["#2d333d", "#636c7a", "#939ead", "#b5e0a8"],
};

const TREE_WOOD_PALETTE: Record<TreeId, Palette3> = {
  oak: ["#3b2515", "#573820", "#754e30"],
  hickory: ["#4f4842", "#70675e", "#91877b"],
  ash: ["#5c544b", "#82786c", "#a89e90"],
  teak: ["#4d2214", "#733520", "#994b2f"],
  lignum_vitae: ["#1c1410", "#30231b", "#4c3b2c"],
  bamboo: ["#265224", "#4e9942", "#84cf68"],
  yew: ["#542619", "#7d3a26", "#a85439"],
};

const TREE_LEAF_DEBRIS: Record<TreeId, string> = {
  oak: "#327335",
  hickory: "#9ec232",
  ash: "#6ec45c",
  teak: "#246e5a",
  lignum_vitae: "#255733",
  bamboo: "#68b872",
  yew: "#245c34",
};

type HostRockKey = "stone" | "deep" | "mud" | "sand" | "mag";

const HOST_ROCK_PALETTE: Record<HostRockKey, Palette3> = {
  stone: ["#4c5563", "#636e80", "#7c889c"],
  deep: ["#2b303b", "#3d4454", "#545e73"],
  mud: ["#2e2a1f", "#423c2d", "#55543e"],
  sand: ["#8a643d", "#a67a49", "#bf925c"],
  mag: ["#2b233b", "#3d3354", "#544773"],
};

const ORE_HOST_ROCK: Record<string, HostRockKey> = {
  native_copper: "stone",
  copper_stain: "stone",
  iron_stain: "stone",
  malachite: "stone",
  azurite: "stone",
  cuprite: "stone",
  chalcopyrite: "deep",
  cassiterite: "stone",
  arsenopyrite: "deep",
  sphalerite: "stone",
  limonite: "mud",
  hematite: "deep",
  magnetite: "mag",
  siderite: "sand",
  galena: "stone",
  native_gold: "stone",
  coal: "stone",
  limestone: "sand",
  fluorite: "deep",
  pyrite: "stone",
  quartz: "stone",
  tourmaline: "deep",
  cinnabar: "stone",
  stibnite: "deep",
  chromite: "deep",
  scheelite: "deep",
  lantern_stone: "deep",
  cryo_ore: "deep",
};

const ORE_PALETTE_4: Record<string, Palette4> = {
  // 銅(5)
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
  copper_stain: ["#2a5f4a", "#3f9a72", "#74c39b", "#a9dcc0"],
  iron_stain: ["#5e2c17", "#9c5128", "#c67a41", "#dca268"],
};

const ROCK_BLOCK_STYLE: Record<
  Exclude<RockId, "air">,
  { edge: string; hi: string; dark: string; mid: string; light: string }
> = {
  dirt: { edge: "#3d2515", hi: "#b37c50", dark: "#6b4428", mid: "#875836", light: "#a36e46" },
  grass: { edge: "#1f3b1a", hi: "#7ed459", dark: "#6b4428", mid: "#875836", light: "#a36e46" },
  sand: { edge: "#6e5124", hi: "#fae5aa", dark: "#c49b52", mid: "#deb86d", light: "#f2d694" },
  stone: { edge: "#242933", hi: "#9aa6ba", dark: "#525b6b", mid: "#697487", light: "#8490a6" },
  sedimentary: { edge: "#47301a", hi: "#c49e72", dark: "#664e34", mid: "#8a6d4b", light: "#a3835c" },
  hydrothermal: { edge: "#1e1c2b", hi: "#8480a6", dark: "#3e3c52", mid: "#504e69", light: "#676482" },
  plutonic: { edge: "#13161e", hi: "#5c667d", dark: "#252a36", mid: "#323847", light: "#434b5e" },
  hardmode_floor: { edge: "#0b0812", hi: "#4e4170", dark: "#161221", mid: "#221c33", light: "#332b4a" },
  mud: { edge: "#1f1a12", hi: "#7d6d4e", dark: "#40371f", mid: "#55492f", light: "#6a5c3f" },
  anomalous: { edge: "#071a1f", hi: "#6fd6c4", dark: "#163638", mid: "#1f4a4c", light: "#2c6563" },
};

function drawOrganicFill(
  g: CanvasRenderingContext2D,
  seed: number,
  cDark: string,
  cMid: string,
  cLight: string,
  x0 = 0,
  y0 = 0,
  w = 16,
  h = 16,
): void {
  const r = seededRng(seed);
  px(g, x0, y0, cMid, w, h);
  for (let i = 0; i < 14; i++) {
    const pw = 2 + Math.floor(r() * 3);
    const ph = 2 + Math.floor(r() * 2);
    const rx = x0 + Math.floor(r() * Math.max(1, w - pw));
    const ry = y0 + Math.floor(r() * Math.max(1, h - ph));
    px(g, rx, ry, r() > 0.5 ? cDark : cLight, pw, ph);
  }
  for (let i = 0; i < 10; i++) {
    const rx = x0 + Math.floor(r() * w);
    const ry = y0 + Math.floor(r() * h);
    px(g, rx, ry, r() > 0.5 ? cLight : cDark, 1, 1);
  }
}

// ============================================================================
// 1) ツルハシ アイコン（斜め構えドット絵）
// ============================================================================

export function getPickaxeIcon(headMetal: MetalId | "starter" | "bronze", handleTree: TreeId): string {
  return renderIcon16(`pickaxe:${headMetal}:${handleTree}`, (g) => {
    const [h0, h1, h2] = TREE_WOOD_PALETTE[handleTree] ?? TREE_WOOD_PALETTE.oak;
    const [m0, m1, m2, m3] = METAL_PALETTE[headMetal] ?? METAL_PALETTE.starter;

    // 1) 斜めの柄（左下→右上）＋暗縁
    const handlePts: readonly [number, number][] = [
      [2, 13], [3, 12], [4, 11], [5, 10], [6, 9], [7, 8], [8, 7], [9, 6], [10, 5],
    ];
    for (const [x, y] of handlePts) {
      px(g, x - 1, y, "#17110d", 3, 2);
      px(g, x, y - 1, "#17110d", 2, 3);
    }
    for (let i = 0; i < handlePts.length; i++) {
      const [x, y] = handlePts[i];
      px(g, x, y, i % 3 === 0 ? h0 : h1, 2, 1);
      px(g, x, y, h2, 1, 1);
    }
    // 柄尻のキャップ
    px(g, 2, 13, h0, 2, 2);
    px(g, 2, 13, h2, 1, 1);

    // 2) ツルハシ頭部（右上から弧を描く両刃ピック）
    // 外枠シルエット
    const headOutline: readonly [number, number, number, number][] = [
      [4, 2, 7, 2],
      [6, 1, 6, 2],
      [9, 2, 4, 4],
      [11, 4, 4, 5],
      [12, 8, 3, 4],
      [13, 11, 2, 2],
    ];
    for (const [x, y, w, h] of headOutline) {
      px(g, x, y, m0, w, h);
    }
    // 金属本体（中色）
    px(g, 5, 2, m1, 6, 1);
    px(g, 7, 2, m1, 5, 2);
    px(g, 10, 3, m1, 3, 3);
    px(g, 11, 5, m1, 3, 4);
    px(g, 12, 8, m1, 2, 3);
    px(g, 13, 11, m1, 1, 1);
    // 左上先端の鋭いエッジ
    px(g, 4, 3, m0, 2, 1);
    px(g, 5, 2, m2, 2, 1);
    // 明面ハイライト
    px(g, 7, 2, m2, 4, 1);
    px(g, 10, 3, m2, 2, 2);
    px(g, 12, 5, m2, 1, 4);
    px(g, 13, 9, m2, 1, 2);
    // 光沢キラリ
    px(g, 9, 2, m3, 2, 1);
    px(g, 11, 4, m3, 1, 1);
    px(g, 12, 6, m3, 1, 1);
    // 柄と頭の接合バンド
    px(g, 9, 5, "#17110d", 2, 2);
    px(g, 10, 5, m0, 1, 1);
  });
}

// ============================================================================
// 2) ブロック アイコン（有機パッチ＋外周枠・草土は上面草層付き）
// ============================================================================

export function getBlockIcon(rock: RockId): string {
  return renderIcon16(`block:${rock}`, (g) => {
    if (rock === "air") {
      px(g, 2, 2, "#2b3344", 12, 12);
      return;
    }

    const style = ROCK_BLOCK_STYLE[rock] ?? ROCK_BLOCK_STYLE.stone;
    const seed = 700 + hashString(rock);

    if (rock === "sedimentary") {
      // 層状バンド堆積岩
      const bands = ["#8a6d4b", "#735a3d", "#a3835c", "#664e34"];
      const r = seededRng(seed);
      for (let y = 1; y < 15; y++) {
        px(g, 1, y, bands[Math.floor(y / 2) & 3], 14, 1);
      }
      for (let i = 0; i < 14; i++) {
        px(g, 1 + Math.floor(r() * 12), 1 + Math.floor(r() * 14), r() > 0.5 ? "#a3835c" : "#664e34", 2, 1);
      }
    } else {
      drawOrganicFill(g, seed, style.dark, style.mid, style.light, 1, 1, 14, 14);
      if (rock === "sand") {
        px(g, 3, 5, "#fae6b4", 5, 1);
        px(g, 8, 10, "#fae6b4", 5, 1);
      }
    }

    // 草土は上面草層＋垂れ下がり歯を描画
    if (rock === "grass") {
      px(g, 1, 1, "#3a7832", 14, 4);
      px(g, 1, 1, "#5ea844", 14, 2);
      px(g, 2, 5, "#2d5e27", 3, 2);
      px(g, 7, 5, "#2d5e27", 3, 1);
      px(g, 11, 5, "#3a7832", 3, 2);
    }

    // 内側ハイライト＆底影
    px(g, 1, 1, style.hi, 14, 1);
    px(g, 1, 14, "rgba(0,0,0,0.34)", 14, 1);
    px(g, 14, 2, "rgba(0,0,0,0.22)", 1, 12);

    // 外周枠（1px暗輪郭）
    px(g, 0, 0, style.edge, 16, 1);
    px(g, 0, 15, style.edge, 16, 1);
    px(g, 0, 0, style.edge, 1, 16);
    px(g, 15, 0, style.edge, 1, 16);
  });
}

// ============================================================================
// 3) 鉱石26種 アイコン（4階調パレット＆6シルエット・母岩に埋まった鉱石塊）
// ============================================================================

export function getOreIcon(oreId: string): string {
  return renderIcon16(`ore:${oreId}`, (g) => {
    const ore = ORE_BY_ID[oreId];
    const pal: Palette4 =
      ORE_PALETTE_4[oreId] ??
      (ore
        ? [
            ore.primaryColors[1] ?? ore.primaryColors[0],
            ore.primaryColors[0],
            ore.primaryColors[2] ?? ore.primaryColors[0],
            "#ffffff",
          ]
        : ["#3a404a", "#7c8696", "#aeb8c7", "#ffffff"]);
    const [c0, c1, c2, c3] = pal;

    const hostKey: HostRockKey = ORE_HOST_ROCK[oreId] ?? "stone";
    const [rDark, rMid, rLight] = HOST_ROCK_PALETTE[hostKey];
    const seed = hashString(oreId);
    const r = seededRng(seed);

    // 母岩塊の下地（四隅を1px落とした鉱石塊シルエット）
    drawOrganicFill(g, seed + 17, rDark, rMid, rLight, 1, 1, 14, 14);
    px(g, 1, 1, rLight, 14, 1);
    px(g, 1, 14, rDark, 14, 1);

    // 発光鉱石の微光下地
    if (ore?.glowColor) {
      px(g, 2, 2, `${ore.glowColor}28`, 12, 12);
    }

    const silhouette = ore?.silhouette ?? "grain_polyhedron";

    if (silhouette === "nugget_branch") {
      // ① 塊・枝状（4階調の有機塊）
      const nuggets: readonly [number, number, number, number][] = [
        [2, 2, 5, 4],
        [9, 2, 5, 5],
        [3, 9, 6, 5],
        [10, 9, 4, 4],
      ];
      for (const [x, y, w, h] of nuggets) {
        px(g, x, y, c0, w, h);
        px(g, x + 1, y + 1, c1, Math.max(1, w - 2), Math.max(1, h - 2));
        px(g, x + 1, y + 1, c2, Math.max(1, w - 3), 1);
        px(g, x + 1, y + 1, c3, 1, 1);
      }
      px(g, 7, 6, c0, 2, 2);
      px(g, 7, 6, c1, 1, 1);
    } else if (silhouette === "banded_stratum") {
      // ② 縞・層状（うねるバンド）
      const phase = (seed % 17) * 0.4;
      for (let x = 1; x < 15; x++) {
        const wave = Math.round(Math.sin(x * 0.55 + phase) * 1.1);
        px(g, x, 3 + wave, c0, 1, 4);
        px(g, x, 4 + wave, c1, 1, 2);
        px(g, x, 4 + wave, c2, 1, 1);
        px(g, x, 10 - wave, c0, 1, 4);
        px(g, x, 11 - wave, c1, 1, 2);
        if (x % 3 === 0) px(g, x, 11 - wave, c3, 1, 1);
      }
    } else if (silhouette === "cube_crystal") {
      // ③ 立方体キューブ結晶
      const cubes: readonly [number, number, number][] = [
        [2, 2, 5],
        [9, 3, 4],
        [3, 9, 5],
        [10, 9, 4],
      ];
      for (const [x, y, sz] of cubes) {
        px(g, x, y, c0, sz, sz);
        px(g, x + 1, y + 1, c1, sz - 2, sz - 2);
        px(g, x + 1, y + 1, c2, sz - 2, 1);
        px(g, x + 1, y + 1, c3, 1, 1);
      }
    } else if (silhouette === "needle_column") {
      // ④ 針・柱状結晶束（トルマリンは紅緑バイカラー）
      const isTourmaline = oreId === "tourmaline";
      const needles: readonly [number, number, number][] = [
        [3, 2, 6],
        [5, 4, 7],
        [10, 2, 7],
        [12, 5, 6],
        [7, 8, 6],
      ];
      needles.forEach(([x, y, len], ni) => {
        px(g, x - 1, y, c0, 3, len);
        if (isTourmaline) {
          const half = Math.ceil(len / 2);
          px(g, x, y, ni % 2 === 0 ? c1 : c2, 1, half);
          px(g, x, y + half, ni % 2 === 0 ? c2 : c1, 1, len - half);
          px(g, x, y, c3, 1, 1);
        } else {
          px(g, x, y, c1, 1, len);
          px(g, x, y, c2, 1, Math.max(2, len - 3));
          px(g, x, y, c3, 1, 1);
        }
      });
    } else if (silhouette === "grain_polyhedron") {
      // ⑤ 粒・多面体（金属・樹脂・玉虫光沢）
      const isIridescent = ore?.luster === "iridescent";
      for (let i = 0; i < 8; i++) {
        const gx = 2 + Math.floor(r() * 10);
        const gy = 2 + Math.floor(r() * 10);
        px(g, gx, gy, c0, 3, 3);
        px(g, gx + 1, gy + 1, isIridescent && i % 2 === 1 ? c2 : c1, 2, 2);
        px(g, gx + 1, gy + 1, isIridescent && i % 3 === 0 ? c3 : c2, 1, 1);
        if (i % 3 === 0 && !isIridescent) {
          px(g, gx + 1, gy + 1, c3, 1, 1);
        }
      }
    } else if (silhouette === "stain") {
      // ⑦ 染み（石の表面ににじむ色）
      for (let i = 0; i < 9; i++) {
        const w = 3 + Math.floor(r() * 4);
        const x = 1 + Math.floor(r() * (14 - w));
        const y = 2 + Math.floor(r() * 10);
        px(g, x, y, i % 3 === 0 ? c0 : c1, w, 2);
        if (i % 2 === 0) px(g, x + 1, y, c2, w - 2, 1);
      }
    } else {
      // ⑥ 発光・冷気脈
      const pts: readonly [number, number][] = [
        [3, 3], [4, 4], [5, 5], [6, 5], [7, 6], [8, 7], [9, 8], [10, 8],
        [11, 9], [12, 10], [7, 8], [6, 9], [5, 10], [4, 11],
      ];
      for (const [x, y] of pts) {
        px(g, x - 1, y - 1, c0, 3, 3);
      }
      for (const [x, y] of pts) {
        px(g, x, y, c1, 2, 2);
        px(g, x, y, c2, 1, 1);
      }
      px(g, 6, 6, c3, 2, 2);
      px(g, 11, 9, c3, 1, 1);
      px(g, 4, 4, c3, 1, 1);
    }

    // 塊の角落とし＋暗輪郭（通常の四角ブロックと視認差別化）
    g.clearRect(0, 0, 2, 2);
    g.clearRect(14, 0, 2, 2);
    g.clearRect(0, 14, 2, 2);
    g.clearRect(14, 14, 2, 2);

    const outline = "#12151c";
    px(g, 2, 0, outline, 12, 1);
    px(g, 2, 15, outline, 12, 1);
    px(g, 0, 2, outline, 1, 12);
    px(g, 15, 2, outline, 1, 12);
    px(g, 1, 1, outline, 1, 1);
    px(g, 14, 1, outline, 1, 1);
    px(g, 1, 14, outline, 1, 1);
    px(g, 14, 14, outline, 1, 1);
  });
}

// ============================================================================
// 4) 木材板 アイコン（全7樹種・alpha-ore-tree-catalog.html の WOOD_BLOCK_TEX 準拠）
// ============================================================================

export function getWoodIcon(treeId: TreeId): string {
  return renderIcon16(`wood:${treeId}`, (g) => {
    const [t0, t1, t2] = TREE_WOOD_PALETTE[treeId] ?? TREE_WOOD_PALETTE.oak;

    // 横板4段＋横継ぎ目
    [0, 4, 8, 12].forEach((y, i) => {
      px(g, 0, y, i % 2 ? t1 : t2, 16, 3);
      px(g, 0, y + 3, t0, 16, 1);
    });
    // 縦の継ぎ目（板目）
    px(g, 5, 0, t0, 1, 4);
    px(g, 11, 4, t0, 1, 4);
    px(g, 4, 8, t0, 1, 4);
    px(g, 12, 12, t0, 1, 4);

    // 竹のみ節の強調アクセント
    if (treeId === "bamboo") {
      px(g, 5, 0, "#1b3818", 1, 4);
      px(g, 11, 4, "#1b3818", 1, 4);
      px(g, 4, 8, "#1b3818", 1, 4);
      px(g, 12, 12, "#1b3818", 1, 4);
    }

    // 1pxの引き締め外枠
    px(g, 0, 0, "rgba(0,0,0,0.42)", 16, 1);
    px(g, 0, 15, "rgba(0,0,0,0.52)", 16, 1);
    px(g, 0, 0, "rgba(0,0,0,0.42)", 1, 16);
    px(g, 15, 0, "rgba(0,0,0,0.52)", 1, 16);
  });
}

// ============================================================================
// 5) 金属インゴット（延べ棒）アイコン（全8金属＋金属光沢ハイライト）
// ============================================================================

export function getMetalIcon(metalId: MetalId): string {
  return renderIcon16(`metal:${metalId}`, (g) => {
    const [m0, m1, m2, m3] =
      METAL_PALETTE[metalId] ??
      (["#3a404a", METAL_BY_ID[metalId]?.color ?? "#8c96a6", "#c4cdd9", "#ffffff"] as const);

    // 下部の接地影
    px(g, 2, 13, "rgba(0,0,0,0.38)", 12, 1);

    // 台形インゴットの外枠シルエット
    px(g, 5, 3, m0, 7, 1);
    px(g, 4, 4, m0, 9, 1);
    px(g, 3, 5, m0, 11, 2);
    px(g, 2, 7, m0, 12, 5);
    px(g, 3, 12, m0, 10, 1);

    // 上面（明るい傾斜面）
    px(g, 5, 4, m2, 7, 1);
    px(g, 4, 5, m2, 8, 2);
    px(g, 3, 7, m2, 7, 1);

    // 正面・側面（金属主色＋陰影）
    px(g, 3, 8, m1, 7, 3);
    px(g, 10, 7, m1, 3, 4);
    px(g, 11, 6, m1, 2, 2);
    // 右側面の暗いベベル
    px(g, 10, 8, m0, 1, 3);
    px(g, 12, 7, m0, 1, 4);
    px(g, 4, 11, m0, 8, 1);

    // 金属光沢ハイライト（斜めキラリ）
    px(g, 6, 4, m3, 3, 1);
    px(g, 5, 5, m3, 2, 1);
    px(g, 4, 6, m3, 1, 1);
    px(g, 9, 5, m3, 1, 1);
  });
}

// ============================================================================
// 6) 破壊破片パーティクル用の色取得ヘルパ
// ============================================================================

/** ブロック（鉱石あり／なし）の破片2色を取得 */
export function getBlockDebrisColors(rock: RockId, oreId?: string): [string, string] {
  if (oreId) {
    const pal = ORE_PALETTE_4[oreId];
    if (pal) return [pal[1], pal[2]];
    const ore = ORE_BY_ID[oreId];
    if (ore && ore.primaryColors.length > 0) {
      return [ore.primaryColors[0], ore.primaryColors[1] ?? ore.primaryColors[0]];
    }
  }
  if (rock === "grass") return ["#5ea844", "#875836"];
  if (rock === "air") return ["#8c96a6", "#697487"];
  const style = ROCK_BLOCK_STYLE[rock] ?? ROCK_BLOCK_STYLE.stone;
  return [style.mid, style.light];
}

/** 木の破片色を取得（[樹皮色, 葉色]） */
export function getTreeDebrisColors(treeId: TreeId): [string, string] {
  const wood = TREE_WOOD_PALETTE[treeId];
  const leaf = TREE_LEAF_DEBRIS[treeId];
  if (wood && leaf) return [wood[1], leaf];
  const def = TREE_BY_ID[treeId];
  return [def?.trunkColors[0] ?? "#6b4c35", def?.foliageColors[0] ?? "#327335"];
}
