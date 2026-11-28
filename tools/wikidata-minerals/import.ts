// Wikidata（CC0）から鉱物の一覧を取り出して、ゲームが読む data/minerals.json を作るスクリプト。
//
// 使い方（Node.js 22.18 以上。追加のパッケージは要らない）:
//   node tools/wikidata-minerals/import.ts
//   node tools/wikidata-minerals/import.ts --save-raw tmp/raw     # Wikidataの返事もそのまま保存する
//   node tools/wikidata-minerals/import.ts --offline tmp/raw      # 保存した返事から作り直す（通信しない）
//
// 何度実行してもよい。毎回 Wikidata から取り直して data/minerals.json を丸ごと書き直す。
// 手で直したいところは data/minerals-fixes.json に書く（取り直しても消えない）。
//
// ルール（AGENTS.md / THIRD_PARTY.md「鉱物データの出どころ」）:
// - まとめて取るのは Wikidata だけ。RRUFF・Mindat・IMAのリストからは取らない
// - 写真・説明文は取らない。名前・化学式・IMAの番号などの事実だけ
// - ゲーム独自の値（6軸・掘る硬さなど）はここに入れない。別のファイルで qid を使って結びつける

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ENDPOINT = "https://query.wikidata.org/sparql";
// 連絡先などの個人情報は入れない
const USER_AGENT = "GameCreateMineralImport/1.0 (hobby game data import; Node.js)";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const OUT_FILE = join(ROOT, "data/minerals.json");
const FIXES_FILE = join(ROOT, "data/minerals-fixes.json");

// 「鉱物種」（Q12089225）であるもの。下の問い合わせはどれもこの集合に対して聞く
const MINERAL = "?m wdt:P31 wd:Q12089225 .";

// 1回の問い合わせに全部の項目を入れると組み合わせで行が膨らんで時間切れになりやすいので、項目ごとに分けて聞く
const QUERIES: Record<string, string> = {
  labels: `SELECT ?m ?en ?ja WHERE {
    ${MINERAL}
    OPTIONAL { ?m rdfs:label ?en . FILTER(LANG(?en) = "en") }
    OPTIONAL { ?m rdfs:label ?ja . FILTER(LANG(?ja) = "ja") }
  }`,
  jaAliases: `SELECT ?m ?v WHERE {
    ${MINERAL}
    ?m skos:altLabel ?v . FILTER(LANG(?v) = "ja")
  }`,
  formula: `SELECT ?m ?v WHERE { ${MINERAL} ?m wdt:P274 ?v . }`,
  imaNumber: `SELECT ?m ?v WHERE { ${MINERAL} ?m wdt:P484 ?v . }`,
  imaSymbol: `SELECT ?m ?v WHERE { ${MINERAL} ?m wdt:P10113 ?v . }`,
  imaStatus: `SELECT ?m ?v WHERE {
    ${MINERAL}
    ?m wdt:P579 ?s .
    ?s rdfs:label ?v . FILTER(LANG(?v) = "en")
  }`,
  // 現実の性質（参考値）。ゲームの硬さとは別物
  mohs: `SELECT ?m ?v WHERE { ${MINERAL} ?m wdt:P1088 ?v . }`,
  density: `SELECT ?m ?v ?unit WHERE {
    ${MINERAL}
    ?m p:P2054/psv:P2054 ?node .
    ?node wikibase:quantityAmount ?v ; wikibase:quantityUnit ?u .
    OPTIONAL { ?u rdfs:label ?unit . FILTER(LANG(?unit) = "en") }
  }`,
};

type Binding = Record<string, { type: string; value: string; "xml:lang"?: string }>;
type SparqlResult = { results: { bindings: Binding[] } };

type Mineral = {
  qid: string;
  name: { en: string | null; ja: string | null; jaAliases: string[] };
  formula: string[];
  ima: { number: string[]; symbol: string[]; status: string[] };
  real: { mohs: string[]; densityGcm3: number[] };
};

