import {
  FIRST_ALLOY_SN_PCT,
  MAX_TIER_T1,
  TIER_BASE_MUL,
  computeCuSnAxes,
  cuSnAlloyName,
  cuSnCost,
} from "../data/alloys";
import { METAL_BY_ID } from "../data/metals";
import { ORE_BY_ID } from "../data/ores";
import { PHYSICS } from "../data/physics";
import { ROCK_BY_ID } from "../data/rocks";
import { TREE_BY_ID } from "../data/trees";
import { meetsRequirements } from "./mining";
import type { ActionResult, WorldAction, WorldState } from "../world/types";

export function getSmeltPreview(oreId: string, count: number, furnaceTier: number) {
  const ore = ORE_BY_ID[oreId];
  if (!ore || !ore.metal || ore.yieldPerOre <= 0) {
    return { canSmelt: false, reason: "この鉱石は精錬できません" };
  }
  if (ore.minFurnaceTier > furnaceTier) {
    return { canSmelt: false, reason: `炉ティア${ore.minFurnaceTier}以上が必要です` };
  }
  return {
    canSmelt: true,
    metalId: ore.metal,
    metalName: METAL_BY_ID[ore.metal].nameJa,
    metalAmount: ore.yieldPerOre * count,
    byproducts: (ore.byproducts ?? []).map((b) => ({
      id: b.id,
      nameJa: b.nameJa,
      amount: b.amount * count,
    })),
  };
}

/** 染みた石など、精錬すると別の鉱石が取れるものの見込み。対象でなければ null */
export function getRefinePreview(oreId: string, count: number) {
  const to = ORE_BY_ID[oreId]?.refinesTo;
  if (!to) return null;
  const amount = Math.floor(count / to.per);
  return { oreId: to.oreId, nameJa: ORE_BY_ID[to.oreId].nameJa, per: to.per, amount, used: amount * to.per };
}

