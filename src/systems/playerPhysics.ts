import { PHYSICS } from "../data/physics";
import type { WorldState } from "../world/types";

export interface PlayerInput {
  moveDir: -1 | 0 | 1;
  moveY?: -1 | 0 | 1;
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  jumpJustReleased: boolean;
  doubleTapRun: boolean;
  dashJustPressed: boolean;
  flyMode?: boolean;
}

export interface PhysicsStepEvents {
  dashed: boolean;
  dashAfterimage: boolean;
  runDust: boolean;
  dashFailedReason?: "air" | "stamina" | "cooldown";
}

const COLLISION_EPS = 0.01;
const WATER_SUBMERGE_THRESHOLD = 0.35;
const SURFACE_EXIT_VEL = -345;

function isSolid(state: WorldState, tx: number, ty: number): boolean {
  if (tx < 0 || tx >= state.width || ty < 0 || ty >= state.height) return true;
  return state.tiles.at(ty * state.width + tx).rock !== "air";
}

function getWaterAt(state: WorldState, tx: number, ty: number): number {
  if (tx < 0 || tx >= state.width || ty < 0 || ty >= state.height) return 0;
  return state.tiles.at(ty * state.width + tx).water ?? 0;
}

function samplePlayerInWater(state: WorldState): boolean {
  const p = state.player;
  const T = PHYSICS.TILE_SIZE;
  const waterTx = Math.floor((p.x + PHYSICS.PLAYER_W / 2) / T);
  const waterTy = Math.floor((p.y + PHYSICS.PLAYER_H * 0.6) / T);
  return getWaterAt(state, waterTx, waterTy) > WATER_SUBMERGE_THRESHOLD;
}

/**
 * ダッシュ発動判定・状態遷移（prototype/terraria-world-prototype.html & docs/character-motion-params.md §4 準拠）
 */
export function triggerDash(state: WorldState): { ok: boolean; reason?: "air" | "stamina" | "cooldown" } {
  const p = state.player;
  if (p.dashCd > 0 || p.dashTime > 0) {
    return { ok: false, reason: "cooldown" };
  }
  if (!PHYSICS.AIR_DASH && !p.onGround && !p.inWater) {
    return { ok: false, reason: "air" };
  }
  if (p.exhausted || p.sp < PHYSICS.DASH_SP_COST) {
    return { ok: false, reason: "stamina" };
  }

  p.sp = Math.max(0, p.sp - PHYSICS.DASH_SP_COST);
  p.spRegenDelay = PHYSICS.SP_REGEN_DELAY;
  if (p.sp <= 0.5) {
    p.exhausted = true;
  }
  p.dashDir = p.facing || 1;
  p.dashTime = PHYSICS.DASH_DURATION;
  p.dashCd = PHYSICS.DASH_COOLDOWN;
  p.vy = Math.min(p.vy, 0) * 0.2;
  return { ok: true };
}

