# 外部の素材・ライブラリ

本リポジトリで使用している外部ライブラリ・ツール一覧です（`AGENTS.md` 準拠）。
本番フロントエンド（SMELTERIA v0.1）の描画・物理・ドット絵は HTML5 Canvas API + TypeScript による自作実装であり、外部の画像・音声・フォント素材は使用していません。

| 名前 | 使っている場所・用途 | 入手元 | ライセンス |
|---|---|---|---|
| Phaser 4.2.1 | `prototype/phaser-check.html`・`prototype/phaser-sandbox.html`・`prototype/phaser-bronze-scene.html`（CDNから読み込み。repoには入れていない） | https://phaser.io / https://cdn.jsdelivr.net/npm/phaser@4.2.1/ | MIT（Copyright (c) Richard Davey, Phaser Studio Inc.） |
| TypeScript (`^5.6.3`) | 本番ビルド環境（型チェック・トランスパイル） | https://github.com/microsoft/TypeScript (npm: `typescript`) | Apache-2.0 |
| Vite (`^5.4.11`) | 本番ビルド環境（開発サーバ・静的バンドル生成） | https://github.com/vitejs/vite (npm: `vite`) | MIT |
