// デバッグ用：指定シードの序盤洞窟まわりを文字で表示する  node dump.mjs <seed> [x0] [x1]
import { generateWorld } from "../src/world/generator";
import { reachableStands } from "./worldgen-reach";
const seed = Number(process.argv[2]);
const w = generateWorld(seed);
const m = w.starterCaveMouthTx!;
const x0 = Number(process.argv[3] ?? Math.max(0, m - 60));
const x1 = Number(process.argv[4] ?? Math.min(w.width - 1, m + 100));
console.log(`seed=${seed} mouth=${m} dir=${w.starterCaveDir} kind=${w.starterCaveKind} spawn=${Math.round(w.player.x / 18)}`);
const ch: Record<string, string> = { native_copper: "C", coal: "K", malachite: "M", cassiterite: "T" };
const seen = reachableStands(w);
for (let y = 20; y < 80; y++) {
  let line = String(y).padStart(3) + " ";
  for (let x = x0; x <= x1; x++) {
    const t = w.tiles.at(y * w.width + x);
    if (t.rock === "air" && y + 1 < w.height && seen[(y + 1) * w.width + x]) { line += "@"; continue; }
    line += t.oreId ? (ch[t.oreId] ?? "o") : t.water ? "~" : t.rock === "air" ? (t.backwall === "none" ? " " : ".") : t.rock === "grass" ? "\"" : t.rock === "dirt" ? ":" : t.rock === "sand" ? "s" : "#";
  }
  console.log(line);
}
