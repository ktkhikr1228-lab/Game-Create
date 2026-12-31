import type { Axes } from "./metals";

export type RockId =
  | "air"
  | "grass"
  | "dirt"
  | "sand"
  | "stone"
  | "sedimentary"
  | "hydrothermal"
  | "plutonic"
  | "hardmode_floor"
  | "mud"
  | "anomalous";

export interface RockDefinition {
  id: RockId;
  nameJa: string;
  solid: boolean;
  /** 掘るために必要な最小軸条件（確定尺度：土1〜2、石5、堆積岩10、熱水15、深成岩40、床72） */
  requires: Partial<Axes>;
  /** 掘る速さ計算に使う硬さ */
  hardness: number;
  colors: [string, string];
}

export const ROCK_CATALOG: readonly RockDefinition[] = [
  { id: "air", nameJa: "空気", solid: false, requires: {}, hardness: 0, colors: ["transparent", "transparent"] },
  { id: "grass", nameJa: "草土", solid: true, requires: { hardness: 1 }, hardness: 1, colors: ["#4A8A43", "#6B4C35"] },
  { id: "dirt", nameJa: "土", solid: true, requires: { hardness: 1 }, hardness: 2, colors: ["#6B4C35", "#543A27"] },
  { id: "sand", nameJa: "川砂", solid: true, requires: { hardness: 1 }, hardness: 1, colors: ["#C9B483", "#B09B6B"] },
  { id: "stone", nameJa: "石", solid: true, requires: { hardness: 5 }, hardness: 5, colors: ["#5E646E", "#4A5059"] },
  { id: "sedimentary", nameJa: "堆積岩", solid: true, requires: { hardness: 10 }, hardness: 10, colors: ["#6E6358", "#544B42"] },
  { id: "hydrothermal", nameJa: "熱水母岩", solid: true, requires: { hardness: 15 }, hardness: 15, colors: ["#4C4B5C", "#3A3947"] },
  { id: "plutonic", nameJa: "深成岩", solid: true, requires: { hardness: 40 }, hardness: 40, colors: ["#2E3440", "#222730"] },
  { id: "hardmode_floor", nameJa: "深層の硬床", solid: true, requires: { hardness: 72 }, hardness: 72, colors: ["#1B1726", "#110E1A"] },
  { id: "mud", nameJa: "泥", solid: true, requires: { hardness: 1 }, hardness: 1, colors: ["#4B4130", "#3A3226"] },
  { id: "anomalous", nameJa: "異層岩", solid: true, requires: { hardness: 76 }, hardness: 76, colors: ["#1F4A4C", "#163638"] },
] as const;

export const ROCK_BY_ID: Record<RockId, RockDefinition> = Object.fromEntries(
  ROCK_CATALOG.map((r) => [r.id, r]),
) as Record<RockId, RockDefinition>;
