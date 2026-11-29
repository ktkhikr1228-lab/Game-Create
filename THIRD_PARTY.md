# THIRD_PARTY.md

本リポジトリの SMELTERIA v0.1 ビルド環境で使用している外部ライブラリ・ツール一覧です（`AGENTS.md` 準拠）。
ゲーム本編の描画・物理・ドット絵はすべて HTML5 Canvas API + TypeScript による自作実装であり、外部のゲームエンジン・画像・音声・フォント素材は使用していません。

| 名前 | 用途 | 入手元 | ライセンス |
| :--- | :--- | :--- | :--- |
| TypeScript (`^5.6.3`) | 型チェック・トランスパイル | https://github.com/microsoft/TypeScript (npm: `typescript`) | Apache-2.0 |
| Vite (`^5.4.11`) | 開発サーバ・静的バンドル生成 | https://github.com/vitejs/vite (npm: `vite`) | MIT |
