import type { Axes, MetalId } from "../data/metals";
import type { RockId } from "../data/rocks";
import type { SurfaceBiomeId, TreeId } from "../data/trees";
import type { TileStore } from "./tileStore";

/** 1ブロック = 18px、主人公 = 横2×縦3ブロック（docs/design.md §8 確定） */
export const BLOCK_PX = 18;
export const PLAYER_W_BLOCKS = 2;
export const PLAYER_H_BLOCKS = 3;

export type BackwallId = "none" | "dirt" | "stone";

export interface Tile {
  rock: RockId;
  oreId?: string;
  /** 地表より下の背景壁（掘った跡や洞窟空洞に表示） */
  backwall?: BackwallId;
  /** 連続水量（0..1、水がないタイルは undefined） */
  water?: number;
  /** プレイヤーが置いたブロック（坂にしない） */
  placed?: boolean;
}

export interface TreeInstance {
  id: number;
  treeId: TreeId;
  tx: number; // 幹のX座標（ブロック単位）
  ty: number; // 地面のY座標（ブロック単位）
  hp: number;
  maxHp: number;
  /** 個体ごとの高さ・サイズ倍率（例: 0.78..1.28） */
  scale?: number;
  /** 樹形・枝ぶり・反転のバリエーション識別子（0..3） */
  variant?: number;
}

export interface PickaxeSpec {
  nameJa: string;
  headMetal: MetalId | "starter" | "bronze";
  /** 合金の場合の配合（錫の割合 %）と品質の段 */
  snPct?: number;
  tiers?: number;
  handleTree: TreeId;
  axes: Axes;
  reachBlocks: number;
  durability: number;
}

export type PlayerAnimState = "idle" | "walk" | "run" | "jump_up" | "fall" | "dash" | "swim";

export interface DebugOptions {
  enabled: boolean;
  fullbright: boolean;
  fastMine: boolean;
  flyMode: boolean;
}

export interface Afterimage {
  x: number;
  y: number;
  facing: 1 | -1;
  life: number;
  maxLife: number;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

export type HotbarSlot =
  | { kind: "pickaxe" }
  | { kind: "block"; rock: RockId }
  | { kind: "ore"; oreId: string }
  | { kind: "wood"; treeId: TreeId };

export interface PlayerState {
  id: string;
  x: number; // px
  y: number; // px
  vx: number;
  vy: number;
  onGround: boolean;
  inWater?: boolean;
  facing: 1 | -1;
  running: boolean;
  runGrace: number;
  coyoteTimer: number;
  jumpBuffer: number;
  dashTime: number;
  dashCd: number;
  dashDir: 1 | -1;
  stepTimer: number;
  animPhase: number;
  animState: PlayerAnimState;
  swingAnim: number; // 残秒（0..0.22）
  hp: number;
  maxHp: number;
  sp: number;
  maxSp: number;
  mp: number;
  maxMp: number;
  spRegenDelay: number;
  exhausted: boolean;
  pickaxe: PickaxeSpec;
}

export interface Inventory {
  ores: Record<string, number>;
  metals: Record<MetalId, number>;
  byproducts: Record<string, number>;
  woods: Record<TreeId, number>;
  blocks: Partial<Record<RockId, number>>;
}

export interface AlloyRecord {
  nameJa: string;
  snPct: number;
  tiers: number;
  axes: Axes;
}

/** 序盤洞窟の入口の形：地表の坂道／丘の斜面の横穴／空に開いた縦穴 */
export type StarterEntranceKind = "ramp" | "hillside" | "sinkhole";

export interface WorldState {
  seed: number;
  width: number;
  height: number;
  baseSurfaceY: number;
  /** 列ごとの初期地表Y座標（背景壁・深度ライティング判定の基準） */
  surfaceY: number[];
  biomes: SurfaceBiomeId[];
  tiles: TileStore; // index = ty * width + tx（読み書きは tiles.at(index)）
  trees: TreeInstance[];
  furnaceTx: number;
  anvilTx: number;
  /** 序盤洞窟の入口の列（シードごとに町の左右・距離が変わる。古いセーブには無い） */
  starterCaveMouthTx?: number;
  /** 序盤洞窟が入口から伸びる向き（+1=右 / -1=左） */
  starterCaveDir?: 1 | -1;
  starterCaveKind?: StarterEntranceKind;
  /** 生成時の特徴（デバッグ・検証用）：バイオーム反転、地域ごとの地形タイプ、裂け目の数、地表から入れる洞窟の口の数、洞窟の密度 */
  /** この世界を作った生成の版（続きを保存するときも、この版のまま書く） */
  genVersion?: number;
  genInfo?: {
    /** 鉱脈の露頭がある列（左から順） */
    outcrops?: number[];
    /** バイオームの並びと幅（"biome:幅"） */
    biomes: string[];
    terrain: string[];
    chasms: number;
    surfaceEntrances: number;
    caveDensity: string;
    caverns: number;
    shafts: number;
    pockets: number;
    caveStyle: Record<string, number>;
  };
  player: PlayerState;
  inventory: Inventory;
  discoveredOres: string[];
  discoveredTrees: TreeId[];
  /** るつぼで作った合金の記録（図鑑用：名前・配合・品質の段・実際の値） */
  alloyLog?: AlloyRecord[];
  message: string;
}

/** 将来のマルチプレイ同期を見据えたアクション型 */
export type WorldAction =
  | { type: "mine"; tx: number; ty: number; ignoreHardness?: boolean }
  | { type: "place"; tx: number; ty: number; rock: RockId }
  | { type: "chop"; treeInstanceId: number }
  | { type: "smelt"; oreId: string; count: number; furnaceTier: number }
  | { type: "craft_pickaxe"; metal: MetalId; handle: TreeId }
  | { type: "cast_pickaxe"; snPct: number; tiers: number; handle: TreeId };

export interface ActionResult {
  ok: boolean;
  message: string;
}
