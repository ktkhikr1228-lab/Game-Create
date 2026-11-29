import { METAL_CATALOG, PICKAXE_HARDNESS_SCALE, type MetalId } from "../data/metals";
import { PHYSICS } from "../data/physics";
import type { RockId } from "../data/rocks";
import { TREE_CATALOG, type SurfaceBiomeId, type TreeId } from "../data/trees";
import { SeededRng } from "./rng";
import {
  BLOCK_PX,
  type BackwallId,
  type Inventory,
  type Tile,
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

function biomeAt(tx: number, width: number): SurfaceBiomeId {
  const r = tx / width;
  if (r < 0.18) return "wetland";
  if (r < 0.34) return "riverbank";
  if (r < 0.62) return "town_plains";
  if (r < 0.82) return "temperate_forest";
  return "highland";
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

export function generateWorld(seed: number, width = 320, height = 144): WorldState {
  const rng = new SeededRng(seed);
  const baseSurfaceY = 38;
  const spawnTx = Math.floor(width * 0.48);
  const furnaceTx = spawnTx - 3;
  const anvilTx = spawnTx + 3;
  const townMinTx = spawnTx - 8;
  const townMaxTx = spawnTx + 7;

  // 1) 地表地形の生成（町は完全な平地、町外はスムーズステップで滑らかな起伏へ接続）
  const biomes: SurfaceBiomeId[] = [];
  const surfaceY: number[] = [];
  const phase1 = rng.next() * Math.PI * 2;
  const phase2 = rng.next() * Math.PI * 2;
  const phase3 = rng.next() * Math.PI * 2;

  const maxAllowedSy = Math.max(18, Math.min(height - 35, height - 102));

  for (let tx = 0; tx < width; tx++) {
    const b = biomeAt(tx, width);
    biomes.push(b);

    const r = tx / width;
    // バイオームごとの標高傾向（+は低い地形、-は高い地形）
    const wetlandDip = 1.8 * (1 - smoothstep(0.14, 0.22, r));
    const riverBasin = 2.6 * Math.exp(-Math.pow((r - 0.255) / 0.085, 2));
    const forestRise = -3.6 * smoothstep(0.6, 0.82, r);
    const highlandRise = -4.2 * smoothstep(0.79, 0.94, r);
    const biomeOffset = wetlandDip + riverBasin + forestRise + highlandRise;

    // 複数波長の滑らかな起伏
    const wave =
      Math.sin(tx * 0.055 + phase1) * 1.45 +
      Math.cos(tx * 0.12 + phase2) * 0.75 +
      Math.sin(tx * 0.23 + phase3) * 0.3;

    const distFromTown =
      tx < townMinTx ? townMinTx - tx : tx > townMaxTx ? tx - townMaxTx : 0;
    const townBlend = smoothstep(0, 10, distFromTown);

    let offset = Math.round((biomeOffset + wave) * townBlend);
    // town_plains ではヒッコリー（minElevation: -1）も混ざるよう低すぎないように抑制
    if (b === "town_plains" && offset > 1) {
      offset = 1;
    }
    if (tx >= townMinTx && tx <= townMaxTx) {
      offset = 0;
    }
    surfaceY.push(Math.max(14, Math.min(maxAllowedSy, baseSurfaceY + offset)));
  }

  // 隣接列の段差が必ず1以下に収まるよう町の両端から外側へ平滑化
  for (let tx = townMinTx - 1; tx >= 0; tx--) {
    const next = surfaceY[tx + 1];
    if (surfaceY[tx] > next + 1) surfaceY[tx] = next + 1;
    else if (surfaceY[tx] < next - 1) surfaceY[tx] = next - 1;
  }
  for (let tx = townMaxTx + 1; tx < width; tx++) {
    const prev = surfaceY[tx - 1];
    if (surfaceY[tx] > prev + 1) surfaceY[tx] = prev + 1;
    else if (surfaceY[tx] < prev - 1) surfaceY[tx] = prev - 1;
  }

  // 1b) 地表水盆（川・湿地池・森の泉）の配置計画と両岸レベル合わせ
  const waterBasins: WaterBasinSpec[] = [];

  // (i) riverbank 中央付近の川（幅18〜24、最大深さ4〜5、川砂底3マス）
  const riverBiomeMin = Math.ceil(width * 0.18) + 3;
  const riverBiomeMax = Math.floor(width * 0.34) - 4;
  if (riverBiomeMax - riverBiomeMin >= 18) {
    const riverW = Math.min(riverBiomeMax - riverBiomeMin + 1, rng.int(18, 24));
    const riverCenter = Math.floor(width * 0.255) + rng.int(-3, 3);
    const riverStart = Math.max(
      riverBiomeMin,
      Math.min(riverBiomeMax - riverW + 1, riverCenter - Math.floor(riverW / 2)),
    );
    waterBasins.push({
      kind: "river",
      startTx: riverStart,
      endTx: riverStart + riverW - 1,
      maxDepth: rng.int(4, 5),
      bedRock: "sand",
      bedThickness: 3,
      rimY: baseSurfaceY,
      waterSurfaceY: baseSurfaceY + 1,
    });
  }

  // (ii) wetland の湿地池（1〜2箇所、幅12〜16、深さ2〜3）
  const wetMin = 13; // 左端レア木 (tx=8) の余白を確保
  const wetMax = Math.floor(width * 0.18) - 3;
  if (wetMax - wetMin >= 14) {
    const canFitTwo = wetMax - wetMin >= 36;
    const pondCount = canFitTwo ? rng.int(1, 2) : 1;
    if (pondCount === 2) {
      const w1 = rng.int(12, 14);
      const s1 = rng.int(wetMin + 1, wetMin + 4);
      const e1 = s1 + w1 - 1;
      waterBasins.push({
        kind: "wetland_pond",
        startTx: s1,
        endTx: e1,
        maxDepth: rng.int(2, 3),
        bedRock: "dirt",
        bedThickness: 2,
        rimY: baseSurfaceY,
        waterSurfaceY: baseSurfaceY + 1,
      });

      const w2 = rng.int(12, 14);
      const minS2 = e1 + 6;
      const maxS2 = wetMax - w2 + 1;
      if (maxS2 >= minS2) {
        const s2 = rng.int(minS2, maxS2);
        waterBasins.push({
          kind: "wetland_pond",
          startTx: s2,
          endTx: s2 + w2 - 1,
          maxDepth: rng.int(2, 3),
          bedRock: "dirt",
          bedThickness: 2,
          rimY: baseSurfaceY,
          waterSurfaceY: baseSurfaceY + 1,
        });
      }
    } else {
      const w1 = Math.min(wetMax - wetMin + 1, rng.int(12, 16));
      const c1 = Math.floor((wetMin + wetMax) / 2) + rng.int(-3, 3);
      const s1 = Math.max(wetMin, Math.min(wetMax - w1 + 1, c1 - Math.floor(w1 / 2)));
      waterBasins.push({
        kind: "wetland_pond",
        startTx: s1,
        endTx: s1 + w1 - 1,
        maxDepth: rng.int(2, 3),
        bedRock: "dirt",
        bedThickness: 2,
        rimY: baseSurfaceY,
        waterSurfaceY: baseSurfaceY + 1,
      });
    }
  }

  // (iii) temperate_forest の森の泉（1箇所、幅10〜14、深さ2〜3、序盤洞窟より右）
  const forestMin = Math.ceil(width * 0.62) + 8;
  const forestMax = Math.floor(width * 0.82) - 6;
  if (forestMax - forestMin >= 12) {
    const springW = Math.min(forestMax - forestMin + 1, rng.int(10, 14));
    const springCenter = Math.floor(width * 0.72) + rng.int(-6, 6);
    const springStart = Math.max(
      forestMin,
      Math.min(forestMax - springW + 1, springCenter - Math.floor(springW / 2)),
    );
    waterBasins.push({
      kind: "forest_spring",
      startTx: springStart,
      endTx: springStart + springW - 1,
      maxDepth: rng.int(2, 3),
      bedRock: "sand",
      bedThickness: 2,
      rimY: baseSurfaceY,
      waterSurfaceY: baseSurfaceY + 1,
    });
  }

  // 水盆の両岸と町を固定し、周囲地形の段差が1以下になるよう再平滑化
  const lockedCols = new Uint8Array(width);
  for (let tx = townMinTx; tx <= townMaxTx; tx++) {
    lockedCols[tx] = 1;
  }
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

  for (let pass = 0; pass < 24; pass++) {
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

  // 2) タイルおよび背景壁（backwall）の初期生成（5段階の地下地層）
  const tiles: Tile[] = Array.from({ length: width * height }, () => ({
    rock: "air" as RockId,
    backwall: "none" as BackwallId,
  }));
  const idx = (tx: number, ty: number) => ty * width + tx;

  for (let tx = 0; tx < width; tx++) {
    const sy = surfaceY[tx];
    const b = biomes[tx];
    for (let ty = 0; ty < height; ty++) {
      const depth = ty - sy;
      if (depth < 0) {
        tiles[idx(tx, ty)] = { rock: "air", backwall: "none" };
      } else if (depth === 0) {
        tiles[idx(tx, ty)] = {
          rock: b === "riverbank" ? "sand" : "grass",
          backwall: "none",
        };
      } else if (depth < 4) {
        tiles[idx(tx, ty)] = {
          rock: b === "riverbank" ? "sand" : "dirt",
          backwall: "dirt",
        };
      } else if (depth === 4) {
        // 深さ4は石ブロックだが、地表から5マス未満のため背景壁は土壁
        tiles[idx(tx, ty)] = { rock: "stone", backwall: "dirt" };
      } else if (depth < 28) {
        // 序盤帯：石（硬さ5）
        tiles[idx(tx, ty)] = { rock: "stone", backwall: "stone" };
      } else if (depth < 56) {
        // 堆積岩帯（硬さ10）
        tiles[idx(tx, ty)] = { rock: "sedimentary", backwall: "stone" };
      } else if (depth < 84) {
        // 熱水母岩帯（硬さ15）
        tiles[idx(tx, ty)] = { rock: "hydrothermal", backwall: "stone" };
      } else if (depth < 98) {
        // 深成岩帯（硬さ40）
        tiles[idx(tx, ty)] = { rock: "plutonic", backwall: "stone" };
      } else {
        // 深層硬床（硬さ72・鉱石なし）
        tiles[idx(tx, ty)] = { rock: "hardmode_floor", backwall: "stone" };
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
        const tile = tiles[idx(tx, ty)];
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
        const tile = tiles[idx(tx, ty)];
        tile.rock = basin.bedRock;
        tile.oreId = undefined;
        if (tile.water !== undefined) tile.water = undefined;
        tile.backwall = "dirt";
      }

      // 底の下に最低4マス以上の不透水層を保証
      for (let k = basin.bedThickness; k < 4; k++) {
        const ty = bedY + k;
        if (ty >= height - 2) break;
        const tile = tiles[idx(tx, ty)];
        if (tile.rock === "air") {
          tile.rock = basin.bedRock === "sand" ? "dirt" : "stone";
          if (tile.water !== undefined) tile.water = undefined;
        }
      }
    }
  }

  const isUnderWaterBasinProtection = (tx: number, ty: number): boolean => {
    for (const basin of waterBasins) {
      if (tx >= basin.startTx - 4 && tx <= basin.endTx + 4) {
        if (ty <= basin.waterSurfaceY + basin.maxDepth + 6) {
          return true;
        }
      }
    }
    return false;
  };

  // 3) 洞窟の掘削（地表開口の空端のみ backwall="none"、地表より下は backwall を維持）
  const carveAir = (tx: number, ty: number) => {
    if (tx < 1 || tx >= width - 1 || ty < 1 || ty >= height - 2) return;
    if (isUnderWaterBasinProtection(tx, ty)) return;
    const t = tiles[idx(tx, ty)];
    t.rock = "air";
    t.oreId = undefined;
    if (t.water !== undefined) t.water = undefined;
    if (ty <= surfaceY[tx]) {
      t.backwall = "none";
    }
  };

  // 3a) 町のすぐ右（spawnTx + 9 付近）から斜め右下へ降りる序盤洞窟＋探索用小部屋
  const caveStartTx = Math.min(width - 34, spawnTx + 9);
  const mouthSy = surfaceY[caveStartTx];
  const slopeLength = 15; // k = 0..14（深さ15マス付近まで階段状スロープ）
  const openSkyCols = 6; // k = 0..5（地表開口幅6×高さ5以上を確保）

  for (let k = 0; k < slopeLength; k++) {
    const tx = caveStartTx + k;
    const sy = surfaceY[tx];
    const floorY = mouthSy + 1 + k;
    const roofCeilY = Math.max(sy + 2, floorY - 5);
    const ceilY =
      k < openSkyCols || floorY - roofCeilY < 5
        ? Math.min(sy, mouthSy)
        : roofCeilY;
    for (let ty = ceilY; ty < floorY; ty++) {
      carveAir(tx, ty);
    }
  }

  // 序盤洞窟の終端に探索用の横広小部屋（幅10×高さ5〜6、深さ15〜17）
  const chamberStartTx = caveStartTx + slopeLength;
  const chamberWidth = 10;
  const chamberFloorBase = mouthSy + slopeLength + 1; // mouthSy + 16
  for (let i = 0; i < chamberWidth; i++) {
    const tx = chamberStartTx + i;
    if (tx >= width - 4) break;
    const sy = surfaceY[tx];
    const domeLift = i >= 2 && i <= chamberWidth - 3 ? 1 : 0;
    const floorDip = i >= 3 && i <= chamberWidth - 4 ? 1 : 0;
    const floorY = Math.min(height - 6, chamberFloorBase + floorDip);
    const ceilY = Math.max(sy + 6, chamberFloorBase - 5 - domeLift);
    for (let ty = ceilY; ty < floorY; ty++) {
      carveAir(tx, ty);
    }
  }

  // 序盤洞窟の奥：小部屋の右端からさらに右下へ降りる通路＋2つ目の部屋（1段ずつの段差で歩いて戻れる）
  const deepSlopeStartTx = chamberStartTx + chamberWidth;
  const deepSlopeLength = 12;
  const deepRoomWidth = 9;
  for (let k = 0; k < deepSlopeLength + deepRoomWidth; k++) {
    const tx = deepSlopeStartTx + k;
    if (tx >= width - 4) break;
    const inRoom = k >= deepSlopeLength;
    const floorY = Math.min(height - 6, chamberFloorBase + 1 + Math.min(k, deepSlopeLength - 1));
    const ceilY = floorY - (inRoom ? 6 : 5);
    for (let ty = ceilY; ty < floorY; ty++) {
      carveAir(tx, ty);
    }
  }

  // 3b) ワールド地下全体（深さ15〜90）に自然な小〜中規模の洞窟ポケット群を生成
  const pockets: { cx: number; cy: number; rx: number; ry: number }[] = [];
  const undergroundSpan = Math.max(40, height - baseSurfaceY);
  const targetPockets = Math.max(16, Math.round((width * undergroundSpan) / 1150));

  for (let attempt = 0; attempt < targetPockets * 6 && pockets.length < targetPockets; attempt++) {
    const cx = rng.int(12, width - 13);
    const sy = surfaceY[cx];
    const minDepth = 15;
    const maxDepth = Math.min(88, height - sy - 8);
    if (maxDepth < minDepth + 4) continue;

    // 浅・中・深の各層にバランスよく分布させる
    const layerSlot = pockets.length % 3;
    const bandLow =
      layerSlot === 0
        ? minDepth
        : layerSlot === 1
          ? Math.min(maxDepth, 38)
          : Math.min(maxDepth, 64);
    const bandHigh =
      layerSlot === 0
        ? Math.min(maxDepth, 38)
        : layerSlot === 1
          ? Math.min(maxDepth, 64)
          : maxDepth;
    const depth = bandLow < bandHigh ? rng.int(bandLow, bandHigh) : rng.int(minDepth, maxDepth);
    const cy = sy + depth;

    // 町の真下（浅〜中層）、序盤洞窟の周囲、水盆直下は避ける
    if (cx >= townMinTx - 4 && cx <= townMaxTx + 4 && depth < 32) continue;
    if (cx >= caveStartTx - 5 && cx <= deepSlopeStartTx + deepSlopeLength + deepRoomWidth + 5 && depth < 34) continue;
    if (isUnderWaterBasinProtection(cx, cy - 4)) continue;

    // 他のポケットと近すぎないよう間隔を保つ
    if (pockets.some((p) => Math.abs(p.cx - cx) < 15 && Math.abs(p.cy - cy) < 9)) continue;

    const rx = depth >= 50 ? rng.int(5, 8) : rng.int(4, 7);
    const ry = depth >= 50 ? rng.int(2, 4) : rng.int(2, 3);
    const lobeDx = rng.int(-3, 3);
    const lobeDy = rng.int(-1, 1);

    for (let dx = -rx - 3; dx <= rx + 3; dx++) {
      const tx = cx + dx;
      if (tx < 3 || tx >= width - 3) continue;
      const colSy = surfaceY[tx];
      for (let dy = -ry - 2; dy <= ry + 2; dy++) {
        const ty = cy + dy;
        // 地表付近・深層硬床(depth >= 95)・町直下・水盆直下は削らない
        if (ty < colSy + 12 || ty >= Math.min(height - 4, colSy + 95)) continue;
        if (tx >= townMinTx - 2 && tx <= townMaxTx + 2 && ty - colSy < 28) continue;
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
    pockets.push({ cx, cy, rx, ry });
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
      if (tiles[nIdx].oreId !== undefined) return true;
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
  ): number => {
    const clampedTarget = Math.max(3, Math.min(6, targetSize));

    const canOccupy = (x: number, y: number, placedSet: Set<number>): boolean => {
      if (x < 1 || x >= width - 1 || y < 1 || y >= height - 2) return false;
      const depth = y - surfaceY[x];
      if (depth < minDepth || depth > maxDepth) return false;
      const tIdx = idx(x, y);
      if (placedSet.has(tIdx)) return false;
      const tile = tiles[tIdx];
      if (tile.oreId !== undefined) return false;
      if (allowSand) {
        if (tile.rock !== "sand") return false;
      } else {
        if (!isStoneRock(tile.rock)) return false;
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
      tiles[idx(cell.x, cell.y)].oreId = oreId;
    }
    return placed.length;
  };

  const isAdjacentToAir = (x: number, y: number): boolean => {
    for (const [dx, dy] of DIRS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
      if (tiles[idx(nx, ny)].rock === "air") return true;
    }
    return false;
  };

  const STARTER_VEIN_MIN_DEPTH = 4;
  const STARTER_VEIN_MAX_DEPTH = 30;
  /** 近くの床（立てる場所）から、プレイヤーの胸の高さを中心に半径3.5マス以内か */
  const isReachableFromFloor = (x: number, y: number): boolean => {
    for (let cx = x - 3; cx <= x + 3; cx++) {
      if (cx < 1 || cx >= width - 1) continue;
      for (let fy = y - 2; fy <= y + 5; fy++) {
        if (fy < 4 || fy >= height - 1) continue;
        const floorSolid = tiles[idx(cx, fy)].rock !== "air";
        if (!floorSolid) continue;
        if (tiles[idx(cx, fy - 1)].rock !== "air" || tiles[idx(cx, fy - 2)].rock !== "air" || tiles[idx(cx, fy - 3)].rock !== "air") continue;
        const chestY = fy - 1.5;
        const dx = cx - x;
        const dy = chestY - y;
        if (dx * dx + dy * dy <= 3.5 * 3.5) return true;
      }
    }
    return false;
  };

  // 4a) 序盤洞窟の壁面付近（深さ6〜14マス）に自然銅・孔雀石・錫石・石炭の4塊を確実に配置
  const placeStarterCaveVein = (
    oreId: string,
    minTx: number,
    maxTx: number,
    targetSize: number,
  ): void => {
    const wallCandidates: { x: number; y: number }[] = [];
    const fallbackCandidates: { x: number; y: number }[] = [];

    for (let tx = Math.max(2, minTx); tx <= Math.min(width - 3, maxTx); tx++) {
      const sy = surfaceY[tx];
      for (let d = STARTER_VEIN_MIN_DEPTH; d <= STARTER_VEIN_MAX_DEPTH; d++) {
        const ty = sy + d;
        if (ty >= height - 2) continue;
        const tile = tiles[idx(tx, ty)];
        if (!isStoneRock(tile.rock) || tile.oreId) continue;
        // 洞窟の床に立ったまま手が届く壁・床だけを候補にする（天井の届かない鉱脈を避ける）
        if (isAdjacentToAir(tx, ty) && isReachableFromFloor(tx, ty)) {
          wallCandidates.push({ x: tx, y: ty });
        } else {
          fallbackCandidates.push({ x: tx, y: ty });
        }
      }
    }

    const tryList = (list: { x: number; y: number }[]): boolean => {
      const pool = [...list];
      while (pool.length > 0) {
        const pickIdx = rng.int(0, pool.length - 1);
        const cand = pool.splice(pickIdx, 1)[0];
        if (placeContiguousVein(cand.x, cand.y, oreId, targetSize, STARTER_VEIN_MIN_DEPTH, STARTER_VEIN_MAX_DEPTH) >= 3) {
          return true;
        }
      }
      return false;
    };

    if (!tryList(wallCandidates)) {
      tryList(fallbackCandidates);
    }
  };

  placeStarterCaveVein("native_copper", caveStartTx + 5, caveStartTx + 11, 5);
  placeStarterCaveVein("coal", caveStartTx + 8, caveStartTx + 15, 5);
  placeStarterCaveVein("malachite", caveStartTx + 11, chamberStartTx + 4, 5);
  placeStarterCaveVein("cassiterite", chamberStartTx + 3, chamberStartTx + chamberWidth + 1, 4);
  // 奥の通路と2つ目の部屋：錫石と石炭をもう1塊ずつ（青銅に必要な錫を洞窟だけでも集められるように）
  placeStarterCaveVein("cassiterite", deepSlopeStartTx + 2, deepSlopeStartTx + deepSlopeLength, 4);
  placeStarterCaveVein("coal", deepSlopeStartTx + deepSlopeLength, deepSlopeStartTx + deepSlopeLength + deepRoomWidth, 5);
  placeStarterCaveVein("native_copper", deepSlopeStartTx + deepSlopeLength + 2, deepSlopeStartTx + deepSlopeLength + deepRoomWidth + 1, 4);

  // 4b) 川岸および川底（riverbank）の川砂に砂錫（cassiterite、深さ1〜9・3〜4マス連結）を配置
  for (let tx = 4; tx < width - 4; tx += 11) {
    const cx = tx + rng.int(0, 5);
    if (cx >= width - 3 || biomes[cx] !== "riverbank") continue;
    const sy = surfaceY[cx];
    // その列で最初の砂ブロックを探して川底の砂錫も自然に配置
    let sandTopY = -1;
    for (let d = 1; d <= 9; d++) {
      const ty = sy + d;
      if (ty >= height - 2) break;
      if (tiles[idx(cx, ty)].rock === "sand") {
        sandTopY = ty;
        break;
      }
    }
    if (sandTopY !== -1) {
      placeContiguousVein(cx, sandTopY, "cassiterite", rng.int(3, 4), 1, 10, true);
    }
  }

  // 4c) 地下全体（stone/sedimentary/hydrothermal/plutonic）をジッターグリッドで走査
  // 各セル最大1塊（3〜6マス連結）で石系タイル対鉱石率 5.5%〜7.0% を安定達成
  const depthBands: readonly {
    minDepth: number;
    maxDepth: number;
    pool: readonly string[];
  }[] = [
    // 浅層（深さ5〜15）：銅・錫・石炭のみ厳守
    { minDepth: 5, maxDepth: 15, pool: SHALLOW_ORE_POOL },
    // 石帯下部（深さ16〜24）
    { minDepth: 16, maxDepth: 24, pool: MID_UPPER_ORE_POOL },
    // 石〜堆積岩遷移（深さ25〜33）
    { minDepth: 25, maxDepth: 33, pool: MID_LOWER_ORE_POOL },
    // 堆積岩中層（深さ34〜43）
    { minDepth: 34, maxDepth: 43, pool: SEDIMENTARY_MID_POOL },
    // 堆積岩下部（深さ44〜55）
    { minDepth: 44, maxDepth: 55, pool: DEEP_UPPER_ORE_POOL },
    // 熱水母岩上部（深さ56〜64）
    { minDepth: 56, maxDepth: 64, pool: HYDRO_UPPER_ORE_POOL },
    // 熱水母岩中層（深さ65〜74）
    { minDepth: 65, maxDepth: 74, pool: HYDRO_MID_ORE_POOL },
    // 熱水母岩下部（深さ75〜83）
    { minDepth: 75, maxDepth: 83, pool: HYDRO_DEEP_ORE_POOL },
    // 深成岩上部（深さ84〜90）
    { minDepth: 84, maxDepth: 90, pool: PLUTONIC_UPPER_ORE_POOL },
    // 深成岩下部（深さ91〜97、hardmode_floor手前まで）
    { minDepth: 91, maxDepth: 97, pool: PLUTONIC_LOWER_ORE_POOL },
  ];

  const cellW = 9;
  for (const band of depthBands) {
    for (let cellStartX = 2; cellStartX < width - 3; cellStartX += cellW) {
      const cellEndX = Math.min(width - 3, cellStartX + cellW - 1);

      // 序盤洞窟の壁面エリアは既に確定鉱脈を配置済みなので過密化を防ぐ
      if (
        band.maxDepth <= 15 &&
        cellStartX <= chamberStartTx + chamberWidth &&
        cellEndX >= caveStartTx + 4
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
        if (placeContiguousVein(cx, cy, oreId, targetSize, band.minDepth, band.maxDepth) >= 3) {
          break;
        }
      }
    }
  }

  // 5) 木の生成（ランダム間隔 3〜11・個体差 scale/variant・水中木/浮き木ゼロ）
  const surfaceForbidden = new Uint8Array(width);
  for (let tx = 0; tx < width; tx++) {
    const sy = surfaceY[tx];
    if (tiles[idx(tx, sy)].rock === "air") {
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
    for (let ty = 0; ty < height; ty++) {
      if (tiles[idx(tx, ty)].water !== undefined) return true;
    }
    return false;
  };

  const canPlaceTreeAt = (tx: number): boolean => {
    if (tx < 2 || tx >= width - 2) return false;
    if (surfaceForbidden[tx] === 1) return false;
    const sy = surfaceY[tx];
    if (sy <= 1 || sy >= height - 1) return false;
    const ground = tiles[idx(tx, sy)];
    const above = tiles[idx(tx, sy - 1)];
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
    message: "右の洞窟で鉱石を掘ろう（[F]工房 / [I]持ち物）",
  };
}

