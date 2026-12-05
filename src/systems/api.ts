import type { WorldAction } from "../world/types";

/**
 * 将来の Azure バックエンド / マルチプレイ同期用の通信モジュール枠。
 * v0.1 ではローカル実行のみ。マルチ化時はここに WebSocket / REST 接続を実装する。
 */
export interface MultiplayerTransport {
  readonly connected: boolean;
  sendAction(action: WorldAction): void;
}

export const localTransport: MultiplayerTransport = {
  connected: false,
  sendAction(_action: WorldAction) {
    // v0.1: ローカル専用（送信なし）
  },
};
