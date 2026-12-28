// ワールド生成の検証：多数のシードで「スポーンから歩いて序盤洞窟の奥まで行けるか」「序盤4鉱石に手が届くか」
// 「入口の位置・形・地形が本当にシードごとに違うか」を調べる。
// 使い方: npm run check:worldgen [-- 件数 [large]]（large を付けると大の世界。1件3〜5秒）
import { WORLD_SIZES, generateWorld } from "../src/world/generator";
import { BLOCK_PX } from "../src/world/types";
import { reachableStands } from "./worldgen-reach";

const N = Number(process.argv[2] ?? 200);
const SIZE = process.argv[3] === "large" ? WORLD_SIZES.large : WORLD_SIZES.small;
const REACH = 5.2;
const STARTER = ["native_copper", "coal", "malachite", "cassiterite"];

interface Row {
  seed: number;
  side: string;
  dir: string;
  kind: string;
  mouthDist: number;
  surfMin: number;
  surfMax: number;
  caveEndDepth: number;
  ok: boolean;
  why: string;
  gen: any;
}

const rows: Row[] = [];
let fails = 0;
for (let i = 0; i < N; i++) {
  const seed = (i * 2654435761 + 12345) >>> 0 & 0xfffffff;
  const w = generateWorld(seed, SIZE.width, SIZE.height);
  const W = w.width;
  const H = w.height;
  const seen = reachableStands(w);
  const spawnX = Math.round(w.player.x / BLOCK_PX);
  const standList: [number, number][] = [];
  // 調べるのは序盤洞窟の入口から170列以内だけ
  const m0 = w.starterCaveMouthTx!;
  for (let k = 0; k < seen.length; k++) if (seen[k] && Math.abs((k % W) - m0) < 170) standList.push([k % W, Math.floor(k / W)]);

  // 序盤4鉱石に手が届くか（立ち位置の中心からリーチ5.2以内）
  const missing: string[] = [];
  for (const ore of STARTER) {
    const tilesOf: [number, number][] = [];
    for (let y = 0; y < H; y++) for (let x = Math.max(0, m0 - 180); x < Math.min(W, m0 + 180); x++) if (w.tiles.at(y * W + x).oreId === ore && y - w.surfaceY[x] <= 20) tilesOf.push([x, y]);
    const near = tilesOf.some(([ox, oy]) =>
      standList.some(([sx, sfy]) => Math.hypot(ox + 0.5 - (sx + 1), oy + 0.5 - (sfy - 1.5)) <= REACH && Math.abs(sx - w.starterCaveMouthTx!) < 160),
    );
    if (!near) missing.push(ore);
  }
  // 洞窟の奥（堆積岩帯入口の深さ25以上）まで歩いて行けるか
  let deepest = 0;
  for (const [sx, sfy] of standList) {
    const d = sfy - w.surfaceY[sx];
    if (d > deepest && Math.abs(sx - w.starterCaveMouthTx!) < 170) deepest = d;
  }
  const why: string[] = [];
  if (seen.length && standList.length < 50) why.push("spawn-stuck");
  if (missing.length) why.push("unreachable:" + missing.join("/"));
  if (deepest < 22) why.push(`deepest=${deepest}`);
  const ok = why.length === 0;
  if (!ok) fails++;
  const surf = w.surfaceY;
  rows.push({
    seed,
    side: w.starterCaveMouthTx! > spawnX ? "右" : "左",
    dir: w.starterCaveDir! > 0 ? "→" : "←",
    kind: w.starterCaveKind!,
    mouthDist: Math.abs(w.starterCaveMouthTx! - spawnX),
    surfMin: Math.min(...surf),
    surfMax: Math.max(...surf),
    caveEndDepth: deepest,
    ok,
    why: why.join(" "),
    gen: w.genInfo,
  });
}

