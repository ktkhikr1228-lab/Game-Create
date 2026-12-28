// dist/ のビルド結果を1ファイルの試遊HTML（prototype/smelteria-v01-playtest.html）にまとめる
// 使い方: npm run build && node tools/build-playtest.mjs
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

const js = readdirSync("dist/assets").find((f) => f.endsWith(".js"));
if (!js) throw new Error("dist/assets に .js がありません。先に npm run build を実行してください");
const code = readFileSync(`dist/assets/${js}`, "utf8").replace(/<\/script/gi, "<\\/script");
const html = `<!doctype html>
<html lang="ja">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SMELTERIA v0.1 — 試遊ビルド</title>
</head>
<body>
  <div id="app"></div>
  <script type="module">
${code}
  </script>
</body>
</html>
`;
writeFileSync("prototype/smelteria-v01-playtest.html", html);
console.log(`prototype/smelteria-v01-playtest.html (${html.length} bytes)`);
