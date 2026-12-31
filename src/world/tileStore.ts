import { ORE_CATALOG } from "../data/ores";
import { ROCK_CATALOG, type RockId } from "../data/rocks";
import type { BackwallId, Tile } from "./types";

/**
 * マスのデータを型付き配列にまとめて持つ入れ物。
 * 1マス4バイト（岩1・鉱石1・水量2。背景壁は岩と同じバイトの上位ビット）なので、
 * 大の世界（12,000×1,200 = 1,440万マス）でも約58MBで済む（1マス1オブジェクトだと1GBを超える）。
 */
const ROCKS: readonly RockId[] = ROCK_CATALOG.map((r) => r.id);
const ROCK_IDX = new Map<string, number>(ROCKS.map((r, i) => [r, i]));
const BACKWALLS: readonly BackwallId[] = ["none", "dirt", "stone"];
const BACK_IDX = new Map<string, number>(BACKWALLS.map((b, i) => [b, i]));
/** 0 は鉱石なし */
const ORES: readonly (string | undefined)[] = [undefined, ...ORE_CATALOG.map((o) => o.id)];
const ORE_IDX = new Map<string | undefined, number>(ORES.map((o, i) => [o, i]));
const WATER_MAX = 65535;
/** 岩・背景壁と同じバイトの、プレイヤーが置いた印 */
const PLACED = 0x40;

/** 1マスぶんの窓口。読み書きは元の配列に直接効く */
class TileView implements Tile {
  constructor(private readonly s: TileStore, private readonly i: number) {}
  get rock(): RockId {
    return ROCKS[this.s.base[this.i] & 15];
  }
  set rock(v: RockId) {
    const i = this.i;
    // 岩が変わったら「置いた印」は消える
    this.s.base[i] = (this.s.base[i] & 0x30) | ROCK_IDX.get(v)!;
    this.s.touch(i);
  }
  get backwall(): BackwallId {
    return BACKWALLS[(this.s.base[this.i] >> 4) & 3];
  }
  set backwall(v: BackwallId | undefined) {
    const i = this.i;
    this.s.base[i] = (this.s.base[i] & 0x4f) | (BACK_IDX.get(v ?? "none")! << 4);
    this.s.touch(i);
  }
  get placed(): boolean {
    return (this.s.base[this.i] & PLACED) !== 0;
  }
  set placed(v: boolean | undefined) {
    const i = this.i;
    this.s.base[i] = v ? this.s.base[i] | PLACED : this.s.base[i] & ~PLACED;
    this.s.touch(i);
  }
  get oreId(): string | undefined {
    return ORES[this.s.ore[this.i]];
  }
  set oreId(v: string | undefined) {
    this.s.ore[this.i] = ORE_IDX.get(v) ?? 0;
    this.s.touch(this.i);
  }
  /** 水量（0..1）。水がなければ undefined */
  get water(): number | undefined {
    const w = this.s.wat[this.i];
    return w === 0 ? undefined : w / WATER_MAX;
  }
  set water(v: number | undefined) {
    this.s.wat[this.i] = v === undefined ? 0 : Math.max(0, Math.min(WATER_MAX, Math.round(v * WATER_MAX)));
    this.s.touch(this.i);
  }
}

/** [マスの番号, 岩＋背景壁, 鉱石, 水量] を平らに並べたもの */
export type TileEdits = number[];

export class TileStore {
  readonly length: number;
  readonly base: Uint8Array;
  readonly ore: Uint8Array;
  readonly wat: Uint16Array;
  /** 生成後に変わったマス（大の世界のセーブは、この差分だけを保存する） */
  private edited: Set<number> | null = null;

  constructor(length: number) {
    this.length = length;
    this.base = new Uint8Array(length);
    this.ore = new Uint8Array(length);
    this.wat = new Uint16Array(length);
  }

  static from(tiles: readonly (Tile | null | undefined)[]): TileStore {
    const s = new TileStore(tiles.length);
    for (let i = 0; i < tiles.length; i++) {
      const t = tiles[i];
      if (t) s.set(i, t);
    }
    return s;
  }

  at(i: number): Tile {
    return new TileView(this, i);
  }

  set(i: number, t: Tile): void {
    this.base[i] = ROCK_IDX.get(t.rock)! | (BACK_IDX.get(t.backwall ?? "none")! << 4) | (t.placed ? PLACED : 0);
    this.ore[i] = ORE_IDX.get(t.oreId) ?? 0;
    this.wat[i] = t.water === undefined ? 0 : Math.round(t.water * WATER_MAX);
    this.touch(i);
  }

  /** ここから先の変更を記録する（生成が終わったあとに呼ぶ） */
  trackEdits(): void {
    this.edited = new Set();
  }

  touch(i: number): void {
    if (this.edited !== null) this.edited.add(i);
  }

  exportEdits(): TileEdits {
    const out: number[] = [];
    if (this.edited) for (const i of this.edited) out.push(i, this.base[i], this.ore[i], this.wat[i]);
    return out;
  }

  applyEdits(e: TileEdits): void {
    for (let k = 0; k + 3 < e.length; k += 4) {
      const i = e[k];
      this.base[i] = e[k + 1];
      this.ore[i] = e[k + 2];
      this.wat[i] = e[k + 3];
      this.touch(i);
    }
  }

  /** 小の世界は今までどおり全マスを保存する（JSON.stringify から呼ばれる） */
  toJSON(): Tile[] {
    const out: Tile[] = new Array(this.length);
    for (let i = 0; i < this.length; i++) {
      const t = this.at(i);
      const o: Tile = { rock: t.rock, backwall: t.backwall };
      if (t.oreId !== undefined) o.oreId = t.oreId;
      if (t.water !== undefined) o.water = t.water;
      if (t.placed) o.placed = true;
      out[i] = o;
    }
    return out;
  }
}