const count = (f: (r: Row) => boolean) => rows.filter(f).length;
console.log(`worlds=${N} fails=${fails}`);
console.log(`入口の側: 右 ${count((r) => r.side === "右")} / 左 ${count((r) => r.side === "左")}`);
console.log(`洞窟の向き: 町から離れる ${count((r) => (r.side === "右") === (r.dir === "→"))} / 町の下へ ${count((r) => (r.side === "右") !== (r.dir === "→"))}`);
for (const k of ["ramp", "hillside", "sinkhole"]) console.log(`入口の形 ${k}: ${count((r) => r.kind === k)}`);
const dists = rows.map((r) => r.mouthDist).sort((a, b) => a - b);
console.log(`スポーンから入口まで: 最小 ${dists[0]} / 中央 ${dists[Math.floor(N / 2)]} / 最大 ${dists[N - 1]} マス`);
const reliefs = rows.map((r) => r.surfMax - r.surfMin).sort((a, b) => a - b);
console.log(`地表の高低差: 最小 ${reliefs[0]} / 中央 ${reliefs[Math.floor(N / 2)]} / 最大 ${reliefs[N - 1]} マス`);
const gi = rows.map((r) => r.gen);
const orders = new Set(gi.map((g) => g.biomes.map((b: string) => b.split(":")[0]).join(">")));
const segCounts: Record<number, number> = {};
for (const g of gi) segCounts[g.biomes.length] = (segCounts[g.biomes.length] ?? 0) + 1;
const widthsBy: Record<string, number[]> = {};
for (const g of gi) for (const b of g.biomes) { const [k, v] = b.split(":"); (widthsBy[k] ??= []).push(Number(v)); }
console.log(`バイオームの並び: ${orders.size} 種類 / ${gi.length}`);
console.log(`バイオームの区間の数: ${JSON.stringify(segCounts)}`);
for (const [k, v] of Object.entries(widthsBy)) { v.sort((a, b) => a - b); console.log(`  ${k} の幅: 最小 ${v[0]} / 中央 ${v[v.length >> 1]} / 最大 ${v[v.length - 1]}（出た回数 ${v.length}）`); }
const tk: Record<string, number> = {};
for (const g of gi) for (const t of g.terrain) tk[t] = (tk[t] ?? 0) + 1;
console.log(`地形タイプの区間数: ${JSON.stringify(tk)}`);
const hist = (f: (g: any) => number) => { const h: Record<number, number> = {}; for (const g of gi) h[f(g)] = (h[f(g)] ?? 0) + 1; return JSON.stringify(h); };
console.log(`裂け目の数: ${hist((g) => g.chasms)}`);
console.log(`地表から入れる別の洞窟の口: ${hist((g) => g.surfaceEntrances)}`);
const dens: Record<string, number> = {};
for (const g of gi) dens[g.caveDensity] = (dens[g.caveDensity] ?? 0) + 1;
console.log(`洞窟の密度: ${JSON.stringify(dens)}`);
const dist = (key: string) => { const c: Record<string, number> = {}; for (const g of gi) c[g[key]] = (c[g[key]] ?? 0) + 1; return JSON.stringify(c); };
console.log(`大空洞の数: ${dist("caverns")}`);
console.log(`縦穴の数: ${dist("shafts")}`);
const pk = gi.map((g) => g.pockets).sort((a: number, b: number) => a - b);
console.log(`小さな洞窟（ポケット）の数: 最小 ${pk[0]} / 中央 ${pk[pk.length >> 1]} / 最大 ${pk[pk.length - 1]}`);
for (const k of ["tunnelR", "wiggle", "lengthMul", "flatness", "pocketSizeMul"]) { const v = gi.map((g) => g.caveStyle[k]).sort((a: number, b: number) => a - b); console.log(`  洞窟の作風 ${k}: 最小 ${v[0]} / 中央 ${v[v.length >> 1]} / 最大 ${v[v.length - 1]}`); }
const sigs = new Set(rows.map((r) => `${r.side}${r.dir}${r.kind}${r.mouthDist}`));
console.log(`入口の (側,向き,形,距離) の組み合わせ: ${sigs.size} 種類 / ${N}`);
console.log("--- 例 ---");
for (const r of rows.slice(0, 6)) console.log(JSON.stringify(r));
for (const r of rows.filter((r) => !r.ok).slice(0, 20)) console.log("FAIL", JSON.stringify(r));
process.exit(fails ? 1 : 0);
