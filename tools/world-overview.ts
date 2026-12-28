// ワールドの全体図を PPM 画像で書き出す（1マス＝1ピクセル、上にバイオームの帯）
// 使い方: npm run overview:worldgen -- <出力フォルダ> [large] <seed> [seed ...]
import { writeFileSync, mkdirSync } from "node:fs";
import { WORLD_SIZES, generateWorld } from "../src/world/generator";
import { BLOCK_PX } from "../src/world/types";

const outDir = process.argv[2] ?? "dist-tools/overview";
const rest = process.argv.slice(3);
const SIZE = rest[0] === "large" ? WORLD_SIZES.large : WORLD_SIZES.small;
const seeds = (rest[0] === "large" ? rest.slice(1) : rest).map(Number);
mkdirSync(outDir, { recursive: true });

const ROCK: Record<string, [number, number, number]> = {
  grass: [86, 160, 70], dirt: [120, 84, 52], sand: [214, 196, 140], stone: [128, 128, 132],
  sedimentary: [104, 96, 90], hydrothermal: [96, 80, 104], plutonic: [70, 72, 84], hardmode_floor: [40, 30, 50], mud: [75, 65, 48], anomalous: [40, 100, 104],
};
const BIOME: Record<string, [number, number, number]> = {
  town_plains: [240, 200, 80], riverbank: [80, 160, 230], wetland: [60, 120, 90],
  temperate_forest: [30, 110, 40], highland: [170, 150, 200],
};
const STRIP = 6;
for (const seed of seeds) {
  const w = generateWorld(seed, SIZE.width, SIZE.height);
  const W = w.width;
  const H = w.height + STRIP;
  const px = Buffer.alloc(W * H * 3);
  const put = (x: number, y: number, c: [number, number, number]) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    px.set(c, (y * W + x) * 3);
  };
  for (let x = 0; x < W; x++) for (let y = 0; y < STRIP; y++) put(x, y, BIOME[w.biomes[x]] ?? [0, 0, 0]);
  for (let y = 0; y < w.height; y++) {
    for (let x = 0; x < W; x++) {
      const t = w.tiles.at(y * W + x);
      let c: [number, number, number];
      if (t.water) c = [40, 90, 200];
      else if (t.oreId) c = [230, 120, 40];
      else if (t.rock === "air") c = t.backwall === "none" ? [190, 220, 245] : [22, 18, 26];
      else c = ROCK[t.rock] ?? [255, 0, 255];
      put(x, y + STRIP, c);
    }
  }
  // スポーン（白）と序盤の洞窟の入口（赤）
  const sx = Math.round(w.player.x / BLOCK_PX);
  for (let d = 0; d < 6; d++) put(sx, w.surfaceY[sx] + STRIP - 1 - d, [255, 255, 255]);
  const m = w.starterCaveMouthTx!;
  for (let d = 0; d < 6; d++) put(m, w.surfaceY[m] + STRIP - 1 - d, [255, 40, 40]);
  writeFileSync(`${outDir}/seed-${seed}.ppm`, Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), px]));
  console.log(JSON.stringify({ seed, biomes: w.genInfo?.biomes, caverns: w.genInfo?.caverns, shafts: w.genInfo?.shafts, density: w.genInfo?.caveDensity, chasms: w.genInfo?.chasms, entrances: w.genInfo?.surfaceEntrances }));
}