function parseArgs(argv: string[]) {
  const args: { saveRaw?: string; offline?: string } = {};
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--save-raw") args.saveRaw = argv[++i];
    else if (argv[i] === "--offline") args.offline = argv[++i];
    else throw new Error(`知らないオプション: ${argv[i]}`);
  }
  return args;
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

async function runQuery(name: string, query: string): Promise<SparqlResult> {
  const url = `${ENDPOINT}?query=${encodeURIComponent(query)}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, {
      headers: { Accept: "application/sparql-results+json", "User-Agent": USER_AGENT },
    });
    if (res.ok) return (await res.json()) as SparqlResult;
    // 混雑（429）や一時的な失敗（5xx）は少し待ってやり直す
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= 4) {
      throw new Error(`${name}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
    }
    const wait = Number(res.headers.get("retry-after")) * 1000 || attempt * 10_000;
    console.warn(`${name}: HTTP ${res.status}、${wait / 1000}秒待ってやり直す`);
    await sleep(wait);
  }
}

function qidOf(b: Binding): string {
  return b.m.value.replace("http://www.wikidata.org/entity/", "");
}

function pushUnique<T>(list: T[], v: T) {
  if (!list.includes(v)) list.push(v);
}

function build(raw: Record<string, SparqlResult>): Map<string, Mineral> {
  const map = new Map<string, Mineral>();
  const get = (qid: string) => {
    let m = map.get(qid);
    if (!m) {
      m = {
        qid,
        name: { en: null, ja: null, jaAliases: [] },
        formula: [],
        ima: { number: [], symbol: [], status: [] },
        real: { mohs: [], densityGcm3: [] },
      };
      map.set(qid, m);
    }
    return m;
  };

  for (const b of raw.labels.results.bindings) {
    const m = get(qidOf(b));
    if (b.en) m.name.en = b.en.value;
    if (b.ja) m.name.ja = b.ja.value;
  }
  // labels に出てこないもの（ありえないはずだが）は一覧に足さない
  const each = (key: string, fn: (m: Mineral, b: Binding) => void) => {
    for (const b of raw[key].results.bindings) {
      const m = map.get(qidOf(b));
      if (m) fn(m, b);
    }
  };
  each("jaAliases", (m, b) => pushUnique(m.name.jaAliases, b.v.value));
  each("formula", (m, b) => pushUnique(m.formula, b.v.value));
  each("imaNumber", (m, b) => pushUnique(m.ima.number, b.v.value));
  each("imaSymbol", (m, b) => pushUnique(m.ima.symbol, b.v.value));
  each("imaStatus", (m, b) => pushUnique(m.ima.status, b.v.value));
  each("mohs", (m, b) => pushUnique(m.real.mohs, b.v.value));
  each("density", (m, b) => {
    const unit = b.unit?.value ?? "";
    const v = Number(b.v.value);
    // g/cm³ と kg/m³ だけそろえて入れる。それ以外の単位は捨てる
    if (/gram per cubic centimetre/i.test(unit)) pushUnique(m.real.densityGcm3, v);
    else if (/kilogram per cubic metre/i.test(unit)) pushUnique(m.real.densityGcm3, v / 1000);
  });

  for (const m of map.values()) {
    m.name.jaAliases = m.name.jaAliases.filter((a) => a !== m.name.ja).sort();
    m.formula.sort();
    m.ima.number.sort();
    m.ima.symbol.sort();
    m.ima.status.sort();
    m.real.mohs.sort();
    m.real.densityGcm3.sort((a, b) => a - b);
  }
  return map;
}

