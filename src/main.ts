import { METAL_BY_ID, METAL_CATALOG, type MetalId } from "./data/metals";
import { ORE_BY_ID, ORE_CATALOG } from "./data/ores";
import { PHYSICS } from "./data/physics";
import { ROCK_BY_ID, ROCK_CATALOG, type RockId } from "./data/rocks";
import { TREE_BY_ID, TREE_CATALOG, type SurfaceBiomeId, type TreeId } from "./data/trees";
import {
  getBlockDebrisColors,
  getBlockIcon,
  getMetalIcon,
  getOreIcon,
  getPickaxeIcon,
  getTreeDebrisColors,
  getWoodIcon,
} from "./render/itemIcons";
import { renderWorld, type ActiveMiningCrack, type RenderEffects } from "./render/renderer";
import { renderHybridLogo, startTitleBackground, type TitleTimeMode } from "./render/titleScreen";
import { applyAction, getRefinePreview, getSmeltPreview } from "./systems/actions";
import { localTransport } from "./systems/api";
import { calcMiningSwings, meetsRequirements } from "./systems/mining";
import { stepPlayerPhysics } from "./systems/playerPhysics";
import { TUNE_DEFS, applySavedTuning, resetTuning, setTuning, tuningJson, type TuneKey } from "./systems/physicsTuning";
import { hasSavedWorld, loadWorld, saveWorld } from "./systems/storage";
import { planDig, slideToward, type DigLine, type DigPlan } from "./systems/digAssist";
import { stepWaterSimulation } from "./systems/waterSim";
import { WORLD_SIZES, generateWorld, type WorldSizeId } from "./world/generator";
import { TileStore } from "./world/tileStore";
import {
  CU_SN_STEP,
  FIRST_ALLOY_SN_PCT,
  MAX_TIER_T1,
  cuSnAlloyName,
  cuSnCost,
  cuSnPreviewDirections,
  cuSnTraits,
} from "./data/alloys";
import {
  BLOCK_PX,
  type ActionResult,
  type Afterimage,
  type DebugOptions,
  type HotbarSlot,
  type Particle,
  type WorldAction,
  type WorldState,
  type Tile,
} from "./world/types";

const app = document.getElementById("app")!;

/** 地表バイオーム日本語名 */
const BIOME_LABEL_JA: Record<SurfaceBiomeId, string> = {
  wetland: "湿地",
  riverbank: "川辺",
  town_plains: "町・草原",
  temperate_forest: "温帯林",
  highland: "高台",
};

/** 副産物ID → 日本語名マップ（ORE_CATALOG から構築） */
const BYPRODUCT_NAME_BY_ID: Record<string, string> = {};
for (const ore of ORE_CATALOG) {
  for (const bp of ore.byproducts ?? []) {
    BYPRODUCT_NAME_BY_ID[bp.id] = bp.nameJa;
  }
}

/** 設置可能ブロック一覧（空気を除外） */
const PLACEABLE_ROCKS: readonly RockId[] = ROCK_CATALOG.filter((r) => r.solid).map((r) => r.id);

// デバッグ画面で調整した移動の値（このブラウザに保存）を最初に当てる
applySavedTuning();

/** 旧セーブデータ読み込み時の欠損フィールドを安全に補完 */
function normalizeWorldState(state: WorldState): WorldState {
  const p = state.player as Partial<WorldState["player"]>;
  p.maxHp ??= PHYSICS.MAX_HP;
  p.hp ??= p.maxHp;
  p.maxSp = PHYSICS.MAX_SP; // レベルの仕組みはまだないので、いまの最大値に合わせる
  p.sp ??= p.maxSp;
  p.maxMp ??= PHYSICS.MAX_MP;
  p.mp ??= p.maxMp;
  p.spRegenDelay ??= 0;
  p.exhausted ??= false;
  p.inWater ??= false;
  p.running ??= false;
  p.runGrace ??= 0;
  p.coyoteTimer ??= 0;
  p.jumpBuffer ??= 0;
  p.dashTime ??= 0;
  p.dashCd ??= 0;
  p.dashDir ??= p.facing ?? 1;
  p.stepTimer ??= 0;
  p.animPhase ??= 0;
  p.animState ??= "idle";
  p.swingAnim ??= 0;
  if (p.pickaxe && p.pickaxe.reachBlocks < PHYSICS.BASE_REACH_TILES) {
    p.pickaxe.reachBlocks = PHYSICS.BASE_REACH_TILES;
  }

  // 旧セーブデータ向け：インベントリ各バケット補完
  state.inventory.ores ??= {};
  state.inventory.byproducts ??= {};
  state.inventory.blocks ??= {};
  for (const m of METAL_CATALOG) {
    state.inventory.metals[m.id] ??= 0;
  }
  for (const t of TREE_CATALOG) {
    state.inventory.woods[t.id] ??= 0;
  }

  // 旧セーブデータ向け：surfaceY の復元
  if (!Array.isArray(state.surfaceY) || state.surfaceY.length !== state.width) {
    const reconstructed: number[] = [];
    for (let tx = 0; tx < state.width; tx++) {
      let foundY = state.baseSurfaceY ?? 30;
      for (let ty = 0; ty < state.height; ty++) {
        const tile = state.tiles.at(ty * state.width + tx);
        if (tile && tile.rock !== "air") {
          foundY = ty;
          break;
        }
      }
      reconstructed.push(foundY);
    }
    state.surfaceY = reconstructed;
  }

  // 前の版のセーブ（1マス1オブジェクトの配列）：背景壁を補ってから、詰めた形に移す
  if (Array.isArray(state.tiles)) {
    for (let ty = 0; ty < state.height; ty++) {
      for (let tx = 0; tx < state.width; tx++) {
        const tile = state.tiles.at(ty * state.width + tx);
        if (!tile || tile.backwall !== undefined) continue;
        const sy = state.surfaceY[tx] ?? state.baseSurfaceY;
        if (ty <= sy) {
          tile.backwall = "none";
        } else if (ty - sy < 5) {
          tile.backwall = "dirt";
        } else {
          tile.backwall = "stone";
        }
      }
    }
    state.tiles = TileStore.from(state.tiles as unknown as Tile[]);
  }

  // 旧セーブデータ向け：木の個体差パラメータ＆伐採HP補完
  for (const tree of state.trees) {
    tree.scale ??= 1;
    tree.variant ??= tree.id & 3;
    const targetMax = tree.treeId === "lignum_vitae" ? PHYSICS.TREE_HP_RARE : PHYSICS.TREE_HP_NORMAL;
    if (tree.maxHp < targetMax) {
      const ratio = tree.maxHp > 0 ? tree.hp / tree.maxHp : 1;
      tree.maxHp = targetMax;
      tree.hp = Math.max(1, Math.min(targetMax, Math.round(ratio * targetMax)));
    }
  }

  return state;
}

function injectStyles(): void {
  const style = document.createElement("style");
  style.textContent = `
    * { box-sizing: border-box; }
    html, body, #app { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; background: #0d1017; color: #eef2f8; font-family: system-ui, -apple-system, "Hiragino Sans", sans-serif; }
    canvas { display: block; image-rendering: pixelated; }
    img.px-icon { image-rendering: pixelated; display: block; }
    .world-loading { position: fixed; inset: 0; z-index: 50; display: flex; align-items: center; justify-content: center; background: rgba(13,16,23,0.82); color: #eef2f8; font-size: 18px; font-weight: 700; }
    .title-bg { position: fixed; inset: 0; width: 100%; height: 100%; z-index: 0; }
    .title-screen { position: relative; z-index: 2; width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 18px; }
    .title-top { position: fixed; top: 12px; right: 12px; z-index: 5; display: inline-flex; gap: 4px; background: rgba(15,19,28,0.78); border: 2px solid #2b3344; border-radius: 8px; padding: 3px; }
    .time-btn { border: none; background: transparent; color: #b8c2d1; font-size: 12px; font-weight: 700; padding: 4px 10px; border-radius: 5px; cursor: pointer; }
    .time-btn.active { background: #d99b38; color: #16120c; }
    .btn { padding: 10px 20px; font-size: 14px; font-weight: 700; color: #f5f7fa; background: #2c3342; border: 2px solid #10131a; box-shadow: inset 2px 2px 0 rgba(255,255,255,0.18), 0 4px 0 rgba(0,0,0,0.45); cursor: pointer; min-width: 240px; }
    .btn:hover { border-color: #ffd57a; filter: brightness(1.15); }
    .btn.primary { background: #a85e22; border-color: #ffd57a; }

    /* 上部HUD */
    .hud-top { position: fixed; top: 8px; left: 8px; right: 8px; display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; pointer-events: none; z-index: 10; }
    .hud-left { display: flex; flex-direction: column; gap: 5px; pointer-events: none; }
    .hud-box { pointer-events: auto; background: rgba(16,20,28,0.88); border: 2px solid #242b38; box-shadow: inset 1px 1px 0 rgba(255,255,255,0.12), 0 2px 6px rgba(0,0,0,0.45); border-radius: 6px; padding: 5px 8px; font-size: 12px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    .gauge-panel { pointer-events: auto; background: rgba(16,20,28,0.88); border: 2px solid #242b38; box-shadow: inset 1px 1px 0 rgba(255,255,255,0.12), 0 2px 6px rgba(0,0,0,0.45); border-radius: 6px; padding: 7px 10px; width: 224px; display: flex; flex-direction: column; gap: 5px; }
    .gauge-row { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .gauge-label { width: 22px; color: #cbd5e1; }
    .gauge-track { flex: 1; height: 9px; background: #10141d; border: 1px solid #2b3344; border-radius: 3px; overflow: hidden; }
    .gauge-fill { height: 100%; transition: width 0.05s linear; }
    .gauge-fill.hp { background: linear-gradient(90deg, #c93b3b, #ef5c5c); }
    .gauge-fill.sp { background: linear-gradient(90deg, #2f9e5b, #59d988); }
    .gauge-fill.sp.exhausted { background: linear-gradient(90deg, #b85d19, #f59f3d); }
    .gauge-fill.mp { background: linear-gradient(90deg, #2d6ec4, #5ea4f7); }
    .gauge-val { width: 54px; text-align: right; color: #e2e8f0; }
    .dash-chip { display: none; align-self: flex-start; align-items: center; gap: 5px; background: rgba(16,22,34,0.86); border: 1px solid #3c5478; border-radius: 4px; padding: 2px 8px; font-size: 11px; font-weight: 700; color: #a8d8ff; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .dash-chip.visible { display: inline-flex; }
    .dash-chip.active { border-color: #8ee0ff; color: #e6f7ff; background: rgba(24,52,82,0.92); }

    /* 自動フェードアウト・トースト通知 */
    .hud-toast { position: fixed; bottom: 86px; left: 50%; transform: translateX(-50%); background: rgba(14,18,26,0.9); border: 1px solid #4c5870; box-shadow: 0 3px 10px rgba(0,0,0,0.45); border-radius: 6px; padding: 5px 13px; font-size: 12px; font-weight: 600; color: #f1f5f9; z-index: 14; pointer-events: none; opacity: 0; transition: opacity 0.28s ease; max-width: min(460px, 90vw); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .hud-toast.visible { opacity: 1; }

    /* 6スロット簡易ホットバー */
    .hotbar-wrap { position: fixed; bottom: 10px; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 4px; z-index: 12; pointer-events: none; user-select: none; }
    .hotbar-label { background: rgba(14,18,26,0.82); border: 1px solid #343d50; border-radius: 4px; padding: 2px 9px; font-size: 11px; font-weight: 700; color: #ffe7ad; text-shadow: 0 1px 2px rgba(0,0,0,0.9); white-space: nowrap; }
    .hotbar { pointer-events: auto; display: flex; align-items: center; gap: 5px; background: rgba(16,20,28,0.9); border: 2px solid #141821; box-shadow: inset 1px 1px 0 rgba(255,255,255,0.14), 0 4px 12px rgba(0,0,0,0.55); border-radius: 7px; padding: 5px; }
    .hb-slot { position: relative; width: 48px; height: 48px; background: linear-gradient(180deg, #272e3c 0%, #1a1f29 100%); border: 2px solid #363f52; box-shadow: inset 1px 1px 0 rgba(255,255,255,0.12), inset -1px -1px 0 rgba(0,0,0,0.55); border-radius: 5px; padding: 0; display: flex; align-items: center; justify-content: center; cursor: pointer; color: #eef2f8; }
    .hb-slot:hover { border-color: #7c8aa3; filter: brightness(1.1); }
    .hb-slot.selected { border-color: #ffd57a; background: linear-gradient(180deg, #4b3820 0%, #2b2114 100%); box-shadow: inset 1px 1px 0 rgba(255,235,175,0.35), 0 0 8px rgba(255,213,122,0.38); }
    .hb-slot img { width: 32px; height: 32px; image-rendering: pixelated; pointer-events: none; }
    .hb-slot.empty img { opacity: 0.32; filter: grayscale(0.5); }
    .hb-key { position: absolute; top: 2px; left: 4px; font-size: 10px; font-weight: 800; color: #9aa7bd; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; text-shadow: 0 1px 2px #000; pointer-events: none; }
    .hb-slot.selected .hb-key { color: #ffe399; }
    .hb-badge { position: absolute; bottom: 2px; right: 3px; font-size: 10px; font-weight: 800; color: #f8fafc; background: rgba(10,13,19,0.75); border-radius: 3px; padding: 0 3px; line-height: 1.3; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; pointer-events: none; }
    .hb-slot.empty .hb-badge { color: #7c8799; }

    /* モーダル共通（工房 / インベントリ） */
    .modal-bg { position: fixed; inset: 0; background: rgba(0,0,0,0.65); display: none; align-items: center; justify-content: center; z-index: 20; padding: 14px; }
    .modal-bg.open { display: flex; }
    .modal { background: #1a202b; border: 2px solid #3c4659; box-shadow: inset 1px 1px 0 rgba(255,255,255,0.12), 0 10px 30px rgba(0,0,0,0.65); border-radius: 8px; padding: 16px; width: min(560px, 95vw); max-height: 86vh; overflow-y: auto; font-size: 13px; }
    .modal.inv-modal { width: min(680px, 95vw); }
    .modal-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); }
    .modal h3 { margin: 0; color: #ffd57a; font-size: 14px; }
    .inv-sec-title { margin: 14px 0 7px; color: #ffd57a; font-size: 13px; font-weight: 700; display: flex; justify-content: space-between; align-items: center; }
    .inv-sec-title small { color: #9aa7bd; font-weight: 500; font-size: 11px; }
    .row { display: flex; justify-content: space-between; align-items: center; gap: 8px; padding: 6px 0; border-bottom: 1px solid rgba(255,255,255,0.08); }
    .row-main { display: flex; align-items: center; gap: 8px; min-width: 0; }
    .sm-btn { padding: 4px 10px; font-size: 12px; font-weight: 700; background: #313b4e; color: #f5f7fa; border: 1px solid #52607a; border-radius: 4px; cursor: pointer; }
    .sm-btn:hover { border-color: #ffd57a; filter: brightness(1.12); }
    .sm-btn.active { background: #7a4b1d; border-color: #ffd57a; color: #fff4d6; }
    .sm-btn:disabled { opacity: 0.4; cursor: not-allowed; }

    /* インベントリ・カードUI */
    .equip-card { display: flex; align-items: center; gap: 12px; background: rgba(12,15,22,0.72); border: 1px solid #394459; border-radius: 6px; padding: 10px 12px; }
    .equip-icon-box { width: 44px; height: 44px; background: #232a37; border: 2px solid #ffd57a; border-radius: 5px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
    .equip-icon-box img { width: 32px; height: 32px; image-rendering: pixelated; }
    .equip-meta { display: flex; flex-direction: column; gap: 3px; }
    .equip-stats { display: flex; flex-wrap: wrap; gap: 6px; font-size: 11.5px; color: #cbd5e1; }
    .stat-pill { background: #273041; border: 1px solid #414e66; border-radius: 4px; padding: 1px 6px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .inv-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(146px, 1fr)); gap: 6px; }
    .inv-grid.compact { grid-template-columns: repeat(auto-fill, minmax(116px, 1fr)); }
    .inv-item { display: flex; align-items: center; gap: 8px; background: rgba(13,17,24,0.78); border: 1px solid #30394a; border-radius: 5px; padding: 6px 8px; text-align: left; color: #eef2f8; }
    .inv-item.clickable { cursor: pointer; }
    .inv-item.clickable:hover { border-color: #ffd57a; background: rgba(34,42,58,0.85); }
    .inv-item.pinned { border-color: #ffd57a; background: rgba(68,50,24,0.65); }
    .inv-item.zero { opacity: 0.48; }
    .inv-item img { width: 26px; height: 26px; image-rendering: pixelated; flex-shrink: 0; }
    .inv-item-info { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 1px; }
    .inv-item-top { display: flex; justify-content: space-between; align-items: baseline; gap: 4px; }
    .inv-item-name { font-size: 12px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .inv-item-cnt { font-size: 11px; font-weight: 800; color: #ffd57a; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; flex-shrink: 0; }
    .inv-item.zero .inv-item-cnt { color: #8b96a8; }
    .inv-item-sub { font-size: 10.5px; color: #9aa7bd; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .byproduct-bar { margin-top: 7px; display: flex; flex-wrap: wrap; gap: 6px; align-items: center; font-size: 11.5px; color: #cbd5e1; }
    .bp-chip { background: #262e3d; border: 1px solid #495670; border-radius: 4px; padding: 2px 7px; }
    .inv-controls-ref { margin-top: 14px; padding-top: 9px; border-top: 1px solid rgba(255,255,255,0.1); font-size: 11px; color: #9aa7bd; text-align: center; letter-spacing: 0.01em; }

    /* 工房・燃料（石炭）ステータスバッジ */
    .fuel-badge { display: inline-flex; align-items: center; gap: 5px; background: rgba(14,18,26,0.85); border: 1px solid #4c5870; border-radius: 4px; padding: 2px 7px; font-size: 11.5px; font-weight: 700; color: #e2e8f0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    .fuel-badge.has-fuel { border-color: #d99b38; color: #ffe7ad; }
    .fuel-badge img { width: 16px; height: 16px; image-rendering: pixelated; }

    /* 動作確認用コンパクト・デバッグパネル（非モーダル・開いたまま操作可能） */
    .debug-panel { position: fixed; top: 48px; right: 8px; width: 268px; max-height: calc(100vh - 60px); overflow-y: auto; z-index: 15; display: none; flex-direction: column; gap: 7px; background: rgba(13, 17, 25, 0.86); border: 2px solid #384660; box-shadow: inset 1px 1px 0 rgba(255,255,255,0.12), 0 6px 18px rgba(0,0,0,0.55); border-radius: 7px; padding: 8px 9px; font-size: 11px; color: #e2e8f0; backdrop-filter: blur(2px); user-select: none; }
    .debug-panel.open { display: flex; }
    .dbg-head { display: flex; justify-content: space-between; align-items: center; padding-bottom: 5px; border-bottom: 1px solid rgba(255,255,255,0.12); }
    .dbg-head strong { color: #ffd57a; font-size: 12px; letter-spacing: 0.02em; }
    .dbg-sec { font-size: 10.5px; font-weight: 700; color: #9fb0c9; margin-bottom: 3px; }
    .dbg-toggles { display: flex; flex-direction: column; gap: 4px; }
    .dbg-toggle { display: flex; justify-content: space-between; align-items: center; width: 100%; padding: 4px 7px; font-size: 11px; font-weight: 700; background: #1f2634; color: #dbe4f0; border: 1px solid #3b4861; border-radius: 4px; cursor: pointer; text-align: left; }
    .dbg-toggle:hover { border-color: #88a4d4; filter: brightness(1.1); }
    .dbg-toggle.on { background: #1f4536; border-color: #59d988; color: #e6fff0; }
    .dbg-pill { font-size: 10px; font-weight: 800; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; padding: 1px 5px; border-radius: 3px; background: rgba(0,0,0,0.35); color: #94a3b8; }
    .dbg-toggle.on .dbg-pill { background: #2f9e5b; color: #091c11; }
    .dbg-grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
    .dbg-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
    .dbg-btn { padding: 4px 3px; font-size: 10.5px; font-weight: 700; background: #263042; color: #edf2f8; border: 1px solid #45536e; border-radius: 4px; cursor: pointer; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .dbg-btn:hover { border-color: #ffd57a; filter: brightness(1.15); }
    .dbg-btn.accent { background: #593b1a; border-color: #c28836; color: #fff1cc; }
    .dbg-tune { display: flex; flex-direction: column; gap: 5px; max-height: 260px; overflow-y: auto; }
    .dbg-tune label { display: flex; flex-direction: column; gap: 1px; font-size: 10.5px; color: #dbe4f0; }
    .dbg-tune .row { display: flex; justify-content: space-between; gap: 6px; }
    .dbg-tune .val { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; color: #ffd57a; }
    .dbg-tune input[type=range] { width: 100%; }
    .dbg-diag { background: rgba(8, 11, 17, 0.78); border: 1px solid #2b3549; border-radius: 4px; padding: 5px 7px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 10.5px; line-height: 1.5; color: #cbd5e1; }
    .dbg-diag div { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  `;
  document.head.appendChild(style);
}

