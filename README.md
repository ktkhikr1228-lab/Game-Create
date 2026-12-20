# mining-craft-game（仮）

実在の鉱物を掘って、精錬して、配合比を変えて自作の合金を作る、2D採掘・クラフトゲーム（Terraria風）の企画repo。いまは企画と試作の段階。

## どんなゲームか
- **根底の方針は「自由気ままに」**。メインの目的は置かず、掘る・作る・寄り道するのを好きに楽しむ。町の再興や「深くなるほど世界が変わっていく謎」は、やってもやらなくてもいい要素
- **合金が主役**。実在の鉱物（孔雀石・錫石・赤鉄鉱など）を掘って精錬し、配合を変えて合金を作る。たとえば銅の剣では弾かれる硬い敵が出て、川底で錫石を探し、初めての青銅を作って越える
- 合金の性能は6つの軸（1〜100が目安）で表し、配合や手間で伸ばせる。100を超えるのは手間のかかるやり込み要素
- 武器・道具はすべてパーツ式（主パーツ・持ち手・核）。クラス固定なしで、誰でもどの武器も使える
- 序盤〜中盤は実在の素材が主役で、進むほどオリジナル鉱石が増える

くわしくは企画の正本 [`docs/design.md`](docs/design.md) を参照。

## 試作で遊ぶ
ブラウザで開くだけで遊べる（インストール不要）。