// data/minerals-fixes.json の形:
//   { "Q12345": { "name": { "ja": "手で確かめた日本語名" }, "formula": ["..."] }, ... }
// 書いた項目だけ上書きする。IMAのリストで確かめたときは、どこで確かめたかを "note" に書いておく
async function applyFixes(map: Map<string, Mineral>): Promise<number> {
  let text: string;
  try {
    text = await readFile(FIXES_FILE, "utf8");
  } catch {
    return 0;
  }
  const fixes = JSON.parse(text) as Record<string, any>;
  let n = 0;
  for (const [qid, fix] of Object.entries(fixes)) {
    if (qid.startsWith("_")) continue; // "_説明" などのメモ用
    const m = map.get(qid);
    if (!m) {
      console.warn(`fixes: ${qid} は今回の取り込みに無い（Wikidata側で消えた？）`);
      continue;
    }
    if (fix.name) Object.assign(m.name, fix.name);
    if (fix.formula) m.formula = fix.formula;
    if (fix.ima) Object.assign(m.ima, fix.ima);
    n++;
  }
  return n;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const raw: Record<string, SparqlResult> = {};

  for (const [name, query] of Object.entries(QUERIES)) {
    if (args.offline) {
      raw[name] = JSON.parse(await readFile(join(args.offline, `${name}.json`), "utf8"));
    } else {
      console.log(`問い合わせ中: ${name}`);
      raw[name] = await runQuery(name, query);
      await sleep(1500); // 相手の負担を減らすため、間を空ける
    }
    console.log(`  ${name}: ${raw[name].results.bindings.length} 行`);
    if (args.saveRaw) {
      await mkdir(args.saveRaw, { recursive: true });
      await writeFile(join(args.saveRaw, `${name}.json`), JSON.stringify(raw[name]));
    }
  }

  const map = build(raw);
  const fixed = await applyFixes(map);
  // 並びは qid の番号順（どこかの一覧の並びを写さないため、また差分を見やすくするため）
  const minerals = [...map.values()].sort((a, b) => Number(a.qid.slice(1)) - Number(b.qid.slice(1)));

  const count = (f: (m: Mineral) => boolean) => minerals.filter(f).length;
  const coverage = {
    total: minerals.length,
    withJa: count((m) => !!m.name.ja),
    withoutJa: count((m) => !m.name.ja),
    withEn: count((m) => !!m.name.en),
    withFormula: count((m) => m.formula.length > 0),
    withImaNumber: count((m) => m.ima.number.length > 0),
    withImaSymbol: count((m) => m.ima.symbol.length > 0),
    withMohs: count((m) => m.real.mohs.length > 0),
    withDensity: count((m) => m.real.densityGcm3.length > 0),
    fixedByHand: fixed,
  };

  const out = {
    _about: {
      source: "Wikidata (https://www.wikidata.org)",
      license: "CC0 1.0（Wikidataのデータ）。記録は THIRD_PARTY.md「鉱物データの出どころ」",
      retrieved: new Date().toISOString().slice(0, 10),
      selection: "instance of (P31) mineral species (Q12089225)",
      fields:
        "name.en/ja/jaAliases=ラベル, formula=P274, ima.number=P484, ima.symbol=P10113, ima.status=P579, real.mohs=P1088, real.densityGcm3=P2054",
      note: "real.* は現実の参考値。ゲームの硬さ・6軸の値はここに入れない。手直しは data/minerals-fixes.json",
      generator: "tools/wikidata-minerals/import.ts",
      coverage,
    },
    minerals,
  };

  await mkdir(dirname(OUT_FILE), { recursive: true });
  // 1鉱物1行で書く（取り直したときの差分を読みやすくするため）
  const body = minerals.map((m) => "  " + JSON.stringify(m)).join(",\n");
  const text = `{\n "_about": ${JSON.stringify(out._about, null, 2).replace(/\n/g, "\n ")},\n "minerals": [\n${body}\n ]\n}\n`;
  JSON.parse(text); // 壊れたJSONを書かないための確認
  await writeFile(OUT_FILE, text);
  console.log(`\n書き出し: ${OUT_FILE}`);
  console.log(JSON.stringify(coverage, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
