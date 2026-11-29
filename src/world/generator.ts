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

export function generateWorld(seed: number, width = 320, height = 168): WorldState {
  const rng = new SeededRng(seed);
  const baseSurfaceY = 40;
  const spawnTx = Math.floor(width * 0.48);
  const furnaceTx = spawnTx - 3;
  const anvilTx = spawnTx + 3;
  const townMinTx = spawnTx - 8;
  const townMaxTx = spawnTx + 7;
  const caveStartTx = Math.min(width - 34, spawnTx + 9);

  // 1) 地表地形の生成（町は完全な平地、町外はスムーズステップで滑らかな起伏へ接続）
  const biomes: SurfaceBiomeId[] = [];
  const surfaceY: number[] = [];
  const phase1 = rng.next() * Math.PI * 2;
  const phase2 = rng.next() * Math.PI * 2;
  const phase3 = rng.next() * Math.PI * 2;

  const maxAllowedSy = Math.max(18, Math.min(height - 35, height - 123));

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
    if (tx >= townMinTx && tx <= Math.max(townMaxTx, caveStartTx)) {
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
  const flatRightEnd = Math.max(townMaxTx, caveStartTx);
  for (let tx = flatRightEnd + 1; tx < width; tx++) {
    const prev = surfaceY[tx - 1];
    if (surfaceY[tx] > prev + 1) surfaceY[tx] = prev + 1;
    else if (surfaceY[tx] < prev - 1) surfaceY[tx] = prev - 1;
  }

  // 1b) 地表水盆（川・湿地池・森の泉）の配置計画と両岸レベル合わせ
  const waterBasins: WaterBasinSpec[] = [];

  // (i) riverbank 中央付近の川（幅22〜26、最大深さ6〜7、川砂底3マスで中央で確実に泳げる水深）
  const riverBiomeMin = Math.ceil(width * 0.18) + 3;
  const riverBiomeMax = Math.floor(width * 0.34) - 4;
  if (riverBiomeMax - riverBiomeMin >= 22) {
    const riverW = Math.min(riverBiomeMax - riverBiomeMin + 1, rng.int(22, 26));
    const riverCenter = Math.floor(width * 0.255) + rng.int(-3, 3);
    const riverStart = Math.max(
      riverBiomeMin,
      Math.min(riverBiomeMax - riverW + 1, riverCenter - Math.floor(riverW / 2)),
    );
    waterBasins.push({
      kind: "river",
      startTx: riverStart,
      endTx: riverStart + riverW - 1,
      maxDepth: rng.int(6, 7),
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

  // (iii) temperate_forest の森の泉（1箇所、幅10〜14、深さ2〜3、序盤洞窟・横穴より右側）
  const forestMin = Math.max(Math.ceil(width * 0.62) + 8, Math.floor(width * 0.74));
  const forestMax = Math.floor(width * 0.82) - 4;
  if (forestMax - forestMin >= 12) {
    const springW = Math.min(forestMax - forestMin + 1, rng.int(10, 14));
    const springCenter = Math.floor((forestMin + forestMax) / 2) + rng.int(-3, 3);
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

  // 水盆の両岸と町〜洞窟入口を固定し、周囲地形の段差が1以下になるよう再平滑化
  const lockedCols = new Uint8Array(width);
  for (let tx = townMinTx; tx <= flatRightEnd; tx++) {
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

  // 2) タイルおよび背景壁（backwall）の初期生成（縦168対応・5段階の地下地層）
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
      } else if (depth < 30) {
        // 序盤帯：石（硬さ5）
        tiles[idx(tx, ty)] = { rock: "stone", backwall: "stone" };
      } else if (depth < 64) {
        // 堆積岩帯（硬さ10）
        tiles[idx(tx, ty)] = { rock: "sedimentary", backwall: "stone" };
      } else if (depth < 100) {
        // 熱水母岩帯（硬さ15）
        tiles[idx(tx, ty)] = { rock: "hydrothermal", backwall: "stone" };
      } else if (depth < 120) {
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

      // 敷材の下にも不透水層（合計4マス以上、敷材下にも最低4マス）を保証
      const impermRows = Math.max(4, basin.bedThickness + 4);
      for (let k = basin.bedThickness; k < impermRows; k++) {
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

  // 3a) 序盤洞窟：2列1段の緩やか入口スロープ（天井クリアランス>=7）＋中継広間＋右横穴＋自然空洞＋下層分岐スロープ
  const starterFloorY = new Int16Array(width).fill(-1);
  const starterCeilY = new Int16Array(width).fill(-1);
  const carveStarterCol = (tx: number, ceilY: number, floorY: number) => {
    if (tx < 2 || tx >= width - 3) return;
    const clampedFloor = Math.min(height - 6, floorY);
    const clampedCeil = Math.max(1, ceilY);
    for (let ty = clampedCeil; ty < clampedFloor; ty++) {
      carveAir(tx, ty);
    }
    starterFloorY[tx] = clampedFloor;
    starterCeilY[tx] = clampedCeil;
  };

  const mouthSy = surfaceY[caveStartTx];
  const slopeLength = 26; // k = 0..25（2列ごとに1段降下、深さ13マス付近へ滑らかに降下）
  const openSkyCols = 8; // 入口の空に開く開口部は最低幅8マス以上を確保

  for (let k = 0; k < slopeLength; k++) {
    const tx = caveStartTx + k;
    const sy = surfaceY[tx];
    const floorY = mouthSy + 1 + Math.floor(k / 2);
    const roofCeilY = Math.max(sy + 2, floorY - 7);
    const ceilY =
      k < openSkyCols || floorY - roofCeilY < 7
        ? Math.min(sy, mouthSy)
        : roofCeilY;
    carveStarterCol(tx, ceilY, floorY);
  }

  // スロープ終端の中継広間（幅14×高さ7〜8、深さ13〜14）
  const chamberStartTx = caveStartTx + slopeLength;
  const chamberWidth = 14;
  const chamberFloorY = mouthSy + 1 + Math.floor((slopeLength - 1) / 2); // mouthSy + 13
  for (let i = 0; i < chamberWidth; i++) {
    const tx = chamberStartTx + i;
    if (tx >= width - 4) break;
    const sy = surfaceY[tx];
    const domeLift = i >= 2 && i <= chamberWidth - 3 ? 1 : 0;
    const ceilY = Math.max(sy + 3, chamberFloorY - 7 - domeLift);
    carveStarterCol(tx, ceilY, chamberFloorY);
  }

  // 森の泉の保護底（横穴・奥の自然空洞・下層分岐が水保護と絶対に干渉しないよう計算）
  const forestSpring = waterBasins.find((b) => b.kind === "forest_spring");
  const springProtectMinTx = forestSpring ? forestSpring.startTx - 4 : width;
  const springProtectMaxTx = forestSpring ? forestSpring.endTx + 4 : -1;
  const springProtectBottomY = forestSpring
    ? forestSpring.waterSurfaceY + forestSpring.maxDepth + 6
    : 0;

  // 右へ伸びる横穴トンネル（長さ26〜32・高さ7・最大1段ずつの緩やかな起伏、踏み面幅>=2）
  const tunnelStartTx = chamberStartTx + chamberWidth;
  const tunnelLength = Math.min(width - tunnelStartTx - 46, rng.int(26, 32));
  const tunnelEndTargetY = Math.max(
    chamberFloorY + 1,
    forestSpring ? springProtectBottomY + 8 : chamberFloorY + 2,
  );
  let curTunnelY = chamberFloorY;
  let flatRun = chamberWidth;
  const minTunnelY = chamberFloorY;
  const maxTunnelY = Math.max(chamberFloorY + 3, tunnelEndTargetY);

  for (let i = 0; i < tunnelLength; i++) {
    const tx = tunnelStartTx + i;
    if (tx >= width - 4) break;
    const remaining = tunnelLength - i;
    const distToTarget = tunnelEndTargetY - curTunnelY;
    const distToSpring = springProtectMinTx - tx;
    const needSpringDescent =
      forestSpring !== undefined &&
      curTunnelY < springProtectBottomY + 8 &&
      distToSpring <= (springProtectBottomY + 8 - curTunnelY) * 2 + 2;
    const inSpringZone = tx >= springProtectMinTx - 2 && tx <= springProtectMaxTx;

    if (flatRun >= 2) {
      if (needSpringDescent || (inSpringZone && curTunnelY < springProtectBottomY + 8)) {
        curTunnelY += 1;
        flatRun = 0;
      } else if (remaining <= Math.abs(distToTarget) * 2 + 2 && distToTarget !== 0) {
        curTunnelY += distToTarget > 0 ? 1 : -1;
        flatRun = 0;
      } else if (flatRun >= 3 && remaining > 4) {
        const roll = rng.next();
        const syNext = surfaceY[Math.min(width - 1, tx + 1)];
        if (roll < 0.3 && curTunnelY < maxTunnelY) {
          curTunnelY += 1;
          flatRun = 0;
        } else if (
          roll < 0.46 &&
          curTunnelY > minTunnelY &&
          curTunnelY - 1 >= syNext + 10 &&
          !inSpringZone
        ) {
          curTunnelY -= 1;
          flatRun = 0;
        }
      }
    }
    flatRun++;

    const sy = surfaceY[tx];
    let ceilY = Math.max(sy + 3, curTunnelY - 7);
    if (tx >= springProtectMinTx && tx <= springProtectMaxTx) {
      ceilY = Math.max(ceilY, springProtectBottomY + 1);
    }
    carveStarterCol(tx, ceilY, curTunnelY);
  }

  // 横穴の奥に繋がる自然空洞（幅11〜13・高さ7〜9）
  const cavernStartTx = tunnelStartTx + tunnelLength;
  const cavernWidth = Math.min(width - cavernStartTx - 30, rng.int(11, 13));
  const cavernBaseFloorY = Math.max(
    curTunnelY,
    forestSpring ? springProtectBottomY + 8 : curTunnelY,
  );
  let cavernEndFloorY = cavernBaseFloorY;
  for (let i = 0; i < cavernWidth; i++) {
    const tx = cavernStartTx + i;
    if (tx >= width - 4) break;
    const sy = surfaceY[tx];
    const floorY = i < 2 ? cavernBaseFloorY : cavernBaseFloorY + 1;
    cavernEndFloorY = floorY;
    const domeLift =
      i >= 2 && i <= cavernWidth - 3 ? 2 : i >= 1 && i <= cavernWidth - 2 ? 1 : 0;
    let ceilY = Math.max(sy + 4, floorY - 7 - domeLift);
    if (tx >= springProtectMinTx && tx <= springProtectMaxTx) {
      ceilY = Math.max(ceilY, springProtectBottomY + 1);
    }
    carveStarterCol(tx, ceilY, floorY);
  }

  // 下層へ降りる分岐スロープ（2列1段・高さ7以上、深さ26〜30の堆積岩帯入口付近へ接続）
  const lowerBranchStartTx = cavernStartTx + cavernWidth;
  const lowerRefTx = Math.min(width - 16, lowerBranchStartTx + 18);
  const lowerTargetDepth = rng.int(27, 29);
  const lowerTargetFloorY = Math.max(
    cavernEndFloorY + 6,
    Math.min(height - 16, surfaceY[lowerRefTx] + lowerTargetDepth),
  );
  const lowerSteps = Math.max(
    5,
    Math.min(Math.floor((width - lowerBranchStartTx - 14) / 2), lowerTargetFloorY - cavernEndFloorY),
  );
  const lowerSlopeCols = lowerSteps * 2;
  let lowerEndFloorY = cavernEndFloorY;

  for (let s = 0; s < lowerSlopeCols; s++) {
    const tx = lowerBranchStartTx + s;
    if (tx >= width - 4) break;
    const sy = surfaceY[tx];
    const floorY = cavernEndFloorY + 1 + Math.floor(s / 2);
    lowerEndFloorY = floorY;
    let ceilY = Math.max(sy + 4, floorY - 7);
    if (tx >= springProtectMinTx && tx <= springProtectMaxTx) {
      ceilY = Math.max(ceilY, springProtectBottomY + 1);
    }
    carveStarterCol(tx, ceilY, floorY);
  }

  // 下層分岐スロープ終端の堆積岩帯入口広間（幅11〜12・高さ7〜8）
  const lowerRoomStartTx = lowerBranchStartTx + lowerSlopeCols;
  const lowerRoomWidth = Math.min(width - lowerRoomStartTx - 4, 12);
  const starterCaveEndTx = lowerRoomStartTx + lowerRoomWidth - 1;
  for (let i = 0; i < lowerRoomWidth; i++) {
    const tx = lowerRoomStartTx + i;
    if (tx >= width - 4) break;
    const sy = surfaceY[tx];
    const domeLift = i >= 2 && i <= lowerRoomWidth - 3 ? 1 : 0;
    let ceilY = Math.max(sy + 4, lowerEndFloorY - 7 - domeLift);
    if (tx >= springProtectMinTx && tx <= springProtectMaxTx) {
      ceilY = Math.max(ceilY, springProtectBottomY + 1);
    }
    carveStarterCol(tx, ceilY, lowerEndFloorY);
  }

  const isNearStarterCave = (tx: number, ty: number): boolean => {
    for (let dx = -3; dx <= 3; dx++) {
      const nx = tx + dx;
      if (nx < 0 || nx >= width) continue;
      const fy = starterFloorY[nx];
      if (fy !== -1) {
        const cy = starterCeilY[nx];
        if (ty >= cy - 4 && ty <= fy + 5) return true;
      }
    }
    return false;
  };

  // 3b) ワールド地下全体（深さ15〜112）に自然な小〜中規模の洞窟ポケット群を生成
  const pockets: { cx: number; cy: number; rx: number; ry: number }[] = [];
  const undergroundSpan = Math.max(40, height - baseSurfaceY);
  const targetPockets = Math.max(18, Math.round((width * undergroundSpan) / 1150));

  for (let attempt = 0; attempt < targetPockets * 6 && pockets.length < targetPockets; attempt++) {
    const cx = rng.int(12, width - 13);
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
    const depth = bandLow < bandHigh ? rng.int(bandLow, bandHigh) : rng.int(minDepth, maxDepth);
    const cy = sy + depth;

    // 町の真下（浅〜中層）、序盤洞窟の周囲、水盆直下は避ける
    if (cx >= townMinTx - 4 && cx <= townMaxTx + 4 && depth < 32) continue;
    if (cx >= caveStartTx - 5 && cx <= starterCaveEndTx + 5 && isNearStarterCave(cx, cy)) continue;
    if (isUnderWaterBasinProtection(cx, cy - 4)) continue;

    // 他のポケットと近すぎないよう間隔を保つ
    if (pockets.some((p) => Math.abs(p.cx - cx) < 15 && Math.abs(p.cy - cy) < 9)) continue;

    const rx = depth >= 60 ? rng.int(5, 8) : rng.int(4, 7);
    const ry = depth >= 60 ? rng.int(2, 4) : rng.int(2, 3);
    const lobeDx = rng.int(-3, 3);
    const lobeDy = rng.int(-1, 1);

    for (let dx = -rx - 3; dx <= rx + 3; dx++) {
      const tx = cx + dx;
      if (tx < 3 || tx >= width - 3) continue;
      const colSy = surfaceY[tx];
      for (let dy = -ry - 2; dy <= ry + 2; dy++) {
        const ty = cy + dy;
        // 地表付近・深層硬床(depth >= 116)・町直下・序盤洞窟周辺・水盆直下は削らない
        if (ty < colSy + 12 || ty >= Math.min(height - 4, colSy + 116)) continue;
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

  // 4a) 序盤洞窟の「確実に届く床〜腰高の側壁」（floorY - 3 .. floorY + 1、深さ6〜15）に確定4鉱脈を配置
  // 天井側（floorY - 5 より上）には一切置かず、歩くだけでリーチ5.2以内に4種すべて届くことを保証
  const isStarterFloorReachableCell = (x: number, y: number): boolean => {
    const fy = starterFloorY[x];
    if (fy !== -1) {
      return y >= fy - 3 && y <= fy + 2;
    }
    // 隣接列が序盤洞窟なら、その床から高さ3マス以内の側壁も許可
    for (const dx of [-1, 1]) {
      const nfy = starterFloorY[x + dx];
      if (nfy !== -1 && y >= nfy - 3 && y <= nfy + 2) return true;
    }
    return false;
  };

  const placeStarterCaveVein = (
    oreId: string,
    minTx: number,
    maxTx: number,
    targetSize: number,
  ): boolean => {
    const floorExposed: { x: number; y: number }[] = [];
    const lowWallExposed: { x: number; y: number }[] = [];
    const floorSub: { x: number; y: number }[] = [];

    for (let tx = Math.max(2, minTx); tx <= Math.min(width - 3, maxTx); tx++) {
      const fy = starterFloorY[tx];
      if (fy === -1) continue;
      const sy = surfaceY[tx];
      for (let ty = fy - 3; ty <= fy + 1; ty++) {
        const d = ty - sy;
        if (d < 6 || d > 15 || ty >= height - 2) continue;
        const tile = tiles[idx(tx, ty)];
        if (!isStoneRock(tile.rock) || tile.oreId) continue;
        if (ty === fy && tiles[idx(tx, ty - 1)].rock === "air") {
          floorExposed.push({ x: tx, y: ty });
        } else if (ty <= fy && isAdjacentToAir(tx, ty)) {
          lowWallExposed.push({ x: tx, y: ty });
        } else if (ty === fy + 1) {
          floorSub.push({ x: tx, y: ty });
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
            6,
            15,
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

  const starterVeinSpecs: readonly {
    oreId: string;
    minTx: number;
    maxTx: number;
    size: number;
  }[] = [
    { oreId: "native_copper", minTx: caveStartTx + 11, maxTx: caveStartTx + 18, size: 5 },
    { oreId: "coal", minTx: caveStartTx + 19, maxTx: caveStartTx + 25, size: 5 },
    { oreId: "malachite", minTx: chamberStartTx, maxTx: chamberStartTx + 6, size: 5 },
    { oreId: "cassiterite", minTx: chamberStartTx + 7, maxTx: tunnelStartTx + 4, size: rng.int(4, 5) },
  ];

  for (const spec of starterVeinSpecs) {
    if (!placeStarterCaveVein(spec.oreId, spec.minTx, spec.maxTx, spec.size)) {
      // 万一狭い区間で見つからなかった場合も序盤洞窟全体（深さ6〜15の床〜低側壁）に確実に配置
      placeStarterCaveVein(spec.oreId, caveStartTx + 10, tunnelStartTx + 6, spec.size);
    }
  }

  // 4b) 川底（river）の川砂に砂錫（cassiterite）を確実に1〜2塊配置＋川岸にも自然配置
  const riverBasin = waterBasins.find((b) => b.kind === "river");
  if (riverBasin) {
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
        if (tiles[idx(cx, ty)].rock === "sand") {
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
      if (tiles[idx(cx, ty)].rock === "sand") {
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
  const depthBands: readonly {
    minDepth: number;
    maxDepth: number;
    pool: readonly string[];
  }[] = [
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

  const isNotStarterCaveCeiling = (x: number, y: number): boolean => {
    const cy = starterCeilY[x];
    const fy = starterFloorY[x];
    if (cy !== -1 && fy !== -1 && y >= cy - 3 && y < fy - 4) {
      return false;
    }
    return true;
  };

  const cellW = 9;
  for (const band of depthBands) {
    for (let cellStartX = 2; cellStartX < width - 3; cellStartX += cellW) {
      const cellEndX = Math.min(width - 3, cellStartX + cellW - 1);

      // 序盤洞窟の壁面エリアは既に確定鉱脈を配置済みなので過密化・天井湧きを防ぐ
      if (
        band.maxDepth <= 15 &&
        cellStartX <= tunnelStartTx + 4 &&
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