/** 固定ステップ（1/60s）のプレイヤー物理・モーション更新（DOM非依存） */
export function stepPlayerPhysics(
  state: WorldState,
  input: PlayerInput,
  dt = PHYSICS.FIXED_DT,
): PhysicsStepEvents {
  const p = state.player;
  const T = PHYSICS.TILE_SIZE;
  const pw = PHYSICS.PLAYER_W;
  const ph = PHYSICS.PLAYER_H;

  const events: PhysicsStepEvents = {
    dashed: false,
    dashAfterimage: false,
    runDust: false,
  };

  // ダッシュクールダウン減衰
  if (p.dashCd > 0) {
    p.dashCd = Math.max(0, p.dashCd - dt);
  }

  // デバッグ自由飛行モード（地形衝突・重力・SP消費を無視してワールド内を自由に移動）
  if (input.flyMode) {
    if (input.moveDir !== 0) {
      p.facing = input.moveDir;
    }
    p.vx = input.moveDir * PHYSICS.DEBUG_FLY_SPEED;
    p.vy = (input.moveY ?? 0) * PHYSICS.DEBUG_FLY_SPEED;
    const maxX = Math.max(0, state.width * T - pw);
    const maxY = Math.max(0, state.height * T - ph);
    p.x = Math.max(0, Math.min(maxX, p.x + p.vx * dt));
    p.y = Math.max(0, Math.min(maxY, p.y + p.vy * dt));
    p.onGround = false;
    p.inWater = false;
    p.dashTime = 0;
    p.exhausted = false;
    p.running = false;
    p.runGrace = 0;
    p.coyoteTimer = 0;
    p.jumpBuffer = 0;
    if (p.swingAnim > 0) {
      p.swingAnim = Math.max(0, p.swingAnim - dt);
    }
    if (p.hp < p.maxHp) {
      p.hp = Math.min(p.maxHp, p.hp + PHYSICS.HP_REGEN_RATE * dt);
    }
    if (p.sp < p.maxSp) {
      p.sp = Math.min(p.maxSp, p.sp + PHYSICS.SP_REGEN_RATE * dt);
    }
    if (p.mp < p.maxMp) {
      p.mp = Math.min(p.maxMp, p.mp + PHYSICS.MP_REGEN_RATE * dt);
    }
    const movingFast = Math.abs(p.vx) > 15;
    p.animState = movingFast ? "run" : "idle";
    p.animPhase += (movingFast ? 16.5 : 2.5) * dt;
    return events;
  }

  // 水中判定（ダッシュ可否・水中物理の基準）
  const inWater = samplePlayerInWater(state);
  p.inWater = inWater;

  // 向き・ダッシュ中切り返し維持
  if (p.dashTime > 0 && input.moveDir !== 0) {
    p.dashDir = input.moveDir;
    p.facing = input.moveDir;
  } else if (input.moveDir !== 0) {
    p.facing = input.moveDir;
  }

  // ダッシュ入力処理（地上または水中で発動可能）
  if (input.dashJustPressed) {
    const dashRes = triggerDash(state);
    if (dashRes.ok) {
      events.dashed = true;
    } else if (dashRes.reason) {
      events.dashFailedReason = dashRes.reason;
    }
  }

  // 2回押し走り＆切り返し猶予（息切れ中は走り不可）
  if (p.exhausted) {
    p.running = false;
    p.runGrace = 0;
  } else if (input.doubleTapRun && input.moveDir !== 0) {
    p.running = true;
    p.runGrace = PHYSICS.RUN_GRACE;
  }
  if (p.running) {
    if (input.moveDir !== 0) {
      p.runGrace = PHYSICS.RUN_GRACE;
    } else {
      p.runGrace = Math.max(0, p.runGrace - dt);
      if (p.runGrace <= 0) {
        p.running = false;
      }
    }
  }

  // コヨーテタイム & ジャンプ先行入力
  if (p.onGround) {
    p.coyoteTimer = PHYSICS.COYOTE_TIME;
  } else {
    p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
  }
  if (input.jumpJustPressed) {
    p.jumpBuffer = PHYSICS.JUMP_BUFFER_TIME;
  } else {
    p.jumpBuffer = Math.max(0, p.jumpBuffer - dt);
  }

  // ダッシュ中 or 水中移動 or 通常移動・ジャンプ・重力
  const isDashing = p.dashTime > 0;
  if (isDashing) {
    if (input.moveDir !== 0) {
      p.dashDir = input.moveDir;
      p.facing = input.moveDir;
    }
    const nextDashTime = p.dashTime - dt;
    p.dashTime = nextDashTime <= 1e-6 ? 0 : nextDashTime;
    p.vx = p.dashDir * PHYSICS.DASH_SPEED;
    p.vy = 0;
    if (Math.round(p.dashTime * 60) % PHYSICS.AFTERIMAGE_INTERVAL_FRAMES === 0) {
      events.dashAfterimage = true;
    }
  } else if (inWater) {
    // 水中移動（character-motion-params.md §2-3 準拠・走り泳ぎはSP消費に見合う速度上昇）
    const baseWaterSpd = p.running ? PHYSICS.RUN_SPEED : PHYSICS.WALK_SPEED;
    const targetSpeed = input.moveDir * baseWaterSpd * PHYSICS.WATER_WALK_MUL;
    p.vx += (targetSpeed - p.vx) * Math.min(1, PHYSICS.AIR_ACCEL * dt);
    if (Math.abs(p.vx) < 1 && input.moveDir === 0) p.vx = 0;

    p.jumpBuffer = 0;
    if (input.jumpHeld) {
      const centerTx = Math.floor((p.x + pw / 2) / T);
      const headTy = Math.floor((p.y + 4) / T);
      const headInAir = getWaterAt(state, centerTx, headTy) <= WATER_SUBMERGE_THRESHOLD;
      p.vy = headInAir ? SURFACE_EXIT_VEL : PHYSICS.SWIM_UP_VEL;
    } else {
      p.vy = Math.min(PHYSICS.WATER_MAX_FALL, p.vy + PHYSICS.WATER_GRAVITY * dt);
    }
  } else {
    // 水平加減速
    const targetSpeed = input.moveDir * (p.running ? PHYSICS.RUN_SPEED : PHYSICS.WALK_SPEED);
    const accel = p.onGround ? PHYSICS.GROUND_ACCEL : PHYSICS.AIR_ACCEL;
    p.vx += (targetSpeed - p.vx) * Math.min(1, accel * dt);
    if (Math.abs(p.vx) < 1 && input.moveDir === 0) p.vx = 0;

    // ジャンプ発動（4ブロック段差登坂保証）
    if (p.jumpBuffer > 0 && p.coyoteTimer > 0) {
      p.vy = p.running ? PHYSICS.RUN_JUMP_VEL : PHYSICS.JUMP_VEL;
      p.onGround = false;
      p.coyoteTimer = 0;
      p.jumpBuffer = 0;
    }

    // 可変ジャンプ減衰（離し時）
    if (input.jumpJustReleased && p.vy < PHYSICS.JUMP_CUT_THRESHOLD) {
      p.vy *= PHYSICS.JUMP_CUT_MUL;
    }

    // 重力
    p.vy = Math.min(PHYSICS.MAX_FALL_SPEED, p.vy + PHYSICS.GRAVITY * dt);
  }

  // X方向移動＋精密衝突判定（2×3通路クリアランス確保＆壁スナップ）
  const dx = p.vx * dt;
  if (dx !== 0) {
    const nextX = p.x + dx;
    const topTy = Math.floor((p.y + COLLISION_EPS) / T);
    const botTy = Math.floor((p.y + ph - COLLISION_EPS) / T);
    let hitTx: number | null = null;

    if (dx > 0) {
      const fromTx = Math.floor((p.x + pw - COLLISION_EPS) / T);
      const toTx = Math.floor((nextX + pw) / T);
      outerRight: for (let checkTx = fromTx; checkTx <= toTx; checkTx++) {
        for (let ty = topTy; ty <= botTy; ty++) {
          if (isSolid(state, checkTx, ty)) {
            hitTx = checkTx;
            break outerRight;
          }
        }
      }
    } else {
      const fromTx = Math.floor((p.x + COLLISION_EPS) / T);
      const toTx = Math.floor(nextX / T);
      outerLeft: for (let checkTx = fromTx; checkTx >= toTx; checkTx--) {
        for (let ty = topTy; ty <= botTy; ty++) {
          if (isSolid(state, checkTx, ty)) {
            hitTx = checkTx;
            break outerLeft;
          }
        }
      }
    }

    if (hitTx === null) {
      p.x = nextX;
    } else {
      p.x = dx > 0 ? hitTx * T - pw : (hitTx + 1) * T;
      p.vx = 0;
    }
  }

  // Y方向移動＋精密衝突判定（接地・天井スナップ）
  const dy = p.vy * dt;
  const leftTx = Math.floor((p.x + COLLISION_EPS) / T);
  const rightTx = Math.floor((p.x + pw - COLLISION_EPS) / T);

  if (dy > 0) {
    const nextY = p.y + dy;
    const fromTy = Math.floor((p.y + ph - COLLISION_EPS) / T);
    const toTy = Math.floor((nextY + ph) / T);
    let hitTy: number | null = null;

    outerDown: for (let checkTy = fromTy; checkTy <= toTy; checkTy++) {
      for (let tx = leftTx; tx <= rightTx; tx++) {
        if (isSolid(state, tx, checkTy)) {
          hitTy = checkTy;
          break outerDown;
        }
      }
    }

    if (hitTy === null) {
      p.y = nextY;
      p.onGround = false;
    } else {
      p.y = hitTy * T - ph;
      p.onGround = true;
      p.vy = 0;
    }
  } else if (dy < 0) {
    const nextY = p.y + dy;
    const fromTy = Math.floor((p.y + COLLISION_EPS) / T);
    const toTy = Math.floor(nextY / T);
    let hitTy: number | null = null;

    outerUp: for (let checkTy = fromTy; checkTy >= toTy; checkTy--) {
      for (let tx = leftTx; tx <= rightTx; tx++) {
        if (isSolid(state, tx, checkTy)) {
          hitTy = checkTy;
          break outerUp;
        }
      }
    }

    if (hitTy === null) {
      p.y = nextY;
      p.onGround = false;
    } else {
      p.y = (hitTy + 1) * T;
      p.onGround = false;
      p.vy = 0;
    }
  } else {
    // dy === 0（ダッシュ中等）：足元1px下の接地状態を維持・更新
    const groundTy = Math.floor((p.y + ph + COLLISION_EPS) / T);
    let grounded = false;
    for (let tx = leftTx; tx <= rightTx; tx++) {
      if (isSolid(state, tx, groundTy)) {
        grounded = true;
        break;
      }
    }
    p.onGround = grounded;
  }

  // 移動後の水中状態を最新化
  p.inWater = samplePlayerInWater(state);

  // スタミナ消費・息切れ・自然回復（ダッシュ中はスキップ）
  if (!isDashing) {
    if (p.running && Math.abs(p.vx) > 15) {
      const drainMul = p.inWater ? PHYSICS.WATER_SP_DRAIN_MUL : 1;
      p.sp = Math.max(0, p.sp - PHYSICS.RUN_SP_DRAIN * drainMul * dt);
      p.spRegenDelay = PHYSICS.SP_REGEN_DELAY;
      if (p.sp <= 0) {
        p.exhausted = true;
        p.running = false;
        p.runGrace = 0;
      }
    } else if (p.spRegenDelay > 0) {
      p.spRegenDelay = Math.max(0, p.spRegenDelay - dt);
    } else {
      if (p.sp < p.maxSp) {
        p.sp = Math.min(p.maxSp, p.sp + PHYSICS.SP_REGEN_RATE * dt);
      }
      if (p.exhausted && p.sp >= p.maxSp * PHYSICS.EXHAUSTED_RECOVER_RATIO) {
        p.exhausted = false;
      }
    }
  }

  // HP・MP自然回復
  if (p.hp < p.maxHp) {
    p.hp = Math.min(p.maxHp, p.hp + PHYSICS.HP_REGEN_RATE * dt);
  }
  if (p.mp < p.maxMp) {
    p.mp = Math.min(p.maxMp, p.mp + PHYSICS.MP_REGEN_RATE * dt);
  }

  // スイングタイマー減衰
  if (p.swingAnim > 0) {
    p.swingAnim = Math.max(0, p.swingAnim - dt);
  }

  // 走り土煙・足音タイミング（接地中＋非水中＋移動中＋非ダッシュ中）
  if (p.onGround && !p.inWater && Math.abs(p.vx) > 15 && !isDashing) {
    p.stepTimer -= dt;
    if (p.stepTimer <= 0) {
      p.stepTimer = p.running ? PHYSICS.STEP_INTERVAL_RUN : PHYSICS.STEP_INTERVAL_WALK;
      if (p.running) {
        events.runDust = true;
      }
    }
  }

  // アニメーション状態＆位相更新（character-motion-params.md §5）
  if (isDashing) {
    p.animState = "dash";
  } else if (p.inWater) {
    p.animState = "swim";
    p.animPhase += 7.5 * dt;
  } else if (!p.onGround) {
    p.animState = p.vy < 0 ? "jump_up" : "fall";
    p.animPhase += 2.5 * dt;
  } else if (Math.abs(p.vx) > 15) {
    p.animState = p.running ? "run" : "walk";
    p.animPhase += (p.running ? 16.5 : 10.5) * dt;
  } else {
    p.animState = "idle";
    p.animPhase += 2.5 * dt;
  }

  return events;
}


