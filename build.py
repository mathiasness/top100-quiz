#!/usr/bin/env python3
"""Bundle the Top 100 quiz into one self-contained HTML file.

    python3 build.py          writes dist/top100.html
    python3 build.py --open   ...and opens it in your browser

Every *.txt file in categories/ becomes a category; README.md describes the format.
The output file needs nothing installed: copy it to any computer and double-click it.
"""
from __future__ import annotations

import json
import re
import sys
import webbrowser
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
CATEGORY_DIR = ROOT / "categories"
OUT = ROOT / "dist" / "top100.html"

BOARD_SIZE = 100
HEADER_KEYS = ("title", "description", "source", "updated", "match", "unit")
NUMBERED = re.compile(r"^(\d+)[.)]\s+(.*)$")


class CategoryError(Exception):
    pass


def parse_category(path: Path) -> dict:
    meta: dict[str, str] = {}
    items: list[dict] = []
    in_items = False
    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        where = f"{path.name}, line {lineno}"
        if not in_items:
            if line == "---":
                in_items = True
                continue
            key, sep, value = line.partition(":")
            key = key.strip().lower()
            if not sep or key not in HEADER_KEYS:
                raise CategoryError(f"{where}: expected 'key: value' ({', '.join(HEADER_KEYS)}) or '---'")
            meta[key] = value.strip()
            continue

        # The rank is the line's position, except that a tie repeats the number above it:
        # 16. Hasselbaink / 16. Son / 18. Keane.
        position = len(items) + 1
        rank = position
        numbered = NUMBERED.match(line)
        if numbered:
            rank = int(numbered.group(1))
            tie = bool(items) and rank == items[-1]["rank"]
            if rank != position and not tie:
                raise CategoryError(
                    f"{where}: numbered {rank}, but it is item {position} "
                    f"(a tie repeats the number of the line above)")
            line = numbered.group(2).strip()
        names_part, _, stat = line.partition(" = ")
        value, _, note = stat.partition(" = ")
        names = [name.strip() for name in names_part.split("|") if name.strip()]
        if not names:
            raise CategoryError(f"{where}: no name")
        items.append({"name": names[0], "aliases": names[1:], "rank": rank,
                      "value": value.strip(), "note": note.strip()})

    if not meta.get("title"):
        raise CategoryError(f"{path.name}: missing a 'title:' line")
    if len(items) < BOARD_SIZE:
        raise CategoryError(f"{path.name}: has {len(items)} items, needs at least {BOARD_SIZE}")
    match = meta.get("match", "names")
    if match not in ("names", "exact"):
        raise CategoryError(f"{path.name}: 'match:' must be 'names' or 'exact'")

    seen: dict[str, int] = {}
    for position, item in enumerate(items, start=1):
        key = item["name"].casefold()
        if key in seen:
            print(f"  warning: {path.name}: '{item['name']}' appears on lines {seen[key]} and {position} of the list")
        seen.setdefault(key, position)

    return {
        "id": path.stem,
        "title": meta["title"],
        "description": meta.get("description", ""),
        "source": meta.get("source", ""),
        "updated": meta.get("updated", ""),
        "match": match,
        "unit": meta.get("unit", ""),
        "items": items,
    }


def main() -> int:
    categories, problems = [], []
    for path in sorted(CATEGORY_DIR.glob("*.txt")):
        try:
            categories.append(parse_category(path))
        except CategoryError as err:
            problems.append(str(err))
    if problems:
        print("Fix these, then build again:\n  " + "\n  ".join(problems), file=sys.stderr)
        return 1
    if not categories:
        print(f"No categories found in {CATEGORY_DIR}", file=sys.stderr)
        return 1

    app_js = (SRC / "app.js").read_text(encoding="utf-8")
    if "</script" in app_js.lower():
        print("src/app.js must not contain '</script'", file=sys.stderr)
        return 1
    data = json.dumps(categories, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")
    html = (SRC / "template.html").read_text(encoding="utf-8")
    for placeholder, content in (
        ("/*__STYLE__*/", (SRC / "style.css").read_text(encoding="utf-8")),
        ("/*__DATA__*/", f"window.CATEGORIES = {data};"),
        ("/*__APP__*/", app_js),
    ):
        if html.count(placeholder) != 1:
            print(f"src/template.html must contain {placeholder} exactly once", file=sys.stderr)
            return 1
        html = html.replace(placeholder, content)

    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    noun = "category" if len(categories) == 1 else "categories"
    print(f"Built {OUT.relative_to(ROOT)} ({OUT.stat().st_size // 1024} KB) with {len(categories)} {noun}:")
    for cat in categories:
        inside = sum(1 for item in cat["items"] if item["rank"] <= BOARD_SIZE)
        tie = f", {inside} in the top {BOARD_SIZE} because of a tie" if inside > BOARD_SIZE else ""
        print(f"  {cat['title']}  ({len(cat['items'])} items{tie}, from {cat['id']}.txt)")
    if "--open" in sys.argv:
        webbrowser.open(OUT.as_uri())
    return 0


if __name__ == "__main__":
    sys.exit(main())