/** すべてのワールド変更をAction経由で適用（将来のマルチプレイ同期にそのまま対応） */
export function applyAction(state: WorldState, action: WorldAction): ActionResult {
  switch (action.type) {
    case "mine": {
      const { tx, ty } = action;
      if (tx < 0 || tx >= state.width || ty < 0 || ty >= state.height) {
        return { ok: false, message: "範囲外です" };
      }
      const tile = state.tiles.at(ty * state.width + tx);
      if (tile.rock === "air") return { ok: false, message: "掘るブロックがありません" };

      const rockDef = ROCK_BY_ID[tile.rock];
      if (!action.ignoreHardness && !meetsRequirements(state.player.pickaxe.axes, rockDef.requires)) {
        const reqH = rockDef.requires.hardness ?? 0;
        const msg = `${rockDef.nameJa}は硬すぎる（必要硬さ ${reqH} / 現在 ${state.player.pickaxe.axes.hardness}）`;
        state.message = msg;
        return { ok: false, message: msg };
      }

      // 採掘破壊（長押し進行とヒビ表示は呼び出し側のアクティブ採掘状態で管理）
      if (tile.oreId) {
        const ore = ORE_BY_ID[tile.oreId];
        state.inventory.ores[tile.oreId] = (state.inventory.ores[tile.oreId] ?? 0) + 1;
        if (!state.discoveredOres.includes(tile.oreId)) {
          state.discoveredOres.push(tile.oreId);
        }
        state.message = `${ore ? ore.nameJa : tile.oreId} を掘った`;
      } else {
        state.inventory.blocks[tile.rock] = (state.inventory.blocks[tile.rock] ?? 0) + 1;
        state.message = `${rockDef.nameJa} を掘った`;
      }
      tile.rock = "air";
      tile.oreId = undefined;
      return { ok: true, message: state.message };
    }

    case "place": {
      const { tx, ty, rock } = action;
      if (tx < 0 || tx >= state.width || ty < 0 || ty >= state.height) {
        return { ok: false, message: "範囲外です" };
      }
      const count = state.inventory.blocks[rock] ?? 0;
      if (count <= 0) return { ok: false, message: "ブロックが足りません" };
      const tile = state.tiles.at(ty * state.width + tx);
      if (tile.rock !== "air") return { ok: false, message: "すでにブロックがあります" };
      tile.rock = rock;
      tile.placed = true;
      tile.water = undefined;
      state.inventory.blocks[rock] = count - 1;
      return { ok: true, message: `${ROCK_BY_ID[rock].nameJa} を置いた` };
    }

    case "chop": {
      const idx = state.trees.findIndex((t) => t.id === action.treeInstanceId);
      if (idx === -1) return { ok: false, message: "木が見つかりません" };
      const tree = state.trees[idx];
      tree.hp -= 1;
      const def = TREE_BY_ID[tree.treeId];
      if (tree.hp <= 0) {
        state.trees.splice(idx, 1);
        state.inventory.woods[tree.treeId] = (state.inventory.woods[tree.treeId] ?? 0) + 3;
        if (!state.discoveredTrees.includes(tree.treeId)) {
          state.discoveredTrees.push(tree.treeId);
        }
        state.message = `${def.nameJa}の木材 ×3 を手に入れた`;
      } else {
        state.message = `${def.nameJa}を伐採中（残り ${tree.hp}）`;
      }
      return { ok: true, message: state.message };
    }

    case "smelt": {
      const { oreId, count, furnaceTier } = action;
      const owned = state.inventory.ores[oreId] ?? 0;
      if (count <= 0 || owned < count) return { ok: false, message: "鉱石が足りません" };
      const refine = getRefinePreview(oreId, count);
      if (refine) {
        if (refine.amount === 0) {
          state.message = `${refine.per}個で${refine.nameJa}が1個取れる`;
          return { ok: false, message: state.message };
        }
        state.inventory.ores[oreId] = owned - refine.used;
        state.inventory.ores[refine.oreId] = (state.inventory.ores[refine.oreId] ?? 0) + refine.amount;
        if (!state.discoveredOres.includes(refine.oreId)) state.discoveredOres.push(refine.oreId);
        state.message = `${refine.nameJa} ×${refine.amount} を取り出した`;
        return { ok: true, message: state.message };
      }
      const preview = getSmeltPreview(oreId, count, furnaceTier);
      if (!preview.canSmelt || !preview.metalId) {
        state.message = preview.reason ?? "精錬できません";
        return { ok: false, message: state.message };
      }
      state.inventory.ores[oreId] = owned - count;
      state.inventory.metals[preview.metalId] =
        (state.inventory.metals[preview.metalId] ?? 0) + (preview.metalAmount ?? 0);
      for (const bp of preview.byproducts ?? []) {
        state.inventory.byproducts[bp.id] = (state.inventory.byproducts[bp.id] ?? 0) + bp.amount;
      }
      state.message = `${preview.metalName} ×${preview.metalAmount} を精錬した`;
      return { ok: true, message: state.message };
    }

    case "cast_pickaxe": {
      // るつぼで配合 → 型に流してツルハシの先端 → 柄と組み立て（v0.1 の簡易鋳造）
      const firstTime = !(state.alloyLog && state.alloyLog.length > 0);
      const snPct = firstTime ? FIRST_ALLOY_SN_PCT : Math.max(0, Math.min(100, Math.round(action.snPct / 10) * 10));
      const tiers = Math.max(1, Math.min(MAX_TIER_T1, Math.round(action.tiers)));
      const { handle } = action;
      const cost = cuSnCost(snPct, tiers);
      const needWood = 2; // TODO(未決): 仮コスト
      const haveCu = state.inventory.metals.copper ?? 0;
      const haveSn = state.inventory.metals.tin ?? 0;
      if (haveCu < cost.copper || haveSn < cost.tin) {
        state.message = `材料が足りません（銅 ${haveCu}/${cost.copper}・錫 ${haveSn}/${cost.tin}）`;
        return { ok: false, message: state.message };
      }
      if ((state.inventory.woods[handle] ?? 0) < needWood) {
        state.message = `${TREE_BY_ID[handle].nameJa}材が${needWood}本必要です`;
        return { ok: false, message: state.message };
      }
      state.inventory.metals.copper = haveCu - cost.copper;
      state.inventory.metals.tin = haveSn - cost.tin;
      state.inventory.woods[handle] -= needWood;

      const axes = computeCuSnAxes(snPct);
      const alloyName = cuSnAlloyName(snPct);
      const tDef = TREE_BY_ID[handle];
      state.player.pickaxe = {
        nameJa: `${alloyName}のツルハシ（Cu${100 - snPct}:Sn${snPct}・${tiers}段・${tDef.nameJa}柄）`,
        headMetal: "bronze",
        handleTree: handle,
        snPct,
        tiers,
        axes,
        reachBlocks: PHYSICS.BASE_REACH_TILES + tDef.reachBonusBlocks,
        durability: Math.round(120 * tDef.durabilityMul * (TIER_BASE_MUL[tiers - 1] ?? 1)),
      };
      state.alloyLog ??= [];
      state.alloyLog.push({ nameJa: alloyName, snPct, tiers, axes: { ...axes } });
      state.message = firstTime
        ? `初めての${alloyName}ができた！（硬さ ${axes.hardness}）次からは配合を変えられる`
        : `${state.player.pickaxe.nameJa} を作った（硬さ ${axes.hardness}）`;
      return { ok: true, message: state.message };
    }

    case "craft_pickaxe": {
      const { metal, handle } = action;
      const needMetal = 6; // TODO(未決): 仮コスト
      const needWood = 2;
      if ((state.inventory.metals[metal] ?? 0) < needMetal) {
        return { ok: false, message: `${METAL_BY_ID[metal].nameJa}が${needMetal}本必要です` };
      }
      if ((state.inventory.woods[handle] ?? 0) < needWood) {
        return { ok: false, message: `${TREE_BY_ID[handle].nameJa}材が${needWood}本必要です` };
      }
      state.inventory.metals[metal] -= needMetal;
      state.inventory.woods[handle] -= needWood;

      const mDef = METAL_BY_ID[metal];
      const tDef = TREE_BY_ID[handle];
      state.player.pickaxe = {
        nameJa: `${mDef.nameJa}のツルハシ（${tDef.nameJa}柄）`,
        headMetal: metal,
        handleTree: handle,
        axes: { ...mDef.axes },
        reachBlocks: PHYSICS.BASE_REACH_TILES + tDef.reachBonusBlocks,
        durability: Math.round(120 * tDef.durabilityMul),
      };
      state.message = `${state.player.pickaxe.nameJa} を作った！（硬さ ${mDef.axes.hardness}）`;
      if (metal === "copper" && !(state.alloyLog && state.alloyLog.length > 0)) {
        state.message += " 錫を混ぜればもっと硬くなる。錫石は洞窟の奥や川の砂に";
      }
      return { ok: true, message: state.message };
    }
  }
}