function showTitleScreen(): void {
  const canContinue = hasSavedWorld();
  let timeMode: TitleTimeMode = "day";

  app.innerHTML = `
    <canvas id="titleBgCanvas" class="title-bg"></canvas>
    <div class="title-top" id="titleTimeBar">
      <button class="time-btn active" data-t="day">昼</button>
      <button class="time-btn" data-t="dusk">夕暮れ</button>
      <button class="time-btn" data-t="night">夜</button>
    </div>
    <div class="title-screen">
      <div style="display:flex; flex-direction:column; align-items:center;">
        <canvas id="titleLogoCanvas" style="max-width:92vw; height:auto; filter:drop-shadow(0 6px 12px rgba(0,0,0,0.65));"></canvas>
        <p style="font-size:13px; color:#eef4fc; text-shadow:0 2px 6px rgba(0,0,0,0.9); margin-top:8px;">掘って、焼いて、道具を鍛える2D鉱山クラフト · v0.1</p>
      </div>
      <div style="display:flex; flex-direction:column; gap:10px;">
        <button class="btn primary" id="btnNew">はじめから（大の世界）</button>
        <button class="btn" id="btnNewSmall">はじめから（小の世界）</button>
        <button class="btn" id="btnContinue" ${canContinue ? "" : "disabled style='opacity:0.45'"}>つづきから</button>
      </div>
    </div>
  `;

  renderHybridLogo(document.getElementById("titleLogoCanvas") as HTMLCanvasElement);
  const stopBg = startTitleBackground(document.getElementById("titleBgCanvas") as HTMLCanvasElement, () => timeMode);

  document.querySelectorAll<HTMLButtonElement>("#titleTimeBar button").forEach((btn) => {
    btn.addEventListener("click", () => {
      timeMode = btn.dataset.t as TitleTimeMode;
      document.querySelectorAll("#titleTimeBar button").forEach((b) => b.classList.toggle("active", b === btn));
    });
  });

  // 大の世界は作るのに数秒かかるので、先に「作っています」を画面に出してから始める
  const withLoading = (label: string, work: () => void) => {
    const el = document.createElement("div");
    el.className = "world-loading";
    el.textContent = label;
    app.appendChild(el);
    requestAnimationFrame(() => setTimeout(() => {
      work();
      el.remove();
    }, 30));
  };
  const startNew = (sizeId: WorldSizeId) =>
    withLoading("世界を作っています…", () => {
      stopBg();
      const { width, height } = WORLD_SIZES[sizeId];
      const world = generateWorld(Date.now() & 0xfffffff, width, height);
      saveWorld(world);
      startGame(world);
    });
  document.getElementById("btnNew")!.addEventListener("click", () => startNew("large"));
  document.getElementById("btnNewSmall")!.addEventListener("click", () => startNew("small"));

  document.getElementById("btnContinue")!.addEventListener("click", () =>
    withLoading("世界を読み込んでいます…", () => {
      const loaded = loadWorld();
      if (loaded) {
        stopBg();
        startGame(normalizeWorldState(loaded));
      } else {
        window.alert("このセーブは読み込めませんでした（世界の作り方が変わったか、データが壊れています）");
      }
    }),
  );
}

