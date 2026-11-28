"""THIRD_PARTY.md の「名前」表に載っている名前が、どこで使われているかを調べる。

使い方: python3 tools/check_names.py
- src/ （本番のコード。まだない）に出てくれば「✅ 本番」
- prototype/ だけなら「🧪 試作のみ」
- どちらにもなければ「⬜ 企画のみ」
表の「実装」欄と違うものに ! を付けて出す。表の更新は手で行う。
部分一致で探すので、「黄銅」は「黄銅鉱」にも当たる。! が出たら目で確かめる。
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
TABLE = ROOT / "THIRD_PARTY.md"
EXTS = {".html", ".ts", ".js", ".json", ".css", ".md"}


def read_texts(folder):
    base = ROOT / folder
    if not base.is_dir():
        return {}
    return {
        p.relative_to(ROOT).as_posix(): p.read_text(encoding="utf-8", errors="ignore")
        for p in base.rglob("*")
        if p.is_file() and p.suffix in EXTS
    }


def name_rows(text):
    """「## 名前」から次の「## 」見出し（###は除く）までの表の行を返す。"""
    m = re.search(r"^## 名前.*?$(.*?)(?=^## (?!#)|\Z)", text, re.S | re.M)
    if not m:
        return []
    rows = []
    for line in m.group(1).splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 2 or not line.startswith("|") or set(cells[0]) <= set("-: ") or cells[0] == "名前":
            continue
        name = re.sub(r"[（(].*?[）)]", "", cells[0]).strip()
        rows.append((name, cells[1]))
    return rows


def main():
    rows = name_rows(TABLE.read_text(encoding="utf-8"))
    if not rows:
        print("THIRD_PARTY.md に「## 名前」の表が見つからない")
        return 1
    src, proto = read_texts("src"), read_texts("prototype")
    for name, listed in rows:
        in_src = [f for f, t in src.items() if name in t]
        in_proto = [f for f, t in proto.items() if name in t]
        if in_src:
            found, where = "✅ 本番", in_src
        elif in_proto:
            found, where = "🧪 試作のみ", in_proto
        else:
            found, where = "⬜ 企画のみ", []
        mark = " " if found.split()[0] in listed else "!"
        print(f"{mark} {name}: {found}（表は {listed}）{' ' + ', '.join(where[:3]) if where else ''}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