**▶ [試作の入口](https://raw.githack.com/ktkhikr1228-lab/Game-Create/main/prototype/index.html?ref=main)**

**▶ [SMELTERIA v0.1 をすぐ遊ぶ](https://raw.githack.com/ktkhikr1228-lab/Game-Create/main/prototype/smelteria-v01-playtest.html)**（本番の最初の版。1ファイルにまとめた試遊用ビルド）

おすすめは SMELTERIA v0.1：地上から掘り進んで銅と錫の鉱石を集め、石炭で焼き、るつぼで配合して青銅のツルハシを作るところまで遊べる。入口のページには、それより前の試作（「青銅の剣の場面」など）も並んでいる。

- 前の試作は「確かめるための使い捨て」。本番（SMELTERIA）は別に作り直している
- 試作の一部は Phaser（CDNから読み込み）を使っている。外部の素材は [`THIRD_PARTY.md`](THIRD_PARTY.md) に記録

## 本番の技術
- **TypeScript + Vite + HTML5 Canvas**（2026-11-29 に決定。試作で使った Phaser は本番に使わない）
- 遊ぶのはブラウザ（PC向けの軽量配信が主）
- 出力は純粋な静的ファイル（`dist/`）で、どの静的ホスティングにもそのまま載せられる構成にする（相対パス運用、`localStorage` のキーにゲーム名を付ける、将来のAPI通信は専用モジュールに分ける）
- 決めた理由と却下した案（Godot 4・Unity WebGL など）は [`docs/decisions.md`](docs/decisions.md) に残している

## 企画の進め方
- 最終判断はオーナー（人間）が行う。AIは提案・批評・整理・実装をする役
- [`docs/design.md`](docs/design.md)：企画の正本。項目ごとに `確定` / `案` / `未決` の状態を付けている
- [`docs/decisions.md`](docs/decisions.md)：決定ログ。いつ・何を・なぜ決めたか、と**却下した案**を残す
- 現実の鉱物・冶金の話（`【現】`）とゲーム独自の効果（`【ゲ】`）を分けて議論する。ゲーム内の文章は、その世界の住人の言葉で書く（ルールは [`AGENTS.md`](AGENTS.md)）

### AIとの仕組み（GitHub Actions）
| 仕組み | 何をするか |
|---|---|
| AI会議 | Claude・GPT・Gemini の3モデルが、Issue上で順に意見を書き、2周目で反論・補足し、最後にまとめ役が「オーナーに決めてほしいこと」を整理する。オーナーが開いたときだけ動く |
| Gemini PRレビュー | PRに `@gemini-cli /review` とコメントすると、Geminiが差分を読んでレビューを1つのコメントで返す |
| Gemini PR作成 | Issueに `@gemini-cli /pr` とコメントすると、Geminiが依頼どおりにファイルを変えたPRを作る。マージするかはオーナーが決める |

- どれもオーナーだけが呼べる。AIにはリポジトリを直接操作する道具を持たせず、返ってきた文章や変更をワークフローが投稿する
- 仕組みは `.github/workflows/` と `tools/`（Python標準ライブラリだけ。テスト付き）
- 詳しい使い方と準備は、下の「運用メモ」

---

# 運用メモ（セットアップの詳細）

## 本番フロントエンド（ビルド・デプロイ）
本番のゲーム本体（SMELTERIA）は **リポジトリのルート直下** にある（`package.json` / `vite.config.ts` / `index.html` / `src/`）。TypeScript + Vite + HTML5 Canvas で、ビルドすると静的ファイルだけが `dist/` に出る。

```bash
npm install      # 依存を入れる（CI なら npm ci）
npm run build    # 型チェック（tsc）→ vite build。dist/ に静的ファイルが出力される
npm run preview  # 任意：dist/ をローカルで確認
```

- 必要なもの：Node.js 18 以上（20 / 22 で確認）
- デプロイは `dist/` の中身をそのまま静的ホスティングに置くだけ。サーバー側の処理は不要
- `base: './'`（相対パス）なので、ドメイン直下でもサブディレクトリでも動く
- 環境変数は今のところ不要。将来使う場合も `.env` / `.env.local` はコミットしない（`.gitignore` 済み）
- `node_modules/` と `dist/` は Git に入れない（`.gitignore` 済み）

## 構成
| パス | 中身 |
|---|---|
| `package.json` / `vite.config.ts` / `index.html` / `src/` | 本番フロントエンド（上の「本番フロントエンド」参照） |
| `docs/design.md` | 企画の正本（コンセプト・方針・鉱物候補・未決事項） |
| `docs/decisions.md` | 決定ログ（いつ・何を・なぜ決めたか） |
| `AGENTS.md` | AI参加者の共通ルール（Codex / ChatGPT が読む） |
| `CLAUDE.md` | AGENTS.md を読み込むだけ（Claude が読む） |
| `GEMINI.md` | AGENTS.md を読み込むだけ（Gemini CLI が読む） |
| `.github/ISSUE_TEMPLATE/meeting.md` | 会議用Issueテンプレート |
| `.github/workflows/claude.yml` | Issueで @claude を呼べるようにするAction（いまは停止中） |
| `.github/workflows/ai-meeting.yml` | AI会議 |
| `.github/workflows/gemini-review.yml` | Gemini PRレビュー |
| `.github/workflows/gemini-pr.yml` | Gemini PR作成 |
| `tools/` | 上のワークフローが使うPythonスクリプトとテスト |
| `prototype/` | ブラウザで遊べる使い捨ての試作（入口は `index.html`） |
| `THIRD_PARTY.md` | 外部の素材・ライブラリの記録 |

## 会議の回し方
1. 「会議」テンプレートでIssueを立てる
2. 本文末尾、またはコメントで `@claude` と `@codex` を呼ぶ
3. 2周目は「相手の意見に反論・補足して」とコメントで再度呼ぶ
4. 決めたことを自分で `docs/decisions.md` → `docs/design.md` に反映してIssueを閉じる

## AI会議(AI同士の自動会議)
Claude・GPT・Geminiの3モデルが、Issue上で順に意見を書き、2周目で反論・補足し、最後にまとめ役が「オーナーに決めてほしいこと」を整理する。オーナーが開いたときだけ動く(自動では動かない)。

### 開き方
1. Actions タブ →「AI会議」→「Run workflow」
2. 必要なら入力する(すべて空でも開ける)
   - 議題：空なら「議題」ラベルの付いた開いたIssue → `docs/design.md` の未決事項のうち、まだ会議していないもの、の順で自動で選ぶ
   - Issue番号：続きの会議をするとき
   - 周回数：1〜3(既定2)
3. 数分後、`AI会議` ラベルのIssueにコメントが並ぶ。決めたことは、今までどおり自分で `docs/decisions.md` → `docs/design.md` に反映して閉じる

### 準備(最初の1回)
Settings → Secrets and variables → Actions で登録する。
| 種類 | 名前 | 中身 |
|---|---|---|
| Secret | `AI_API_BASE` | OpenAI互換APIの入口(`…/v1` まで) |
| Secret | `AI_API_KEY` | APIキー |
| Variable | `AI_KEY_HEADER` | キーを渡すヘッダー名(`Authorization` 以外のときだけ) |
| Variable | `AI_MODELS` | 任意。`表示名=モデルID` をカンマ区切り(省略時は Claude / GPT / Gemini) |
| Variable | `AI_SUMMARY_EFFORT` | 任意。まとめ役のときだけ使うエフォート(例：`high`) |
| Secret | `GEMINI_API_KEY` など | 任意。ゲートウェイを通さず公式APIを使うときの、その会社のキー(`GEMINI_API_KEY` / `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `MISTRAL_API_KEY`) |
| Variable | `AI_CALL_INTERVAL` | 任意。呼び出しの間に空ける秒数(既定15)。混雑で参加できないモデルが多いときに増やす |
| Variable | `AI_STREAM` | 任意。`0` にすると、返答を少しずつ受け取る方式(ストリーミング)を使わない。既定は使う |

- 公式APIを直接使う：`AI_MODELS` のモデルIDの前に会社名を付ける。例：`Claude=claude-opus-5.5,GPT=gpt-6.1-sol,Gemini=gemini:gemini-4-neon`(GeminiだけGoogleの公式API、ほかはゲートウェイ)。付けられるのは `gemini:` `openai:` `anthropic:` `mistral:`。全員を公式APIにすれば、`AI_API_BASE` / `AI_API_KEY` は要らない
- Geminiの公式APIのキーは Google AI Studio で発行する(AI Pro のログインは使わない)
- 考える量(エフォート)：`AI_MODELS` のモデルIDの後ろに `@low` `@medium` `@high` などを付ける。例：`Claude=claude-opus-5.5@medium,GPT=gpt-6.1-sol@medium,Gemini=gemini:gemini-4-argon@medium`。下げると、費用(Geminiの公式API)と時間切れ(ゲートウェイの504など)が減る。まとめ役だけ上げたいときは `AI_SUMMARY_EFFORT=high`。付けなければモデルの既定のまま。エフォートに対応していない入口だとエラーになるので、そのときはそのモデルだけ外す
- 仕組み：`.github/workflows/ai-meeting.yml` と `tools/ai_meeting.py`(Python標準ライブラリだけ)
- AIはIssueにコメントするだけで、ファイルは変更しない(ワークフローの権限も読み取りのみ)
- キーが受け付けられないときは、Issueを作らずに止まる
- 予備のモデル：`AI_MODELS` で `|` の後ろに書くと、前のモデルが答えられないときに使う。例：`Claude=claude-opus-5.5|anthropic:claude-opus-5-5`(ゲートウェイがだめなら公式API。予備の会社のキーも Secrets に要る)
- 返答はストリーミングで受け取る(返答が全部できるまで黙って待つと、ゲートウェイが待ちきれずに504を返すため)。ストリーミングを受け付けない入口なら、自動で使わない方式に切り替える
- 混雑(429)や時間切れ(504など)のときは、15秒・45秒あけて最大2回までやり直す。失敗の理由(制限の種類・残り回数・エラー本文の頭。キーは伏せ字)をログに出す
- それでも答えられなかった席は、その周のほかの席のあとに1回だけ頼み直す。それでもだめなら、その会議ではもう呼ばない(待ち時間を無駄にしない)
- 参加できなかった回は、まとめに1行だけ残す(失敗のコメントは書かない)
- 1周目に誰も答えられなければ、Issueを作らずに止まる。少し時間をおいて開き直す

## セットアップ
### Claude（@claude）
1. https://github.com/apps/claude をrepoにインストール
2. repoの Settings → Secrets and variables → Actions に認証情報を登録
   - APIキーを使う場合：`ANTHROPIC_API_KEY`
   - Claudeのサブスクを使う場合：ローカルで `claude setup-token` を実行して得たトークンを `CLAUDE_CODE_OAUTH_TOKEN` として登録
3. `.github/workflows/claude.yml` で使う方の行を有効にする

### Codex（@codex）
1. ChatGPT の Codex でGitHubを接続（ChatGPT Codex Connector をrepoに許可）
2. Codex cloud の環境をこのrepoで作成
3. Issue / PR のコメントで `@codex` を呼ぶ

### Gemini
Geminiの席。サブスク（Google AI Pro）とAPIキーは、使える場所が違うので注意。

- **ルールの読み込み**：Gemini CLI は `GEMINI.md` を読む。`GEMINI.md` は `AGENTS.md` を読み込むだけのファイルなので、ルールは `AGENTS.md` だけを直せばよい
- **会議での使い方（手動）**：Geminiアプリに、Issueの本文と `AGENTS.md` を貼って答えをもらい、「Gemini の意見（オーナーが転記）」としてIssueにコメントする
- **公式の道具（サブスクのログインでOK）**：Geminiアプリ、Gemini CLI、Antigravity、Jules
- **それ以外の道具やAI会議から呼ぶとき**：Google AI Studio で発行した **APIキー** を使う（AI Pro の毎月のGoogle Cloudクレジットが使える。最初に前払いが必要）
- **やってはいけないこと**：AI Pro のログイン（OAuth）や、Gemini CLI の認証ファイルを、ほかのツールや GitHub の Secrets に渡すこと。Googleの規約違反になり、アカウントが止められることがある

### Gemini PRレビュー（GitHub Actions）
PRに `@gemini-cli /review` とコメントすると、GeminiがそのPRをレビューして、結果を1つのコメントで返す。

- 呼べるのはオーナーだけ。ほかの人が書いても動かない
- Geminiには道具を持たせない。差分と企画の資料を渡して、返ってきた文章をワークフローが投稿するだけ（コードの変更やpushはしない）
- `/review` の後ろに、見てほしい点を書ける。例：`@gemini-cli /review 崩落の計算が重くないか見て`
- 準備：Settings → Secrets に `GEMINI_API_KEY`（Google AI Studio で発行したAPIキー）を登録する。AI会議でGeminiを公式APIにするときと同じキーでよい
- 任意：Variables の `GEMINI_MODEL` で使うモデルを指定できる（空なら `gemini-4-argon`。`gemini-4-argon@medium` のようにエフォートも付けられる）
- 費用：APIの従量課金。AI Studio で前払い（最低 $5）が必要で、Google Cloud のクレジットはそのあとに使える
- 仕組み：`.github/workflows/gemini-review.yml` と `tools/pr_review.py`

### Gemini PR作成（GitHub Actions）
Issueに `@gemini-cli /pr` とコメントすると、GeminiがそのIssueの依頼どおりにファイルを変更して、PRを作る。

- 呼べるのはオーナーだけ。PRは自動ではマージしない（取り込むかはオーナーが決める）
- Geminiには道具を持たせない。Issueのやり取りと企画の資料・関係するファイルを渡し、返ってきた「ファイルの新しい全文」をスクリプトが書き込む。コミット・push・PR作成はワークフローが行う
- `/pr` の後ろに、追加の指示を書ける。例：`@gemini-cli /pr 図鑑の文だけ直して`
- 変更できないもの：`.github/` の中（GITHUB_TOKEN にワークフローを変える権限がないため）。1回に変更できるのは30ファイルまで
- Geminiが変更を作らなかったとき（依頼があいまい・決定と矛盾するなど）は、理由や質問をIssueにコメントする
- 準備：PRレビューと同じ `GEMINI_API_KEY` に加えて、Settings → Actions → General → Workflow permissions の「Allow GitHub Actions to create and approve pull requests」をオンにする
- 注意：このワークフローが作ったPRでは、ほかのワークフローは自動で動かない。レビューはPRに `@gemini-cli /review` とコメントして頼む
- 仕組み：`.github/workflows/gemini-pr.yml` と `tools/gemini_pr.py`

### ChatGPT（チャットで読むだけ）
- ChatGPT の設定でGitHubを接続し、このrepoへのアクセスを許可
