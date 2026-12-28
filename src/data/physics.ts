/**
 * キャラクターモーション・物理パラメータ（docs/character-motion-params.md 18px本番基準）
 */
export const PHYSICS = {
  TILE_SIZE: 18,
  FIXED_DT: 1 / 60,

  // 当たり判定（2×3ブロック＝36×54px通路を引っ掛からず通れる余白込み）
  PLAYER_W: 30.6,
  PLAYER_H: 51.3,

  // 歩行・走り（Lv1初期）
  WALK_SPEED: 155, // 2026-12-05 オーナー「歩きが若干遅い」→ 135 から上げる（8.6ブロック/秒）
  RUN_SPEED: 225,
  DOUBLE_TAP_WINDOW: 0.28,
  RUN_GRACE: 0.34,
  GROUND_ACCEL: 18,
  AIR_ACCEL: 11,

  // ジャンプ・重力（4ブロック＝72px段差を安定して越える）
  JUMP_VEL: -415,
  RUN_JUMP_VEL: -435,
  GRAVITY: 980,
  MAX_FALL_SPEED: 560,
  JUMP_CUT_MUL: 0.85,
  JUMP_CUT_THRESHOLD: -140,
  COYOTE_TIME: 0.11,
  JUMP_BUFFER_TIME: 0.12,

  // 採掘・伐採・スイング・パーティクル（ブロック採掘は通常速度0.22s/回、木の伐採時間を大幅延長）
  SWING_DURATION: 0.22,
  MINING_SWING_SECONDS: 0.22,
  TREE_CHOP_COOLDOWN: 0.34,
  TREE_HP_NORMAL: 10,
  TREE_HP_RARE: 14,
  BASE_REACH_TILES: 5.2,
  STEP_INTERVAL_WALK: 0.34,
  STEP_INTERVAL_RUN: 0.21,
  PARTICLE_GRAVITY: 260,

  // 水中物理・連続水シミュレーション（character-motion-params.md §2-3）
  WATER_WALK_MUL: 0.78,
  SWIM_UP_VEL: -170,
  WATER_GRAVITY: 300,
  WATER_MAX_FALL: 110,
  WATER_SP_DRAIN_MUL: 1.35,
  WATER_STEP_INTERVAL: 0.05,
  WATER_FLOW_RATE: 0.34,

  // デバッグ飛行速度
  DEBUG_FLY_SPEED: 380,

  // ダッシュ・残像（Lv1初期・character-motion-params.md §4）
  DASH_SPEED: 415,
  DASH_DURATION: 0.15,
  DASH_COOLDOWN: 0.9,
  DASH_SP_COST: 55,
  AIR_DASH: false,
  AFTERIMAGE_LIFE: 0.18,
  AFTERIMAGE_INTERVAL_FRAMES: 2,

  // HP / SP / MP・スタミナ回復（Lv1基準・character-motion-params.md §4）
  MAX_HP: 100,
  MAX_SP: 140, // 2026-12-05 オーナー「スタミナはもう少しあってもいい」→ 100 から上げる（走れる時間 約3.8秒→約5.4秒）
  MAX_MP: 60,
  RUN_SP_DRAIN: 26,
  SP_REGEN_DELAY: 0.55,
  SP_REGEN_RATE: 42,
  EXHAUSTED_RECOVER_RATIO: 0.35,
  HP_REGEN_RATE: 4,
  MP_REGEN_RATE: 8,
};

/** 起動時の値（デバッグの調整を「元に戻す」ときに使う） */
export const PHYSICS_DEFAULTS: Readonly<typeof PHYSICS> = { ...PHYSICS };