function startGame(rawState: WorldState, initialDebug?: Partial<DebugOptions>): void {
  const state = normalizeWorldState(rawState);

  app.innerHTML = `
    <canvas id="gameCanvas"></canvas>
    <div class="hud-top">
      <div class="hud-left">
        <div class="gauge-panel">
          <div class="gauge-row">
            <span class="gauge-label">HP</span>
            <div class="gauge-track"><div class="gauge-fill hp" id="barHp" style="width:100%"></div></div>
            <span class="gauge-val" id="valHp">100/100</span>
          </div>
          <div class="gauge-row">
            <span class="gauge-label">SP</span>
            <div class="gauge-track"><div class="gauge-fill sp" id="barSp" style="width:100%"></div></div>
            <span class="gauge-val" id="valSp">100/100</span>
          </div>
          <div class="gauge-row">
            <span class="gauge-label">MP</span>
            <div class="gauge-track"><div class="gauge-fill mp" id="barMp" style="width:100%"></div></div>
            <span class="gauge-val" id="valMp">60/60</span>
          </div>
        </div>
        <div class="dash-chip" id="dashChip"></div>
      </div>
      <div class="hud-box">
        <button class="sm-btn" id="btnWorkshop">工房 [F]</button>
        <button class="sm-btn" id="btnInventory">持ち物 [I]</button>
        <button class="sm-btn" id="btnDebug">デバッグ [F3]</button>
        <button class="sm-btn" id="btnSave">保存</button>
        <button class="sm-btn" id="btnTitle">タイトル</button>
      </div>
    </div>

    <div class="debug-panel" id="debugPanel"></div>

    <div class="hud-toast" id="hudToast"></div>

    <div class="hotbar-wrap">
      <div class="hotbar-label" id="hotbarLabel"></div>
      <div class="hotbar" id="hotbar"></div>
    </div>

    <div class="modal-bg" id="workshopModal">
      <div class="modal" id="workshopBody"></div>
    </div>
    <div class="modal-bg" id="inventoryModal">
      <div class="modal inv-modal" id="inventoryBody"></div>
    </div>
  `;

  const canvas = document.getElementById("gameCanvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  const barHp = document.getElementById("barHp") as HTMLDivElement;
  const valHp = document.getElementById("valHp")!;
  const barSp = document.getElementById("barSp") as HTMLDivElement;
  const valSp = document.getElementById("valSp")!;
  const barMp = document.getElementById("barMp") as HTMLDivElement;
  const valMp = document.getElementById("valMp")!;
  const dashChip = document.getElementById("dashChip") as HTMLDivElement;
  const hudToast = document.getElementById("hudToast") as HTMLDivElement;
  const hotbarEl = document.getElementById("hotbar") as HTMLDivElement;
  const hotbarLabelEl = document.getElementById("hotbarLabel") as HTMLDivElement;
  const btnWorkshop = document.getElementById("btnWorkshop") as HTMLButtonElement;
  const btnInventory = document.getElementById("btnInventory") as HTMLButtonElement;
  const btnDebug = document.getElementById("btnDebug") as HTMLButtonElement;
  const debugPanel = document.getElementById("debugPanel") as HTMLDivElement;
  const workshopModal = document.getElementById("workshopModal") as HTMLDivElement;
  const workshopBody = document.getElementById("workshopBody") as HTMLDivElement;
  const inventoryModal = document.getElementById("inventoryModal") as HTMLDivElement;
  const inventoryBody = document.getElementById("inventoryBody") as HTMLDivElement;

  const debugOpts: DebugOptions = {
    enabled: initialDebug?.enabled ?? false,
    fullbright: initialDebug?.fullbright ?? false,
    fastMine: initialDebug?.fastMine ?? false,
    flyMode: initialDebug?.flyMode ?? false,
  };

  let viewW = window.innerWidth;
  let viewH = window.innerHeight;
  let camX = Math.max(0, Math.min(state.width * BLOCK_PX - viewW, state.player.x + PHYSICS.PLAYER_W / 2 - viewW / 2));
  let camY = Math.max(0, Math.min(state.height * BLOCK_PX - viewH, state.player.y + PHYSICS.PLAYER_H / 2 - viewH / 2));
  let camLookAhead = 0;

  let pointerClientX = 0;
  let pointerClientY = 0;
  let pointerInside = false;
  let hoverTx = -1;
  let hoverTy = -1;
  let hoverInReach = false;
  /** 狙っている位置（ブロック単位の小数） */
  let aimX = 0;
  let aimY = 0;
  /** 掘り進みで次に掘るマス（1マス掘りのとき・ツルハシ以外のときは null） */
  let digPlan: DigPlan | null = null;
  /** 押しっぱなしの間、同じ角度の線を掘り続けるためのもの */
  let digLock: DigLine | null = null;
  let digHintShown = false;
  /** 掘り始めてからマウスを動かしたか（動かしたら、掘りかけのマスより新しい狙いを優先する） */
  let aimMoved = false;
  let aimMovedFromX = 0;
  let aimMovedFromY = 0;

  let leftMouseDown = false;
  let chopCooldown = 0;
  let lastHardWarnKey = "";
  let activeMining: { tx: number; ty: number; elapsed: number; duration: number } | null = null;
  let alive = true;
  let rafId = 0;

  // ホットバー状態（0..5）
  let selectedSlot = 0;
  let spareBlockRock: RockId =
    (state.inventory.blocks.sand ?? 0) > 0
      ? "sand"
      : (state.inventory.blocks.grass ?? 0) > 0
        ? "grass"
        : "sand";
  let preferredOreId: string | null = null;
  let preferredWoodId: TreeId | null = null;

  // パーティクル＆ダッシュ残像
  const particles: Particle[] = [];
  const afterimages: Afterimage[] = [];
  const MAX_PARTICLES = 240;

  // 自動フェード・トーストタイマー
  let toastTimer: number | null = null;
  function showToast(text: string, durationMs = 2400): void {
    if (!text) return;
    state.message = text;
    hudToast.textContent = text;
    hudToast.classList.add("visible");
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
    }
    toastTimer = window.setTimeout(() => {
      hudToast.classList.remove("visible");
      toastTimer = null;
    }, durationMs);
  }

  function isModalOpen(): boolean {
    return workshopModal.classList.contains("open") || inventoryModal.classList.contains("open");
  }

  function closeAllModals(): void {
    workshopModal.classList.remove("open");
    inventoryModal.classList.remove("open");
    btnWorkshop.classList.remove("active");
    btnInventory.classList.remove("active");
  }

  // パーティクル発生ヘルパ
  function pushParticle(p: Particle): void {
    if (particles.length >= MAX_PARTICLES) {
      particles.shift();
    }
    particles.push(p);
  }

  function spawnMotionParticles(x: number, y: number, color: string, baseVy: number, count: number): void {
    for (let i = 0; i < count; i++) {
      const life = 0.34 + Math.random() * 0.14;
      pushParticle({
        x: x + (Math.random() - 0.5) * 10,
        y: y + (Math.random() - 0.5) * 6,
        vx: (Math.random() - 0.5) * 55,
        vy: baseVy - Math.random() * 40,
        size: 2 + Math.floor(Math.random() * 2),
        color,
        life,
        maxLife: life,
      });
    }
  }

  function spawnDebrisParticles(
    x: number,
    y: number,
    colors: readonly string[],
    count: number,
    opts: { spreadX: number; spreadY: number; vxMax: number; vyMin: number; vyMax: number; sizeMin: number; sizeMax: number; lifeMin: number; lifeMax: number },
  ): void {
    for (let i = 0; i < count; i++) {
      const life = opts.lifeMin + Math.random() * (opts.lifeMax - opts.lifeMin);
      const size = opts.sizeMin + Math.floor(Math.random() * (opts.sizeMax - opts.sizeMin + 1));
      const color = colors[i % colors.length];
      pushParticle({
        x: x + (Math.random() - 0.5) * opts.spreadX,
        y: y + (Math.random() - 0.5) * opts.spreadY,
        vx: (Math.random() * 2 - 1) * opts.vxMax,
        vy: -(opts.vyMin + Math.random() * (opts.vyMax - opts.vyMin)),
        size,
        color,
        life,
        maxLife: life,
      });
    }
  }

  // ホットバー用スロット解決
  function resolveFavoriteOreId(): string {
    if (preferredOreId && (state.inventory.ores[preferredOreId] ?? 0) > 0) {
      return preferredOreId;
    }
    let bestId = "native_copper";
    let bestCount = 0;
    for (const [id, cnt] of Object.entries(state.inventory.ores)) {
      if (cnt > bestCount) {
        bestCount = cnt;
        bestId = id;
      }
    }
    return bestId;
  }

  function resolveFavoriteWoodId(): TreeId {
    if (preferredWoodId && (state.inventory.woods[preferredWoodId] ?? 0) > 0) {
      return preferredWoodId;
    }
    let bestId: TreeId = "oak";
    let bestCount = 0;
    for (const t of TREE_CATALOG) {
      const cnt = state.inventory.woods[t.id] ?? 0;
      if (cnt > bestCount) {
        bestCount = cnt;
        bestId = t.id;
      }
    }
    return bestId;
  }

  function getHotbarSlots(): HotbarSlot[] {
    return [
      { kind: "pickaxe" },
      { kind: "block", rock: "dirt" },
      { kind: "block", rock: "stone" },
      { kind: "block", rock: spareBlockRock },
      { kind: "ore", oreId: resolveFavoriteOreId() },
      { kind: "wood", treeId: resolveFavoriteWoodId() },
    ];
  }

  function getCurrentHotbarSlot(): HotbarSlot {
    return getHotbarSlots()[selectedSlot] ?? { kind: "pickaxe" };
  }

  function getSlotDisplayInfo(slot: HotbarSlot): { icon: string; badge: string; label: string; empty: boolean } {
    if (slot.kind === "pickaxe") {
      const pk = state.player.pickaxe;
      return {
        icon: getPickaxeIcon(pk.headMetal, pk.handleTree),
        badge: `硬${pk.axes.hardness}`,
        label: `${pk.nameJa}（硬さ${pk.axes.hardness} / リーチ${pk.reachBlocks.toFixed(1)}）`,
        empty: false,
      };
    }
    if (slot.kind === "block") {
      const cnt = state.inventory.blocks[slot.rock] ?? 0;
      const name = ROCK_BY_ID[slot.rock]?.nameJa ?? slot.rock;
      return {
        icon: getBlockIcon(slot.rock),
        badge: `${cnt}`,
        label: `${name}ブロック ×${cnt}`,
        empty: cnt <= 0,
      };
    }
    if (slot.kind === "ore") {
      const cnt = state.inventory.ores[slot.oreId] ?? 0;
      const name = ORE_BY_ID[slot.oreId]?.nameJa ?? slot.oreId;
      return {
        icon: getOreIcon(slot.oreId),
        badge: `${cnt}`,
        label: cnt > 0 ? `${name} ×${cnt}（[F]工房で精錬）` : `鉱石（未所持）`,
        empty: cnt <= 0,
      };
    }
    const cnt = state.inventory.woods[slot.treeId] ?? 0;
    const name = TREE_BY_ID[slot.treeId]?.nameJa ?? slot.treeId;
    return {
      icon: getWoodIcon(slot.treeId),
      badge: `${cnt}`,
      label: cnt > 0 ? `${name}材 ×${cnt}（[F]工房で柄に加工）` : `木材（未所持）`,
      empty: cnt <= 0,
    };
  }

  function renderHotbar(): void {
    const slots = getHotbarSlots();
    const curInfo = getSlotDisplayInfo(slots[selectedSlot]);
    hotbarLabelEl.textContent = curInfo.label;

    hotbarEl.innerHTML = slots
      .map((slot, idx) => {
        const info = getSlotDisplayInfo(slot);
        const cls = [
          "hb-slot",
          idx === selectedSlot ? "selected" : "",
          info.empty ? "empty" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return `
          <button type="button" class="${cls}" data-hb-idx="${idx}" title="${info.label}">
            <span class="hb-key">${idx + 1}</span>
            <img class="px-icon" src="${info.icon}" alt="${info.label}" />
            <span class="hb-badge">${info.badge}</span>
          </button>
        `;
      })
      .join("");

    hotbarEl.querySelectorAll<HTMLButtonElement>("[data-hb-idx]").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.stopPropagation());
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        selectSlot(Number(btn.dataset.hbIdx));
        btn.blur();
      });
    });
  }

  function selectSlot(idx: number): void {
    const clamped = ((idx % 6) + 6) % 6;
    if (selectedSlot !== clamped) {
      selectedSlot = clamped;
      clearMiningState();
    }
    renderHotbar();
  }

  const keys = new Set<string>();

  const resize = () => {
    viewW = window.innerWidth;
    viewH = window.innerHeight;
    canvas.width = viewW;
    canvas.height = viewH;
    ctx.imageSmoothingEnabled = false;
  };
  resize();

  function clearMiningState(): void {
    leftMouseDown = false;
    digLock = null;
    activeMining = null;
    chopCooldown = 0;
    lastHardWarnKey = "";
  }

  function updateGauges(): void {
    const p = state.player;
    const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
    const spPct = Math.max(0, Math.min(100, (p.sp / p.maxSp) * 100));
    const mpPct = Math.max(0, Math.min(100, (p.mp / p.maxMp) * 100));
    barHp.style.width = `${hpPct}%`;
    valHp.textContent = `${Math.ceil(p.hp)}/${p.maxHp}`;
    barSp.style.width = `${spPct}%`;
    barSp.classList.toggle("exhausted", p.exhausted);
    valSp.textContent = p.exhausted ? "息切れ" : `${Math.ceil(p.sp)}/${p.maxSp}`;
    barMp.style.width = `${mpPct}%`;
    valMp.textContent = `${Math.ceil(p.mp)}/${p.maxMp}`;

    // ダッシュ中・クールダウン中のみ小さなステータスチップを表示
    if (p.dashTime > 0) {
      dashChip.textContent = "⚡ ダッシュ";
      dashChip.classList.add("visible", "active");
    } else if (p.dashCd > 0.02) {
      dashChip.textContent = `⚡ 準備中 ${p.dashCd.toFixed(1)}s`;
      dashChip.classList.add("visible");
      dashChip.classList.remove("active");
    } else {
      dashChip.classList.remove("visible", "active");
    }
  }

  function updateHud(toastText?: string): void {
    updateGauges();
    renderHotbar();
    if (toastText) {
      showToast(toastText, 2400);
    }
  }

  function dispatch(action: WorldAction, silentToast = false): ActionResult {
    const res = applyAction(state, action);
    localTransport.sendAction(action);
    updateHud(silentToast ? undefined : res.message);
    return res;
  }

  function updateHoverFromPointer(): void {
    if (!pointerInside) {
      hoverTx = -1;
      hoverTy = -1;
      hoverInReach = false;
      digPlan = null;
      return;
    }
    const rect = canvas.getBoundingClientRect();
    aimX = (pointerClientX - rect.left + camX) / BLOCK_PX;
    aimY = (pointerClientY - rect.top + camY) / BLOCK_PX;
    hoverTx = Math.floor(aimX);
    hoverTy = Math.floor(aimY);
    const p = state.player;
    const pCx = (p.x + PHYSICS.PLAYER_W / 2) / BLOCK_PX;
    const pCy = (p.y + PHYSICS.PLAYER_H / 2) / BLOCK_PX;
    hoverInReach = Math.hypot(hoverTx + 0.5 - pCx, hoverTy + 0.5 - pCy) <= p.pickaxe.reachBlocks;

    if (!isDigForward()) {
      digPlan = null;
      return;
    }
    digPlan = planDig(state, aimX, aimY, hoverInReach, leftMouseDown ? digLock : null);
    digLock = leftMouseDown ? digPlan.line : null;
  }

  /** 掘り進みで掘るか（普段はこちら。E を押している間だけ、狙った1マスを掘る） */
  function isDigForward(): boolean {
    return getCurrentHotbarSlot().kind === "pickaxe" && !keys.has("KeyE");
  }

  function tileOverlapsPlayer(tx: number, ty: number): boolean {
    const p = state.player;
    const bx = tx * BLOCK_PX;
    const by = ty * BLOCK_PX;
    return p.x < bx + BLOCK_PX && p.x + PHYSICS.PLAYER_W > bx && p.y < by + BLOCK_PX && p.y + PHYSICS.PLAYER_H > by;
  }

  function findFirstStockedBlock(): RockId | null {
    const order: RockId[] = ["dirt", "stone", spareBlockRock, ...PLACEABLE_ROCKS];
    for (const r of order) {
      if ((state.inventory.blocks[r] ?? 0) > 0) return r;
    }
    return null;
  }

  function tryPlaceBlock(rock: RockId): void {
    if (hoverTx < 0 || hoverTx >= state.width || hoverTy < 0 || hoverTy >= state.height) return;
    const stock = state.inventory.blocks[rock] ?? 0;
    if (stock <= 0) {
      showToast(`${ROCK_BY_ID[rock]?.nameJa ?? rock}ブロックがありません`);
      return;
    }
    if (tileOverlapsPlayer(hoverTx, hoverTy)) {
      showToast("自分の位置には置けません");
      return;
    }
    const res = dispatch({ type: "place", tx: hoverTx, ty: hoverTy, rock });
    if (res.ok) {
      state.player.swingAnim = PHYSICS.SWING_DURATION;
      const cx = hoverTx * BLOCK_PX + BLOCK_PX / 2;
      const cy = hoverTy * BLOCK_PX + BLOCK_PX / 2;
      spawnDebrisParticles(cx, cy, getBlockDebrisColors(rock), 4, {
        spreadX: 12,
        spreadY: 12,
        vxMax: 42,
        vyMin: 25,
        vyMax: 60,
        sizeMin: 2,
        sizeMax: 3,
        lifeMin: 0.26,
        lifeMax: 0.38,
      });
    }
  }

  // ============================================================================
  // 工房モーダル [F]（かまど・金床）
  // ============================================================================

  // るつぼ（銅・錫の合金 → 型に流してツルハシの先端 → 柄と組み立て）
  let crucibleSn = FIRST_ALLOY_SN_PCT;
  let crucibleTiers = 1;
  /** 柄の木材の選択（工房を描き直しても保つ） */
  let selectedHandle: TreeId | null = null;

  function renderCrucibleHtml(hasWood: boolean): string {
    const firstTime = !(state.alloyLog && state.alloyLog.length > 0);
    if (firstTime) crucibleSn = FIRST_ALLOY_SN_PCT;
    const sn = crucibleSn;
    const cost = cuSnCost(sn, crucibleTiers);
    const haveCu = state.inventory.metals.copper ?? 0;
    const haveSn = state.inventory.metals.tin ?? 0;
    const perSet = cuSnCost(sn, 1);
    const maxTiersByMat = Math.min(
      MAX_TIER_T1,
      Math.floor(Math.min(perSet.copper > 0 ? haveCu / perSet.copper : 99, perSet.tin > 0 ? haveSn / perSet.tin : 99)),
    );
    const canCast = hasWood && haveCu >= cost.copper && haveSn >= cost.tin;
    const preview = cuSnPreviewDirections(sn);
    const top = preview.changes.slice(0, 3).map((c) => `${c.up ? "↑" : "↓"}${c.label}`).join(" ");
    const rest = preview.changes.slice(3).map((c) => `${c.up ? "↑" : "↓"}${c.label}`).join(" ");
    const traits = cuSnTraits(sn);
    const traitTag = traits.includes("resonance") ? ` <span class="tag">響き</span>` : "";
    const lockNote = firstTime
      ? `<div style="color:#a8d8ff; font-size:12px; margin:2px 0 4px;">最初の1回は Cu90:Sn10 で作る。次からは配合を動かせる。</div>`
      : "";
    const logRows = (state.alloyLog ?? [])
      .map((r) => `<li>${r.nameJa}（Cu${100 - r.snPct}:Sn${r.snPct}・${r.tiers}段）硬さ${r.axes.hardness} 粘り${r.axes.toughness}</li>`)
      .join("");
    return `
      <div class="inv-sec-title"><span>るつぼ（銅・錫の合金 → ツルハシ）</span></div>
      ${lockNote}
      <div class="row">
        <span class="row-main">配合：
          <button class="sm-btn" id="btnSnMinus" ${firstTime || sn <= 0 ? "disabled" : ""}>−</button>
          <b style="min-width:110px; display:inline-block; text-align:center;">Cu${100 - sn} : Sn${sn}</b>
          <button class="sm-btn" id="btnSnPlus" ${firstTime || sn >= 100 ? "disabled" : ""}>＋</button>
          <span style="color:#ffd57a;">${cuSnAlloyName(sn)}${traitTag}</span>
        </span>
      </div>
      <div class="row">
        <span class="row-main">品質の段：
          <button class="sm-btn" id="btnTierMinus" ${crucibleTiers <= 1 ? "disabled" : ""}>−</button>
          <b style="min-width:40px; display:inline-block; text-align:center;">${crucibleTiers}段</b>
          <button class="sm-btn" id="btnTierPlus" ${crucibleTiers >= MAX_TIER_T1 ? "disabled" : ""}>＋</button>
          <small style="color:#9aa4b2;">1段＝10本・石のかまどは${MAX_TIER_T1}段まで・今の材料で最大${Math.max(0, maxTiersByMat)}段</small>
        </span>
      </div>
      <div class="row"><span>銅：必要${cost.copper}／利用可能${haveCu}　錫：必要${cost.tin}／利用可能${haveSn}　木材：必要2</span></div>
      <div class="row"><span>${preview.baseNameJa}より ${top || "変化なし"}${rest ? ` <small style="color:#9aa4b2;">（ほか ${rest}）</small>` : ""}</span></div>
      <div class="row">
        <span class="row-main">
          <img class="px-icon" src="${getPickaxeIcon("bronze", (document.getElementById("craftWood") as HTMLSelectElement | null)?.value as TreeId ?? "oak")}" width="24" height="24" alt="合金のツルハシ" />
          <span>型に流してツルハシを作る（柄は上で選んだ木材）</span>
        </span>
        <button class="sm-btn" id="btnCast" ${canCast ? "" : "disabled"}>作る</button>
      </div>
      ${logRows ? `<div style="font-size:12px; color:#c9d3e0;">作った合金の記録<ul style="margin:2px 0 0 18px; padding:0;">${logRows}</ul></div>` : ""}
    `;
  }

  function bindCrucibleEvents(): void {
    const on = (id: string, fn: () => void) =>
      document.getElementById(id)?.addEventListener("click", () => {
        fn();
        renderWorkshop();
      });
    on("btnSnMinus", () => (crucibleSn = Math.max(0, crucibleSn - CU_SN_STEP)));
    on("btnSnPlus", () => (crucibleSn = Math.min(100, crucibleSn + CU_SN_STEP)));
    on("btnTierMinus", () => (crucibleTiers = Math.max(1, crucibleTiers - 1)));
    on("btnTierPlus", () => (crucibleTiers = Math.min(MAX_TIER_T1, crucibleTiers + 1)));
    on("btnCast", () => {
      const sel = document.getElementById("craftWood") as HTMLSelectElement | null;
      if (!sel) return;
      dispatch({ type: "cast_pickaxe", snPct: crucibleSn, tiers: crucibleTiers, handle: sel.value as TreeId });
    });
  }

  function renderWorkshop(): void {
    const coalCount = state.inventory.ores.coal ?? 0;
    const oreEntries = Object.entries(state.inventory.ores).filter(([, c]) => c > 0);
    const oreRows = oreEntries.length === 0
      ? `<p style="color:#9aa4b2; margin:6px 0;">手持ちの鉱石がありません。地下を掘って集めましょう。</p>`
      : oreEntries.map(([id, count]) => {
          const ore = ORE_BY_ID[id];
          const isCoal = id === "coal";
          const preview = getSmeltPreview(id, count, 1);
          const refine = getRefinePreview(id, count);
          const canSmelt = refine ? refine.amount > 0 : preview.canSmelt;
          const detail = isCoal
            ? "燃料素材（v0.11で消費実装予定）"
            : refine
              ? `→ ${refine.nameJa} ×${refine.amount}（${refine.per}個で1個）`
            : preview.canSmelt
              ? `→ ${preview.metalName} ×${preview.metalAmount}`
              : `（${preview.reason}）`;
          const detailCol = isCoal ? "#a8d8ff" : "#ffd57a";
          return `
            <div class="row">
              <span class="row-main">
                <img class="px-icon" src="${getOreIcon(id)}" width="24" height="24" alt="${ore?.nameJa ?? id}" />
                <span>${ore?.nameJa ?? id} ×${count} <small style="color:${detailCol};">${detail}</small></span>
              </span>
              ${isCoal ? "" : `<button class="sm-btn" data-smelt="${id}" ${canSmelt ? "" : "disabled"}>まとめて精錬</button>`}
            </div>
          `;
        }).join("");

    const woodOptions = TREE_CATALOG.filter((t) => (state.inventory.woods[t.id] ?? 0) >= 2);
    const woodSelect = woodOptions.length === 0
      ? `<span style="color:#9aa4b2;">木材が2本以上必要です</span>`
      : `<select id="craftWood" style="background:#11151d; color:#fff; border:1px solid #3c4659; padding:3px 6px; border-radius:4px;">
          ${woodOptions.map((t) => `<option value="${t.id}" ${t.id === selectedHandle ? "selected" : ""}>${t.nameJa}（所持${state.inventory.woods[t.id]} / ${t.handleRole}）</option>`).join("")}
         </select>`;

    const canCraftCopper = (state.inventory.metals.copper ?? 0) >= 6 && woodOptions.length > 0;
    const defaultCraftTree: TreeId = woodOptions[0]?.id ?? "oak";

    const metalChips = METAL_CATALOG.map((m) => {
      const cnt = state.inventory.metals[m.id] ?? 0;
      return `
        <div class="inv-item ${cnt === 0 ? "zero" : ""}">
          <img class="px-icon" src="${getMetalIcon(m.id)}" alt="${m.nameJa}" />
          <div class="inv-item-info">
            <div class="inv-item-top">
              <span class="inv-item-name">${m.nameJa}</span>
              <span class="inv-item-cnt">${cnt}</span>
            </div>
          </div>
        </div>
      `;
    }).join("");

    workshopBody.innerHTML = `
      <div class="modal-head">
        <h3>工房 — 石のかまど・金床 [F]</h3>
        <button class="sm-btn" id="btnCloseWorkshop">閉じる</button>
      </div>
      <div class="inv-sec-title">
        <span>石のかまど（T1：銅・錫の精錬）</span>
        <span class="fuel-badge ${coalCount > 0 ? "has-fuel" : ""}" title="v0.11で燃料消費・鋼製錬を実装予定">
          <img class="px-icon" src="${getOreIcon("coal")}" alt="石炭" />
          <span>石炭 ×${coalCount}（v0.11 燃料・鋼用）</span>
        </span>
      </div>
      ${oreRows}
      <div class="inv-sec-title"><span>金床（パーツ式ツルハシ作成）</span></div>
      <div class="row">
        <span>柄の木材：${woodSelect}</span>
      </div>
      <div class="row">
        <span class="row-main">
          <img class="px-icon" src="${getPickaxeIcon("copper", defaultCraftTree)}" width="24" height="24" alt="銅のツルハシ" />
          <span>銅のツルハシ（硬さ8）— 銅×6 ＋ 木材×2</span>
        </span>
        <button class="sm-btn" id="btnCraftCopper" ${canCraftCopper ? "" : "disabled"}>作成</button>
      </div>
      ${renderCrucibleHtml(woodOptions.length > 0)}
      <div class="inv-sec-title"><span>所持金属</span></div>
      <div class="inv-grid compact">${metalChips}</div>
    `;

    workshopBody.querySelectorAll<HTMLButtonElement>("[data-smelt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const oreId = btn.dataset.smelt!;
        dispatch({ type: "smelt", oreId, count: state.inventory.ores[oreId] ?? 0, furnaceTier: 1 });
        renderWorkshop();
      });
    });

    document.getElementById("btnCraftCopper")?.addEventListener("click", () => {
      const sel = document.getElementById("craftWood") as HTMLSelectElement | null;
      if (!sel) return;
      dispatch({ type: "craft_pickaxe", metal: "copper" as MetalId, handle: sel.value as TreeId });
      renderWorkshop();
    });

    const woodSel = document.getElementById("craftWood") as HTMLSelectElement | null;
    if (woodSel) {
      selectedHandle = woodSel.value as TreeId;
      woodSel.addEventListener("change", () => {
        selectedHandle = woodSel.value as TreeId;
      });
    }
    bindCrucibleEvents();

    document.getElementById("btnCloseWorkshop")!.addEventListener("click", () => {
      closeAllModals();
    });
  }

  // ============================================================================
  // インベントリモーダル [I]（全素材一覧＋スロット割当）
  // ============================================================================

  function renderInventory(): void {
    const pk = state.player.pickaxe;
    const handleTreeDef = TREE_BY_ID[pk.handleTree];

    // 1) 鉱石一覧（所持している全種）
    const ownedOres = Object.entries(state.inventory.ores)
      .filter(([, cnt]) => cnt > 0)
      .sort((a, b) => b[1] - a[1]);
    const favOre = resolveFavoriteOreId();
    const oreSectionHtml = ownedOres.length === 0
      ? `<p style="color:#9aa7bd; font-size:12px; margin:4px 0;">未所持 — 地下の岩脈を掘って鉱石を集めましょう。</p>`
      : `<div class="inv-grid">${ownedOres
          .map(([id, cnt]) => {
            const ore = ORE_BY_ID[id];
            const preview = getSmeltPreview(id, 1, 1);
            const refine = getRefinePreview(id, 1);
            const note =
              id === "coal"
                ? "燃料素材（v0.11で消費実装予定）"
                : refine
                  ? `精錬可 → ${refine.nameJa}（${refine.per}個で1個）`
                : preview.canSmelt
                  ? `T1精錬可 → ${preview.metalName}`
                  : ore?.metal
                    ? `炉T${ore.minFurnaceTier}以上が必要`
                    : "精錬不可（素材・標本）";
            const pinned = favOre === id;
            return `
              <button type="button" class="inv-item clickable ${pinned ? "pinned" : ""}" data-inv-ore="${id}" title="クリックでスロット5に表示">
                <img class="px-icon" src="${getOreIcon(id)}" alt="${ore?.nameJa ?? id}" />
                <div class="inv-item-info">
                  <div class="inv-item-top">
                    <span class="inv-item-name">${ore?.nameJa ?? id}</span>
                    <span class="inv-item-cnt">×${cnt}</span>
                  </div>
                  <span class="inv-item-sub">${note}</span>
                </div>
              </button>
            `;
          })
          .join("")}</div>`;

    // 2) 金属8種＆副産物
    const metalCardsHtml = METAL_CATALOG.map((m) => {
      const cnt = state.inventory.metals[m.id] ?? 0;
      return `
        <div class="inv-item ${cnt === 0 ? "zero" : ""}">
          <img class="px-icon" src="${getMetalIcon(m.id)}" alt="${m.nameJa}" />
          <div class="inv-item-info">
            <div class="inv-item-top">
              <span class="inv-item-name">${m.nameJa}</span>
              <span class="inv-item-cnt">${cnt}</span>
            </div>
            <span class="inv-item-sub">硬さ目安 ${m.axes.hardness}</span>
          </div>
        </div>
      `;
    }).join("");

    const ownedByproducts = Object.entries(state.inventory.byproducts).filter(([, cnt]) => cnt > 0);
    const byproductHtml = ownedByproducts.length > 0
      ? `<div class="byproduct-bar">
          <span>副産物：</span>
          ${ownedByproducts
            .map(([id, cnt]) => `<span class="bp-chip">${BYPRODUCT_NAME_BY_ID[id] ?? id} ×${cnt}</span>`)
            .join("")}
        </div>`
      : "";

    // 3) 木材（全7樹種）
    const favWood = resolveFavoriteWoodId();
    const woodCardsHtml = TREE_CATALOG.map((t) => {
      const cnt = state.inventory.woods[t.id] ?? 0;
      const pinned = cnt > 0 && favWood === t.id;
      return `
        <button type="button" class="inv-item clickable ${cnt === 0 ? "zero" : ""} ${pinned ? "pinned" : ""}" data-inv-wood="${t.id}" title="クリックでスロット6に表示">
          <img class="px-icon" src="${getWoodIcon(t.id)}" alt="${t.nameJa}" />
          <div class="inv-item-info">
            <div class="inv-item-top">
              <span class="inv-item-name">${t.nameJa}</span>
              <span class="inv-item-cnt">${cnt}</span>
            </div>
            <span class="inv-item-sub">${t.handleRole}</span>
          </div>
        </button>
      `;
    }).join("");

    // 4) ブロック（所持中＋基本4種を常に表示、土/石は2・3枠を選択、その他は4枠へセット）
    const blockList = PLACEABLE_ROCKS.filter(
      (r) => r === "dirt" || r === "stone" || r === "grass" || r === "sand" || (state.inventory.blocks[r] ?? 0) > 0,
    );
    const blockCardsHtml = blockList
      .map((rock) => {
        const def = ROCK_BY_ID[rock];
        const cnt = state.inventory.blocks[rock] ?? 0;
        const isFixedDirt = rock === "dirt";
        const isFixedStone = rock === "stone";
        const pinned = !isFixedDirt && !isFixedStone && spareBlockRock === rock;
        const subText = isFixedDirt
          ? "スロット2（固定）"
          : isFixedStone
            ? "スロット3（固定）"
            : pinned
              ? "スロット4割当中"
              : "クリックで4枠へ";
        const titleText = isFixedDirt
          ? "クリックでスロット2を選択"
          : isFixedStone
            ? "クリックでスロット3を選択"
            : "クリックでホットバースロット4にセット";
        return `
          <button type="button" class="inv-item clickable ${cnt === 0 ? "zero" : ""} ${pinned ? "pinned" : ""}" data-inv-block="${rock}" title="${titleText}">
            <img class="px-icon" src="${getBlockIcon(rock)}" alt="${def.nameJa}" />
            <div class="inv-item-info">
              <div class="inv-item-top">
                <span class="inv-item-name">${def.nameJa}</span>
                <span class="inv-item-cnt">${cnt}</span>
              </div>
              <span class="inv-item-sub">${subText}</span>
            </div>
          </button>
        `;
      })
      .join("");

    inventoryBody.innerHTML = `
      <div class="modal-head">
        <h3>持ち物・素材一覧 [I]</h3>
        <button class="sm-btn" id="btnCloseInventory">閉じる</button>
      </div>

      <div class="inv-sec-title"><span>装備中ツール</span></div>
      <div class="equip-card">
        <div class="equip-icon-box">
          <img class="px-icon" src="${getPickaxeIcon(pk.headMetal, pk.handleTree)}" alt="${pk.nameJa}" />
        </div>
        <div class="equip-meta">
          <strong style="font-size:14px; color:#fff4d6;">${pk.nameJa}</strong>
          <div class="equip-stats">
            <span class="stat-pill">硬さ ${pk.axes.hardness}</span>
            <span class="stat-pill">リーチ ${pk.reachBlocks.toFixed(1)}</span>
            <span class="stat-pill">耐久 ${pk.durability}</span>
            ${handleTreeDef ? `<span class="stat-pill">柄：${handleTreeDef.nameJa}（${handleTreeDef.handleRole}）</span>` : ""}
          </div>
        </div>
      </div>

      <div class="inv-sec-title">
        <span>鉱石（所持 ${ownedOres.length}種）</span>
        <small>クリックでスロット5に表示</small>
      </div>
      ${oreSectionHtml}

      <div class="inv-sec-title"><span>金属＆副産物（全8金属）</span></div>
      <div class="inv-grid compact">${metalCardsHtml}</div>
      ${byproductHtml}

      <div class="inv-sec-title">
        <span>木材（全7樹種）</span>
        <small>所持中の木材をクリックでスロット6に表示</small>
      </div>
      <div class="inv-grid">${woodCardsHtml}</div>

      <div class="inv-sec-title">
        <span>ブロック</span>
        <small>クリックでホットバー選択／スロット4へセット</small>
      </div>
      <div class="inv-grid compact">${blockCardsHtml}</div>

      <div class="inv-controls-ref">
        A/D 移動(2連打走り) · Space 跳ぶ · Shift/K ダッシュ · 1-6 ホットバー · F 工房 · I 持ち物
      </div>
    `;

    inventoryBody.querySelectorAll<HTMLButtonElement>("[data-inv-ore]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const oreId = btn.dataset.invOre!;
        preferredOreId = oreId;
        selectSlot(4);
        renderInventory();
        showToast(`スロット5に ${ORE_BY_ID[oreId]?.nameJa ?? oreId} を表示しました`);
      });
    });

    inventoryBody.querySelectorAll<HTMLButtonElement>("[data-inv-wood]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const treeId = btn.dataset.invWood as TreeId;
        const name = TREE_BY_ID[treeId]?.nameJa ?? treeId;
        if ((state.inventory.woods[treeId] ?? 0) <= 0) {
          showToast(`${name}材はまだ所持していません`);
          return;
        }
        preferredWoodId = treeId;
        selectSlot(5);
        renderInventory();
        showToast(`スロット6に ${name}材 を表示しました`);
      });
    });

    inventoryBody.querySelectorAll<HTMLButtonElement>("[data-inv-block]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const rock = btn.dataset.invBlock as RockId;
        const name = ROCK_BY_ID[rock]?.nameJa ?? rock;
        if (rock === "dirt") {
          selectSlot(1);
          renderInventory();
          showToast(`スロット2（${name}）を選択しました`);
          return;
        }
        if (rock === "stone") {
          selectSlot(2);
          renderInventory();
          showToast(`スロット3（${name}）を選択しました`);
          return;
        }
        spareBlockRock = rock;
        selectSlot(3);
        renderInventory();
        showToast(`スロット4に ${name}ブロック をセットしました`);
      });
    });

    document.getElementById("btnCloseInventory")!.addEventListener("click", () => {
      closeAllModals();
    });
  }

  const toggleWorkshop = () => {
    clearMiningState();
    resetTransientInputs();
    if (workshopModal.classList.contains("open")) {
      closeAllModals();
    } else {
      closeAllModals();
      renderWorkshop();
      workshopModal.classList.add("open");
      btnWorkshop.classList.add("active");
    }
  };

  const toggleInventory = () => {
    clearMiningState();
    resetTransientInputs();
    if (inventoryModal.classList.contains("open")) {
      closeAllModals();
    } else {
      closeAllModals();
      renderInventory();
      inventoryModal.classList.add("open");
      btnInventory.classList.add("active");
    }
  };

  // ============================================================================
  // 動作確認用デバッグモード（F3 / 右上ボタン・非モーダル）
  // ============================================================================

  function snapCameraToPlayer(): void {
    const p = state.player;
    camLookAhead = 0;
    camX = Math.max(0, Math.min(state.width * BLOCK_PX - viewW, p.x + PHYSICS.PLAYER_W / 2 - viewW / 2));
    camY = Math.max(0, Math.min(state.height * BLOCK_PX - viewH, p.y + PHYSICS.PLAYER_H / 2 - viewH / 2));
  }

  function findSurfaceGroundY(tx: number): number {
    const cx = Math.max(1, Math.min(state.width - 2, tx));
    for (let ty = 0; ty < state.height; ty++) {
      if (state.tiles.at(ty * state.width + cx).rock !== "air") return ty;
    }
    return state.surfaceY[cx] ?? state.baseSurfaceY;
  }

  /** 裂け目・洞窟の口・川で地面が抜けていない列か（左右1列も見る） */
  function isGroundIntact(tx: number): boolean {
    for (let x = tx - 1; x <= tx + 1; x++) {
      if (Math.abs(findSurfaceGroundY(x) - (state.surfaceY[x] ?? state.baseSurfaceY)) > 1) return false;
    }
    return true;
  }

  function findSafeSurfaceFloorY(tx: number): number {
    return Math.min(findSurfaceGroundY(tx - 1), findSurfaceGroundY(tx), findSurfaceGroundY(tx + 1));
  }

  function isPlayerOverlappingSolid(): boolean {
    const p = state.player;
    const minTx = Math.floor((p.x + 0.5) / BLOCK_PX);
    const maxTx = Math.floor((p.x + PHYSICS.PLAYER_W - 0.5) / BLOCK_PX);
    const minTy = Math.floor((p.y + 0.5) / BLOCK_PX);
    const maxTy = Math.floor((p.y + PHYSICS.PLAYER_H - 0.5) / BLOCK_PX);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (tx < 0 || tx >= state.width || ty < 0 || ty >= state.height) return true;
        if (state.tiles.at(ty * state.width + tx).rock !== "air") return true;
      }
    }
    return false;
  }

  function ensurePlayerSafeAfterFlyOff(): void {
    const p = state.player;
    p.vx = 0;
    p.vy = 0;
    if (!isPlayerOverlappingSolid()) return;
    const centerTx = Math.max(2, Math.min(state.width - 3, Math.floor((p.x + PHYSICS.PLAYER_W / 2) / BLOCK_PX)));
    const centerTy = Math.max(4, Math.min(state.height - 2, Math.floor((p.y + PHYSICS.PLAYER_H) / BLOCK_PX)));
    // 近傍の安全な空洞（3×4空気）を探索し、見つからなければ同列の安全地表へ戻す
    for (let r = 1; r <= 10; r++) {
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
          const candTx = centerTx + dx;
          const candFloor = centerTy + dy;
          if (isAreaAir(candTx - 1, candTx + 1, candFloor - 3, candFloor - 1)) {
            p.x = candTx * BLOCK_PX + (BLOCK_PX - PHYSICS.PLAYER_W) / 2;
            p.y = candFloor * BLOCK_PX - PHYSICS.PLAYER_H - 0.5;
            snapCameraToPlayer();
            return;
          }
        }
      }
    }
    const safeFloor = findSafeSurfaceFloorY(centerTx);
    p.x = centerTx * BLOCK_PX + (BLOCK_PX - PHYSICS.PLAYER_W) / 2;
    p.y = safeFloor * BLOCK_PX - PHYSICS.PLAYER_H - 0.5;
    snapCameraToPlayer();
  }

  function teleportPlayerToTile(tx: number, standFloorTy: number, label: string): void {
    const clampedTx = Math.max(2, Math.min(state.width - 3, tx));
    const clampedTy = Math.max(4, Math.min(state.height - 2, standFloorTy));
    const p = state.player;
    p.x = clampedTx * BLOCK_PX + (BLOCK_PX - PHYSICS.PLAYER_W) / 2;
    p.y = clampedTy * BLOCK_PX - PHYSICS.PLAYER_H - 0.5;
    p.vx = 0;
    p.vy = 0;
    p.dashTime = 0;
    clearMiningState();
    snapCameraToPlayer();
    updateDebugDiagnostics();
    showToast(`ワープ: ${label}`);
  }

  function isAreaAir(minTx: number, maxTx: number, minTy: number, maxTy: number): boolean {
    if (minTx < 1 || maxTx >= state.width - 1 || minTy < 1 || maxTy >= state.height - 2) return false;
    for (let ty = minTy; ty <= maxTy; ty++) {
      const rowOff = ty * state.width;
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (state.tiles.at(rowOff + tx).rock !== "air") return false;
      }
    }
    return true;
  }

  function warpToUndergroundBand(minDepth: number, maxDepth: number, fallbackDepth: number, label: string): void {
    const centerTx = Math.round((state.furnaceTx + state.anvilTx) / 2);
    let best: { tx: number; floorTy: number; score: number } | null = null;

    // 1) 既存の自然な空洞（3×4以上の空気＋床あり）を優先探索（町から600マス以内）
    for (let tx = Math.max(4, centerTx - 600); tx < Math.min(state.width - 4, centerTx + 600); tx++) {
      const sy = state.surfaceY[tx] ?? state.baseSurfaceY;
      const yStart = Math.max(4, sy + minDepth);
      const yEnd = Math.min(state.height - 3, sy + maxDepth);
      for (let floorTy = yStart; floorTy <= yEnd; floorTy++) {
        if (state.tiles.at(floorTy * state.width + tx).rock === "air") continue;
        if (!isAreaAir(tx - 1, tx + 1, floorTy - 4, floorTy - 1)) continue;
        const depth = floorTy - sy;
        const score = Math.abs(tx - centerTx) + Math.abs(depth - fallbackDepth) * 2;
        if (!best || score < best.score) {
          best = { tx, floorTy, score };
        }
      }
    }

    if (best) {
      teleportPlayerToTile(best.tx, best.floorTy, label);
      return;
    }

    // 2) 空洞がない場合は3×4空間を確保（床を残して安全着地）または飛行ONで埋まり防止
    const tx = Math.max(4, Math.min(state.width - 5, centerTx));
    const sy = state.surfaceY[tx] ?? state.baseSurfaceY;
    const floorTy = Math.max(sy + 8, Math.min(state.height - 3, sy + fallbackDepth));

    if (!isAreaAir(tx - 1, tx + 1, floorTy - 4, floorTy - 1)) {
      for (let ty = floorTy - 4; ty <= floorTy - 1; ty++) {
        for (let cx = tx - 1; cx <= tx + 1; cx++) {
          const tile = state.tiles.at(ty * state.width + cx);
          tile.rock = "air";
          tile.oreId = undefined;
          tile.water = undefined;
        }
      }
      if (state.tiles.at(floorTy * state.width + tx).rock === "air") {
        debugOpts.flyMode = true;
        syncDebugPanelUI();
      }
    }
    teleportPlayerToTile(tx, floorTy, label);
  }

  function warpToPreset(target: string): void {
    const townTx = Math.round((state.furnaceTx + state.anvilTx) / 2);

    switch (target) {
      case "outcrop": {
        // 押すたびに、右どなりの露頭へ
        const outcrops = state.genInfo?.outcrops ?? [];
        if (outcrops.length === 0) {
          showToast("この世界には露頭がない");
          break;
        }
        const here = state.player.x / BLOCK_PX;
        const pickTx = outcrops.find((x) => x > here + 6) ?? outcrops[0];
        teleportPlayerToTile(pickTx, findSafeSurfaceFloorY(pickTx), "露頭");
        break;
      }
      case "wetland": {
        const cols: number[] = [];
        for (let tx = 4; tx < state.width - 4; tx++) {
          if (state.biomes[tx] === "wetland") cols.push(tx);
        }
        let pickTx = cols.length > 0 ? cols[Math.floor(cols.length * 0.5)] : 10;
        // 水没しておらず、裂け目などで地面が抜けていない足場を優先
        const dryCols = cols.filter((tx) => {
          if (!isGroundIntact(tx)) return false;
          const gy = findSurfaceGroundY(tx);
          return gy > 1 && (state.tiles.at((gy - 1) * state.width + tx).water ?? 0) < 0.25;
        });
        if (dryCols.length > 0) {
          pickTx = dryCols[Math.floor(dryCols.length * 0.5)];
        }
        teleportPlayerToTile(pickTx, findSafeSurfaceFloorY(pickTx), "湿地");
        break;
      }

      case "river": {
        // riverbank 内の川の水を優先探索し、安全に入れる水際へワープ
        const findWaterCols = (onlyRiverbank: boolean): number[] => {
          const res: number[] = [];
          for (let tx = 4; tx < state.width - 4; tx++) {
            if (onlyRiverbank && state.biomes[tx] !== "riverbank") continue;
            const sy = state.surfaceY[tx] ?? state.baseSurfaceY;
            const maxCheckY = Math.min(state.height - 2, sy + 8);
            for (let ty = Math.max(1, sy - 4); ty <= maxCheckY; ty++) {
              const t = state.tiles.at(ty * state.width + tx);
              if (t.rock === "air" && (t.water ?? 0) >= 0.25) {
                res.push(tx);
                break;
              }
            }
          }
          return res;
        };
        const riverWaterCols = findWaterCols(true);
        const waterCols = riverWaterCols.length > 0 ? riverWaterCols : findWaterCols(false);
        if (waterCols.length > 0) {
          const rightEdge = waterCols[waterCols.length - 1];
          const shoreTx = Math.min(state.width - 4, rightEdge + 1);
          teleportPlayerToTile(shoreTx, findSafeSurfaceFloorY(shoreTx), "川（水際）");
        } else {
          const riverCols: number[] = [];
          for (let tx = 4; tx < state.width - 4; tx++) {
            if (state.biomes[tx] === "riverbank") riverCols.push(tx);
          }
          const pickTx = riverCols.length > 0 ? riverCols[Math.floor(riverCols.length * 0.5)] : Math.floor(state.width * 0.26);
          teleportPlayerToTile(pickTx, findSafeSurfaceFloorY(pickTx), "川辺");
        }
        break;
      }

      case "town": {
        teleportPlayerToTile(townTx, findSafeSurfaceFloorY(townTx), "町");
        break;
      }

      case "cave": {
        let mouthTx = Math.min(state.width - 6, state.anvilTx + 5);
        if (state.starterCaveMouthTx !== undefined) {
          // 入口の足場（洞窟の手前）に降ろす
          const m = state.starterCaveMouthTx;
          const back = -(state.starterCaveDir ?? (m > state.anvilTx ? 1 : -1));
          mouthTx = Math.max(2, Math.min(state.width - 3, m + back * 2));
        } else {
          for (let tx = state.anvilTx + 1; tx < Math.min(state.width - 5, state.anvilTx + 28); tx++) {
            const sy = state.surfaceY[tx] ?? state.baseSurfaceY;
            if (state.tiles.at(sy * state.width + tx).rock === "air") {
              mouthTx = Math.max(2, tx - 1);
              break;
            }
          }
        }
        teleportPlayerToTile(mouthTx, findSafeSurfaceFloorY(mouthTx), "序盤洞窟入口");
        break;
      }

      case "forest": {
        const cols: number[] = [];
        for (let tx = 4; tx < state.width - 4; tx++) {
          if (state.biomes[tx] === "temperate_forest") cols.push(tx);
        }
        const dryCols = cols.filter((tx) => {
          if (!isGroundIntact(tx)) return false;
          const gy = findSurfaceGroundY(tx);
          return gy > 1 && (state.tiles.at((gy - 1) * state.width + tx).water ?? 0) < 0.25;
        });
        const pool = dryCols.length > 0 ? dryCols : cols;
        const pickTx = pool.length > 0 ? pool[Math.floor(pool.length * 0.5)] : Math.floor(state.width * 0.72);
        teleportPlayerToTile(pickTx, findSafeSurfaceFloorY(pickTx), "森林");
        break;
      }

      case "highland": {
        const cols: number[] = [];
        for (let tx = 4; tx < state.width - 6; tx++) {
          if (state.biomes[tx] === "highland") cols.push(tx);
        }
        let pickTx = cols.length > 0 ? cols[Math.floor(cols.length * 0.55)] : state.width - 14;
        if (cols.length > 0) {
          let highestY = Infinity;
          for (const tx of cols) {
            const sy = state.surfaceY[tx] ?? state.baseSurfaceY;
            if (sy < highestY) {
              highestY = sy;
              pickTx = tx;
            }
          }
        }
        teleportPlayerToTile(pickTx, findSafeSurfaceFloorY(pickTx), "高台");
        break;
      }

      case "mid": {
        if (state.height >= 600) {
          warpToUndergroundBand(260, 360, 310, "中層");
        } else if (state.height >= 160) {
          warpToUndergroundBand(32, 60, 46, "中層");
        } else {
          const deepWorld = state.height >= 120;
          warpToUndergroundBand(deepWorld ? 28 : 18, deepWorld ? 52 : 32, deepWorld ? 38 : 24, "中層");
        }
        break;
      }

      case "deep": {
        if (state.height >= 600) {
          warpToUndergroundBand(560, 820, 700, "深層");
        } else if (state.height >= 160) {
          warpToUndergroundBand(68, 108, 86, "深層");
        } else {
          const deepWorld = state.height >= 120;
          warpToUndergroundBand(deepWorld ? 60 : 38, deepWorld ? 90 : 56, deepWorld ? 74 : 46, "深層");
        }
        break;
      }
    }
  }

  function giveDebugMaterials(): void {
    const grantOres: readonly [string, number][] = [
      ["native_copper", 30],
      ["malachite", 30],
      ["cassiterite", 20],
      ["coal", 30],
    ];
    for (const [id, amt] of grantOres) {
      state.inventory.ores[id] = (state.inventory.ores[id] ?? 0) + amt;
      if (!state.discoveredOres.includes(id)) state.discoveredOres.push(id);
    }
    for (const m of METAL_CATALOG) {
      state.inventory.metals[m.id] = (state.inventory.metals[m.id] ?? 0) + 20;
    }
    for (const t of TREE_CATALOG) {
      state.inventory.woods[t.id] = (state.inventory.woods[t.id] ?? 0) + 20;
      if (!state.discoveredTrees.includes(t.id)) state.discoveredTrees.push(t.id);
    }
    const grantBlocks: readonly [RockId, number][] = [
      ["dirt", 50],
      ["stone", 50],
      ["sand", 30],
      ["grass", 30],
      ["sedimentary", 30],
      ["hydrothermal", 20],
    ];
    for (const [rock, amt] of grantBlocks) {
      state.inventory.blocks[rock] = (state.inventory.blocks[rock] ?? 0) + amt;
    }
    if (workshopModal.classList.contains("open")) renderWorkshop();
    if (inventoryModal.classList.contains("open")) renderInventory();
    updateHud("テスト用素材を一括支給しました");
  }

  function equipDebugCopperPickaxe(): void {
    const mDef = METAL_BY_ID.copper;
    const tDef = TREE_BY_ID[state.player.pickaxe.handleTree] ?? TREE_BY_ID.oak;
    state.player.pickaxe = {
      nameJa: `${mDef.nameJa}のツルハシ（${tDef.nameJa}柄）`,
      headMetal: "copper",
      handleTree: tDef.id,
      axes: { ...mDef.axes },
      reachBlocks: PHYSICS.BASE_REACH_TILES + tDef.reachBonusBlocks,
      durability: Math.round(120 * tDef.durabilityMul),
    };
    activeMining = null;
    if (workshopModal.classList.contains("open")) renderWorkshop();
    if (inventoryModal.classList.contains("open")) renderInventory();
    updateHud(`${state.player.pickaxe.nameJa}（硬さ${mDef.axes.hardness}）を装備しました`);
  }

  let dbgDiagEl: HTMLDivElement | null = null;
  let dbgFps = 60;
  let dbgFrameCount = 0;
  let dbgFpsAcc = 0;
  let dbgDiagAcc = 0;

  function updateDebugDiagnostics(): void {
    if (!debugOpts.enabled || !dbgDiagEl) return;

    const tiles = state.tiles;
    let stoneCount = 0;
    let oreCount = 0;
    let coalCount = 0;
    // 大の世界は全マスを数えると重いので、主人公のまわりだけを数える
    const big = state.width > 1000;
    const px0 = Math.floor(state.player.x / BLOCK_PX);
    const py0 = Math.floor(state.player.y / BLOCK_PX);
    const cx0 = big ? Math.max(0, px0 - 160) : 0;
    const cx1 = big ? Math.min(state.width, px0 + 160) : state.width;
    const cy0 = big ? Math.max(0, py0 - 84) : 0;
    const cy1 = big ? Math.min(state.height, py0 + 84) : state.height;
    for (let ty = cy0; ty < cy1; ty++) for (let tx = cx0; tx < cx1; tx++) {
      const i = ty * state.width + tx;
      const t = tiles.at(i);
      if (
        t.rock === "stone" ||
        t.rock === "sedimentary" ||
        t.rock === "hydrothermal" ||
        t.rock === "plutonic"
      ) {
        stoneCount++;
      }
      if (t.oreId) {
        oreCount++;
        if (t.oreId === "coal") coalCount++;
      }
    }
    const orePct = stoneCount > 0 ? (oreCount / stoneCount) * 100 : 0;

    const p = state.player;
    const pTx = Math.max(0, Math.min(state.width - 1, Math.floor((p.x + PHYSICS.PLAYER_W / 2) / BLOCK_PX)));
    const pTy = Math.max(0, Math.min(state.height - 1, Math.floor((p.y + PHYSICS.PLAYER_H / 2) / BLOCK_PX)));
    const surfY = state.surfaceY[pTx] ?? state.baseSurfaceY;
    const depth = pTy - surfY;
    const biomeId = state.biomes[pTx];
    const biomeJa = biomeId ? (BIOME_LABEL_JA[biomeId] ?? biomeId) : "-";

    let cursorInfo = "—";
    if (hoverTx >= 0 && hoverTx < state.width && hoverTy >= 0 && hoverTy < state.height) {
      const ct = tiles.at(hoverTy * state.width + hoverTx);
      const rockJa = ROCK_BY_ID[ct.rock]?.nameJa ?? ct.rock;
      const oreJa = ct.oreId ? (ORE_BY_ID[ct.oreId]?.nameJa ?? ct.oreId) : "なし";
      const waterVal = ct.water !== undefined && ct.water >= 0.005 ? ct.water.toFixed(2) : "0";
      cursorInfo = `${rockJa} / ${oreJa} / 水${waterVal}`;
    }

    dbgDiagEl.innerHTML = `
      <div>ワールド: ${state.width}×${state.height} · FPS: ${Math.round(dbgFps)}</div>
      <div>石対鉱石: ${orePct.toFixed(2)}% (石炭${coalCount}個)</div>
      <div>位置: (${pTx}, ${pTy}) 深さ${depth} [${biomeJa}] · 水中: ${p.inWater ? "YES" : "NO"}</div>
      <div>カーソル: ${cursorInfo}</div>
    `;
  }

  function syncDebugPanelUI(): void {
    btnDebug.classList.toggle("active", debugOpts.enabled);
    debugPanel.classList.toggle("open", debugOpts.enabled);
    debugPanel.querySelectorAll<HTMLButtonElement>("[data-dbg-toggle]").forEach((btn) => {
      const key = btn.dataset.dbgToggle as "fullbright" | "fastMine" | "flyMode";
      const on = debugOpts[key];
      btn.classList.toggle("on", on);
      const pill = btn.querySelector(".dbg-pill");
      if (pill) pill.textContent = on ? "ON" : "OFF";
    });
    if (debugOpts.enabled) {
      updateDebugDiagnostics();
    }
  }

  function initDebugPanel(): void {
    debugPanel.innerHTML = `
      <div class="dbg-head">
        <strong>デバッグモード [F3]</strong>
        <button type="button" class="dbg-btn" id="btnDbgClose" style="padding:2px 7px;">閉じる</button>
      </div>
      <div>
        <div class="dbg-sec">トグル</div>
        <div class="dbg-toggles">
          <button type="button" class="dbg-toggle" data-dbg-toggle="fullbright">
            <span>全灯 (暗闇OFF)</span><span class="dbg-pill">OFF</span>
          </button>
          <button type="button" class="dbg-toggle" data-dbg-toggle="fastMine">
            <span>高速採掘 (1撃・硬さ無視)</span><span class="dbg-pill">OFF</span>
          </button>
          <button type="button" class="dbg-toggle" data-dbg-toggle="flyMode">
            <span>自由飛行 (WASD/矢印)</span><span class="dbg-pill">OFF</span>
          </button>
        </div>
      </div>
      <div>
        <div class="dbg-sec">ワンクリックワープ</div>
        <div class="dbg-grid-4">
          <button type="button" class="dbg-btn" data-dbg-warp="wetland">湿地</button>
          <button type="button" class="dbg-btn" data-dbg-warp="river">川(水)</button>
          <button type="button" class="dbg-btn" data-dbg-warp="town">町</button>
          <button type="button" class="dbg-btn" data-dbg-warp="cave">序盤洞窟</button>
          <button type="button" class="dbg-btn" data-dbg-warp="forest">森林</button>
          <button type="button" class="dbg-btn" data-dbg-warp="highland">高台</button>
          <button type="button" class="dbg-btn" data-dbg-warp="outcrop">露頭</button>
          <button type="button" class="dbg-btn" data-dbg-warp="mid">中層</button>
          <button type="button" class="dbg-btn" data-dbg-warp="deep">深層</button>
        </div>
      </div>
      <div>
        <div class="dbg-sec">テスト操作</div>
        <div class="dbg-grid-3">
          <button type="button" class="dbg-btn accent" id="btnDbgGrant">素材支給</button>
          <button type="button" class="dbg-btn accent" id="btnDbgCopper">銅ツルハシ装備</button>
          <button type="button" class="dbg-btn" id="btnDbgRegen">新ワールド生成</button>
        </div>
      </div>
      <div>
        <div class="dbg-sec">移動の調整（このブラウザに保存）</div>
        <div class="dbg-tune" id="dbgTune">
          ${TUNE_DEFS.map(
            (d) => `<label><span class="row"><span>${d.label}</span><span class="val" data-tune-val="${d.key}"></span></span>
            <input type="range" min="${d.min}" max="${d.max}" step="${d.step}" data-tune="${d.key}" /></label>`,
          ).join("")}
        </div>
        <div class="dbg-grid-3" style="margin-top:4px;">
          <button type="button" class="dbg-btn" id="btnTuneCopy">値をコピー</button>
          <button type="button" class="dbg-btn" id="btnTuneReset">元に戻す</button>
        </div>
      </div>
      <div>
        <div class="dbg-sec">ライブ診断</div>
        <div class="dbg-diag" id="dbgDiag"></div>
      </div>
    `;

    dbgDiagEl = document.getElementById("dbgDiag") as HTMLDivElement;

    // パネル操作がゲーム側のマウス採掘・キーボード入力を奪わないよう制御
    debugPanel.addEventListener("mousedown", (e) => e.stopPropagation());
    debugPanel.querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
      btn.addEventListener("mousedown", (e) => e.stopPropagation());
    });

    document.getElementById("btnDbgClose")!.addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      toggleDebug();
    });

    debugPanel.querySelectorAll<HTMLButtonElement>("[data-dbg-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        btn.blur();
        const key = btn.dataset.dbgToggle as "fullbright" | "fastMine" | "flyMode";
        debugOpts[key] = !debugOpts[key];
        if (key === "fastMine") {
          activeMining = null;
          lastHardWarnKey = "";
        } else if (key === "flyMode" && !debugOpts.flyMode) {
          ensurePlayerSafeAfterFlyOff();
        }
        syncDebugPanelUI();
      });
    });

    debugPanel.querySelectorAll<HTMLButtonElement>("[data-dbg-warp]").forEach((btn) => {
      btn.addEventListener("click", () => {
        btn.blur();
        warpToPreset(btn.dataset.dbgWarp!);
      });
    });

    document.getElementById("btnDbgGrant")!.addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      giveDebugMaterials();
    });

    document.getElementById("btnDbgCopper")!.addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      equipDebugCopperPickaxe();
    });

    document.getElementById("btnDbgRegen")!.addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      const newSeed = ((Date.now() ^ Math.floor(Math.random() * 0xfffffff)) >>> 0) & 0xfffffff;
      const newWorld = generateWorld(newSeed, state.width, state.height);
      saveWorld(newWorld);
      cleanup();
      startGame(newWorld, { ...debugOpts });
    });

    // 移動の調整スライダー
    const syncTune = () => {
      for (const d of TUNE_DEFS) {
        const v = PHYSICS[d.key] as number;
        const input = debugPanel.querySelector<HTMLInputElement>(`[data-tune="${d.key}"]`);
        if (input) input.value = String(v);
        const label = debugPanel.querySelector<HTMLElement>(`[data-tune-val="${d.key}"]`);
        if (label) label.textContent = d.hint ? `${v}（${d.hint(v)}）` : String(v);
      }
    };
    debugPanel.querySelectorAll<HTMLInputElement>("[data-tune]").forEach((input) => {
      input.addEventListener("mousedown", (e) => e.stopPropagation());
      input.addEventListener("keydown", (e) => e.stopPropagation());
      input.addEventListener("input", () => {
        const key = input.dataset.tune as TuneKey;
        setTuning(key, Number(input.value));
        if (key === "MAX_SP") {
          state.player.maxSp = PHYSICS.MAX_SP;
          state.player.sp = Math.min(state.player.sp, state.player.maxSp);
        }
        syncTune();
      });
    });
    document.getElementById("btnTuneCopy")!.addEventListener("click", async (e) => {
      const btn = e.currentTarget as HTMLButtonElement;
      btn.blur();
      const text = tuningJson();
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "コピーした";
      } catch {
        window.prompt("この値をコピーしてください", text);
      }
      setTimeout(() => (btn.textContent = "値をコピー"), 1500);
    });
    document.getElementById("btnTuneReset")!.addEventListener("click", (e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      resetTuning();
      state.player.maxSp = PHYSICS.MAX_SP;
      state.player.sp = Math.min(state.player.sp, state.player.maxSp);
      syncTune();
    });
    syncTune();

    syncDebugPanelUI();
  }

  const toggleDebug = () => {
    debugOpts.enabled = !debugOpts.enabled;
    syncDebugPanelUI();
  };

  initDebugPanel();

  // ============================================================================
  // キーボード・マウス入力
  // ============================================================================

  let lastTapDir: -1 | 0 | 1 = 0;
  let lastTapTime = 0;
  let doubleTapRun = false;
  let jumpJustPressed = false;
  let jumpJustReleased = false;
  let dashJustPressed = false;

  function resetTransientInputs(): void {
    doubleTapRun = false;
    jumpJustPressed = false;
    jumpJustReleased = false;
    dashJustPressed = false;
  }

  const isJumpCode = (c: string) => c === "Space" || c === "KeyW" || c === "ArrowUp";
  const isDashCode = (c: string) => c === "ShiftLeft" || c === "ShiftRight" || c === "KeyK";

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === "F3") {
      e.preventDefault();
      if (!e.repeat) toggleDebug();
      return;
    }
    if (e.code === "Escape" && isModalOpen()) {
      e.preventDefault();
      closeAllModals();
      return;
    }
    if (e.code === "KeyF" && !e.repeat) {
      e.preventDefault();
      toggleWorkshop();
      return;
    }
    if (e.code === "KeyI" && !e.repeat) {
      e.preventDefault();
      toggleInventory();
      return;
    }

    if (isModalOpen()) return;

    if (
      e.code === "Space" ||
      e.code === "ArrowUp" ||
      e.code === "ArrowDown" ||
      e.code === "ArrowLeft" ||
      e.code === "ArrowRight"
    ) {
      e.preventDefault();
    }

    // 数字キー 1〜6 でホットバー切替
    if (e.code.startsWith("Digit") && e.code.length === 6) {
      const n = Number(e.code.charAt(5));
      if (n >= 1 && n <= 6) {
        selectSlot(n - 1);
        return;
      }
    }

    if (!e.repeat) {
      if (isJumpCode(e.code)) jumpJustPressed = true;
      if (isDashCode(e.code)) dashJustPressed = true;
      const dir: -1 | 0 | 1 =
        e.code === "KeyA" || e.code === "ArrowLeft"
          ? -1
          : e.code === "KeyD" || e.code === "ArrowRight"
            ? 1
            : 0;
      if (dir !== 0) {
        const now = performance.now() / 1000;
        if (dir === lastTapDir && now - lastTapTime <= PHYSICS.DOUBLE_TAP_WINDOW) {
          doubleTapRun = true;
        }
        lastTapDir = dir;
        lastTapTime = now;
      }
    }
    keys.add(e.code);
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (isJumpCode(e.code)) jumpJustReleased = true;
    keys.delete(e.code);
  };

  const onMouseUp = (e: MouseEvent) => {
    if (e.button === 0) clearMiningState();
  };

  const onWheel = (e: WheelEvent) => {
    if (isModalOpen() || e.deltaY === 0) return;
    if (e.target instanceof Node && debugPanel.contains(e.target)) return;
    e.preventDefault();
    selectSlot(selectedSlot + (e.deltaY > 0 ? 1 : -1));
  };

  const onBlur = () => {
    keys.clear();
    clearMiningState();
    resetTransientInputs();
  };

  const cleanup = () => {
    alive = false;
    cancelAnimationFrame(rafId);
    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }
    window.removeEventListener("resize", resize);
    window.removeEventListener("keydown", onKeyDown);
    window.removeEventListener("keyup", onKeyUp);
    window.removeEventListener("mouseup", onMouseUp);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("blur", onBlur);
  };

  window.addEventListener("resize", resize);
  window.addEventListener("keydown", onKeyDown);
  window.addEventListener("keyup", onKeyUp);
  window.addEventListener("mouseup", onMouseUp);
  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("blur", onBlur);

  btnWorkshop.addEventListener("click", () => {
    btnWorkshop.blur();
    toggleWorkshop();
  });
  btnInventory.addEventListener("click", () => {
    btnInventory.blur();
    toggleInventory();
  });
  btnDebug.addEventListener("click", () => {
    btnDebug.blur();
    toggleDebug();
  });
  document.getElementById("btnSave")!.addEventListener("click", (e) => {
    (e.currentTarget as HTMLButtonElement).blur();
    showToast(saveWorld(state) ? "ワールドを保存しました" : "保存できませんでした（ブラウザの保存容量が足りない可能性があります）");
  });
  document.getElementById("btnTitle")!.addEventListener("click", () => {
    saveWorld(state);
    cleanup();
    showTitleScreen();
  });

  // モーダル背景クリックで閉じる
  workshopModal.addEventListener("click", (e) => {
    if (e.target === workshopModal) closeAllModals();
  });
  inventoryModal.addEventListener("click", (e) => {
    if (e.target === inventoryModal) closeAllModals();
  });

  canvas.addEventListener("mousemove", (e) => {
    pointerClientX = e.clientX;
    pointerClientY = e.clientY;
    // 手ぶれで切り替わらないよう、半マスほど動いたら「動かした」とみなす
    if (Math.hypot(e.clientX - aimMovedFromX, e.clientY - aimMovedFromY) > BLOCK_PX / 2) {
      aimMoved = true;
      aimMovedFromX = e.clientX;
      aimMovedFromY = e.clientY;
    }
    pointerInside = true;
  });

  canvas.addEventListener("mouseleave", () => {
    pointerInside = false;
    clearMiningState();
  });

  canvas.addEventListener("mousedown", (e) => {
    if (isModalOpen()) return;
    if (e.button !== 0 && e.button !== 2) return;
    pointerClientX = e.clientX;
    pointerClientY = e.clientY;
    pointerInside = true;
    updateHoverFromPointer();

    const slot = getCurrentHotbarSlot();

    // スロット5〜6（鉱石・木材）の左クリックは射程外でも案内を出す
    if (e.button === 0 && (slot.kind === "ore" || slot.kind === "wood")) {
      showToast("[F] 工房のかまど・金床で使えます");
      return;
    }

    // 掘り進みは向きだけを見るので、遠くを指していてもよい
    if (!hoverInReach && !(e.button === 0 && isDigForward())) {
      showToast("遠くて届きません");
      return;
    }

    if (slot.kind === "pickaxe") {
      if (e.button === 0) {
        leftMouseDown = true;
        lastHardWarnKey = "";
        if (!digHintShown && isDigForward()) {
          digHintShown = true;
          showToast("押しっぱなしで、指した角度へ掘り進む（[E]を押している間は1マスだけ掘る）", 3600);
        }
      } else if (e.button === 2) {
        const rock = findFirstStockedBlock();
        if (!rock) {
          showToast("設置できるブロックがありません");
          return;
        }
        tryPlaceBlock(rock);
      }
    } else if (slot.kind === "block") {
      if (e.button === 0 || e.button === 2) {
        tryPlaceBlock(slot.rock);
      }
    } else {
      // スロット5〜6の右クリック：所持ブロックがあれば設置
      if (e.button === 2) {
        const rock = findFirstStockedBlock();
        if (rock) tryPlaceBlock(rock);
      }
    }
  });
  canvas.addEventListener("contextmenu", (e) => e.preventDefault());

  /** 硬すぎて掘れないことを、同じマスにつき一度だけ知らせる */
  function warnTooHard(tx: number, ty: number): void {
    const warnKey = `${tx},${ty}`;
    if (lastHardWarnKey === warnKey) return;
    lastHardWarnKey = warnKey;
    const rockDef = ROCK_BY_ID[state.tiles.at(ty * state.width + tx).rock];
    showToast(`${rockDef.nameJa}は硬すぎる（必要硬さ ${rockDef.requires.hardness ?? 0} / 現在 ${state.player.pickaxe.axes.hardness}）`);
  }

  /** 左クリック長押し中の連続採掘・伐採処理（離す・別タイル移動で即ヒビ消滅） */
  function stepHoldMining(dt: number): void {
    if (chopCooldown > 0) chopCooldown = Math.max(0, chopCooldown - dt);

    if (
      !leftMouseDown ||
      getCurrentHotbarSlot().kind !== "pickaxe" ||
      !pointerInside ||
      (digPlan === null &&
        (!hoverInReach || hoverTx < 0 || hoverTx >= state.width || hoverTy < 0 || hoverTy >= state.height))
    ) {
      activeMining = null;
      return;
    }

    const p = state.player;
    const pCx = (p.x + PHYSICS.PLAYER_W / 2) / BLOCK_PX;
    const dx = (digPlan ? aimX : hoverTx + 0.5) - pCx;
    // ダッシュ中・真上真下付近（|dx| < 0.85ブロック）ではキャラ向きを反転させない
    if (p.dashTime <= 0 && Math.abs(dx) >= 0.85) {
      p.facing = dx > 0 ? 1 : -1;
    }

    // 1) 木の伐採判定（2倍高の幹〜樹冠下部、個体ごとの scale を考慮）
    const hitTree = hoverInReach && state.trees.find((t) => {
      const treeH = Math.ceil(12 * (t.scale ?? 1));
      return Math.abs(t.tx - hoverTx) <= 1 && hoverTy <= t.ty && hoverTy >= t.ty - treeH;
    });
    if (hitTree) {
      activeMining = null;
      if (chopCooldown <= 0) {
        const treeId = hitTree.treeId;
        if (debugOpts.fastMine && hitTree.hp > 1) {
          hitTree.hp = 1;
        }
        const willFell = hitTree.hp <= 1;
        const hitX = hitTree.tx * BLOCK_PX + BLOCK_PX / 2;
        const hitY = Math.min(hitTree.ty * BLOCK_PX - 12, hoverTy * BLOCK_PX + BLOCK_PX / 2);

        p.swingAnim = PHYSICS.SWING_DURATION;
        const res = dispatch({ type: "chop", treeInstanceId: hitTree.id });
        if (res.ok) {
          const [barkCol, leafCol] = getTreeDebrisColors(treeId);
          if (willFell) {
            preferredWoodId = treeId;
            renderHotbar();
            spawnDebrisParticles(hitX, hitTree.ty * BLOCK_PX - 52, [barkCol, leafCol], 14, {
              spreadX: 28,
              spreadY: 54,
              vxMax: 80,
              vyMin: 60,
              vyMax: 135,
              sizeMin: 2,
              sizeMax: 4,
              lifeMin: 0.46,
              lifeMax: 0.64,
            });
          } else {
            spawnDebrisParticles(hitX, hitY, [barkCol], 4, {
              spreadX: 10,
              spreadY: 12,
              vxMax: 55,
              vyMin: 45,
              vyMax: 95,
              sizeMin: 2,
              sizeMax: 3,
              lifeMin: 0.32,
              lifeMax: 0.45,
            });
          }
        }
        chopCooldown = debugOpts.fastMine ? 0.08 : PHYSICS.TREE_CHOP_COOLDOWN;
      }
      return;
    }

    // 2) ブロック採掘：掘り進みなら次のマスを自動で選び、1マス掘りなら指しているマスを掘る
    let mineTx = hoverTx;
    let mineTy = hoverTy;
    if (digPlan) {
      if (digPlan.slideX !== undefined && !debugOpts.flyMode) {
        const walking = ["KeyA", "KeyD", "ArrowLeft", "ArrowRight"].some((k) => keys.has(k));
        if (!walking) p.x = slideToward(state, digPlan.slideX, dt);
      }
      const cells = digPlan.cells;
      if (cells.length === 0) {
        activeMining = null;
        return;
      }
      const canMine = ([x, y]: [number, number]) =>
        debugOpts.fastMine ||
        meetsRequirements(p.pickaxe.axes, ROCK_BY_ID[state.tiles.at(y * state.width + x).rock].requires);
      // 掘りかけのマスを優先し、硬すぎるマスは飛ばす（全部硬ければ最初のマスで知らせる）
      // マウスを動かしたときは、掘りかけより新しい狙いを優先する
      const m = aimMoved ? null : activeMining;
      aimMoved = false;
      const next = (m && cells.find(([x, y]) => x === m.tx && y === m.ty)) || cells.find(canMine) || cells[0];
      // 指しているマスだけが硬すぎるときは、まわりを掘り進めながら一度だけ知らせる
      const aimed = cells.find(([x, y]) => x === hoverTx && y === hoverTy);
      if (hoverInReach && aimed && !canMine(aimed) && canMine(next)) warnTooHard(hoverTx, hoverTy);
      [mineTx, mineTy] = next;
    }
    const tile = state.tiles.at(mineTy * state.width + mineTx);
    if (tile.rock === "air") {
      activeMining = null;
      return;
    }

    const rockDef = ROCK_BY_ID[tile.rock];
    if (!debugOpts.fastMine && !meetsRequirements(p.pickaxe.axes, rockDef.requires)) {
      activeMining = null;
      warnTooHard(mineTx, mineTy);
      return;
    }

    // 別タイルにカーソルが移ったら即リセット（前のブロックにヒビは残らない）
    if (!activeMining || activeMining.tx !== mineTx || activeMining.ty !== mineTy) {
      const targetHardness = tile.oreId
        ? Math.max(rockDef.hardness, ORE_BY_ID[tile.oreId]?.hardness ?? rockDef.hardness)
        : rockDef.hardness;
      const swings = calcMiningSwings(targetHardness, p.pickaxe.axes.hardness);
      activeMining = {
        tx: mineTx,
        ty: mineTy,
        elapsed: 0,
        duration: debugOpts.fastMine ? 0.04 : swings * PHYSICS.MINING_SWING_SECONDS,
      };
    }

    // スイング振り下ろしごとに細かい削り屑パーティクルを3粒発生
    if (p.swingAnim <= 0) {
      p.swingAnim = PHYSICS.SWING_DURATION;
      const chipX = mineTx * BLOCK_PX + BLOCK_PX / 2;
      const chipY = mineTy * BLOCK_PX + BLOCK_PX / 2;
      spawnDebrisParticles(chipX, chipY, getBlockDebrisColors(tile.rock, tile.oreId), 3, {
        spreadX: 10,
        spreadY: 10,
        vxMax: 48,
        vyMin: 35,
        vyMax: 80,
        sizeMin: 2,
        sizeMax: 2,
        lifeMin: 0.26,
        lifeMax: 0.38,
      });
    }

    activeMining.elapsed += dt;
    if (activeMining.elapsed >= activeMining.duration) {
      const doneTx = activeMining.tx;
      const doneTy = activeMining.ty;
      const preTile = state.tiles.at(doneTy * state.width + doneTx);
      const preRock = preTile.rock;
      const preOreId = preTile.oreId;
      activeMining = null;

      const res = dispatch({
        type: "mine",
        tx: doneTx,
        ty: doneTy,
        ignoreHardness: debugOpts.fastMine,
      });
      if (res.ok) {
        // ブロック破壊時：2色ミックスで9粒のブロック色破片パーティクル
        const cx = doneTx * BLOCK_PX + BLOCK_PX / 2;
        const cy = doneTy * BLOCK_PX + BLOCK_PX / 2;
        spawnDebrisParticles(cx, cy, getBlockDebrisColors(preRock, preOreId), 9, {
          spreadX: 12,
          spreadY: 12,
          vxMax: 65,
          vyMin: 55,
          vyMax: 125,
          sizeMin: 2,
          sizeMax: 4,
          lifeMin: 0.42,
          lifeMax: 0.56,
        });

        // 直近掘った鉱石や予備ブロックをホットバーに自動反映
        if (preOreId) {
          preferredOreId = preOreId;
          renderHotbar();
        } else if (
          preRock !== "dirt" &&
          preRock !== "stone" &&
          preRock !== "air" &&
          (state.inventory.blocks[spareBlockRock] ?? 0) <= 0
        ) {
          spareBlockRock = preRock;
          renderHotbar();
        }
      }
    }
  }

  updateHud();
  // ゲーム開始時の初期メッセージは3.0秒で自動フェードアウト
  if (state.message) {
    showToast(state.message, 3000);
  }

  let lastTime = performance.now();
  let acc = 0;
  let waterAcc = 0;
  let waterParity = 0;
  let prevInWater = state.player.inWater;
  let lastSwimHintAt = -Infinity;
  const SWIM_HINT_COOLDOWN_MS = 20_000;

  function loop(now: number): void {
    if (!alive) return;
    const rawDt = Math.max(0.0001, (now - lastTime) / 1000);
    const dt = Math.min(0.05, rawDt);
    lastTime = now;

    // FPS計測（デバッグパネル表示時のライブ診断用）
    dbgFrameCount++;
    dbgFpsAcc += rawDt;
    if (dbgFpsAcc >= 0.4) {
      dbgFps = dbgFrameCount / dbgFpsAcc;
      dbgFrameCount = 0;
      dbgFpsAcc = 0;
    }

    if (!isModalOpen()) {
      acc += dt;
      while (acc >= PHYSICS.FIXED_DT) {
        // 既存パーティクル＆残像を先に更新（今ステップの新規発生分が即減衰しないようにする）
        for (let i = particles.length - 1; i >= 0; i--) {
          const pt = particles[i];
          pt.life -= PHYSICS.FIXED_DT;
          if (pt.life <= 0) {
            particles.splice(i, 1);
            continue;
          }
          pt.vy += PHYSICS.PARTICLE_GRAVITY * PHYSICS.FIXED_DT;
          pt.x += pt.vx * PHYSICS.FIXED_DT;
          pt.y += pt.vy * PHYSICS.FIXED_DT;
        }
        for (let i = afterimages.length - 1; i >= 0; i--) {
          afterimages[i].life -= PHYSICS.FIXED_DT;
          if (afterimages[i].life <= 0) {
            afterimages.splice(i, 1);
          }
        }

        const left = keys.has("KeyA") || keys.has("ArrowLeft");
        const right = keys.has("KeyD") || keys.has("ArrowRight");
        const moveDir: -1 | 0 | 1 = left && !right ? -1 : right && !left ? 1 : 0;
        const jumpHeld = keys.has("Space") || keys.has("KeyW") || keys.has("ArrowUp");
        const flyUp = keys.has("KeyW") || keys.has("ArrowUp");
        const flyDown = keys.has("KeyS") || keys.has("ArrowDown");
        const moveY: -1 | 0 | 1 = debugOpts.flyMode
          ? flyUp && !flyDown
            ? -1
            : flyDown && !flyUp
              ? 1
              : 0
          : 0;

        const ev = stepPlayerPhysics(
          state,
          {
            moveDir,
            jumpHeld,
            jumpJustPressed,
            jumpJustReleased,
            doubleTapRun,
            dashJustPressed,
            flyMode: debugOpts.flyMode,
            moveY,
          },
          PHYSICS.FIXED_DT,
        );

        const p = state.player;
        if (!prevInWater && p.inWater) {
          if (now - lastSwimHintAt >= SWIM_HINT_COOLDOWN_MS) {
            lastSwimHintAt = now;
            showToast("水中：Space 長押しで泳いで浮上", 2800);
          }
        }
        prevInWater = p.inWater;

        if (ev.dashed) {
          spawnMotionParticles(p.x + PHYSICS.PLAYER_W / 2, p.y + PHYSICS.PLAYER_H - 4, "#d9e8ff", -25, 5);
        }
        if (ev.dashAfterimage) {
          afterimages.push({
            x: p.x,
            y: p.y,
            facing: p.facing,
            life: PHYSICS.AFTERIMAGE_LIFE,
            maxLife: PHYSICS.AFTERIMAGE_LIFE,
          });
        }
        if (ev.runDust) {
          spawnMotionParticles(p.x + PHYSICS.PLAYER_W / 2, p.y + PHYSICS.PLAYER_H - 2, "#c9baa3", -28, 2);
        }
        if (ev.dashFailedReason === "stamina") {
          showToast("スタミナが足りません");
        } else if (ev.dashFailedReason === "air") {
          showToast("地上・水中でのみダッシュできます");
        }

        // 連続水シミュレーション（WATER_STEP_INTERVAL ごと）
        waterAcc += PHYSICS.FIXED_DT;
        while (waterAcc >= PHYSICS.WATER_STEP_INTERVAL) {
          // 主人公のまわり（画面より広い範囲）の水だけを動かす。小の世界は全体が入る
          const wx = Math.floor(p.x / BLOCK_PX);
          const wy = Math.floor(p.y / BLOCK_PX);
          stepWaterSimulation(state, waterParity++, state.width > 1000
            ? { x0: wx - 160, x1: wx + 160, y0: wy - 100, y1: wy + 100 }
            : undefined);
          waterAcc -= PHYSICS.WATER_STEP_INTERVAL;
        }

        jumpJustPressed = false;
        jumpJustReleased = false;
        doubleTapRun = false;
        dashJustPressed = false;
        acc -= PHYSICS.FIXED_DT;
      }

      // カメラ追従：横移動中のみ移動方向へ先読みを更新し、静止中の真下掘りで画面が横に動かないようにする
      const p = state.player;
      if (Math.abs(p.vx) > 15) {
        const desiredLook = Math.sign(p.vx) * 24;
        camLookAhead += (desiredLook - camLookAhead) * Math.min(1, 6 * dt);
      }
      const targetCamX = Math.max(0, Math.min(state.width * BLOCK_PX - viewW, p.x + PHYSICS.PLAYER_W / 2 - viewW / 2 + camLookAhead));
      const targetCamY = Math.max(0, Math.min(state.height * BLOCK_PX - viewH, p.y + PHYSICS.PLAYER_H / 2 - viewH / 2));
      camX += (targetCamX - camX) * Math.min(1, 10 * dt);
      camY += (targetCamY - camY) * Math.min(1, 10 * dt);

      // 毎フレーム最新カメラ座標からカーソル位置を再計算（移動中も完全に追従）
      updateHoverFromPointer();
      stepHoldMining(dt);
      updateGauges();
    }

    if (debugOpts.enabled) {
      dbgDiagAcc += dt;
      if (dbgDiagAcc >= 0.15) {
        dbgDiagAcc = 0;
        updateDebugDiagnostics();
      }
    }

    const crack: ActiveMiningCrack | null = activeMining
      ? { tx: activeMining.tx, ty: activeMining.ty, progress: Math.min(1, activeMining.elapsed / activeMining.duration) }
      : null;

    const effects: RenderEffects = {
      particles,
      afterimages,
      heldItem: getCurrentHotbarSlot(),
      fullbright: debugOpts.fullbright,
      digCells: digPlan?.cells,
    };

    renderWorld(ctx, state, viewW, viewH, camX, camY, hoverTx, hoverTy, crack, hoverInReach, effects);
    rafId = requestAnimationFrame(loop);
  }
  rafId = requestAnimationFrame(loop);
}

injectStyles();
showTitleScreen();
