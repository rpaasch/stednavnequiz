#!/usr/bin/env python3
"""Byg en enkelt selvstændig HTML-fil af PWA'en.

Inliner CSS, JavaScript (quiz.js + app.js) og datasættet i én fil, så appen kan
åbnes direkte (dobbeltklik) uden en webserver — nyttigt til hurtig deling og preview.
Den installerbare PWA er stadig multi-fil-versionen; dette er blot en bekvem kopi.

    python3 tools/build_standalone.py            # -> standalone.html (seed-data)
    python3 tools/build_standalone.py --full     # brug data/places_full.json hvis den findes
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def build(use_full: bool) -> Path:
    html = (ROOT / "index.html").read_text(encoding="utf-8")
    css = (ROOT / "styles.css").read_text(encoding="utf-8")
    quiz = (ROOT / "src" / "quiz.js").read_text(encoding="utf-8")
    app = (ROOT / "src" / "app.js").read_text(encoding="utf-8")

    data_file = ROOT / "data" / ("places_full.json" if use_full else "places_seed.json")
    if not data_file.exists():
        data_file = ROOT / "data" / "places_seed.json"
    data = json.loads(data_file.read_text(encoding="utf-8"))

    # Fjern modul-syntaks, så alt kan køre i ét klassisk <script>.
    quiz_inline = re.sub(r"\bexport\s+", "", quiz)
    app_inline = re.sub(r'^\s*import\s.*?;\s*$', "", app, flags=re.MULTILINE)

    combined = (
        "window.STEDNAVNE_DATA = " + json.dumps(data, ensure_ascii=False) + ";\n"
        + quiz_inline + "\n" + app_inline
    )

    # Erstat de eksterne referencer med inline-indhold.
    html = html.replace(
        '<link rel="stylesheet" href="styles.css" />',
        "<style>\n" + css + "\n</style>",
    )
    # str.replace (ikke re.sub) — re.sub ville fortolke \n i JS-koden som linjeskift.
    html = html.replace(
        '<script type="module" src="src/app.js"></script>',
        "<script>\n" + combined + "\n</script>",
    )
    # Fjern manifest/ikon-links (giver ikke mening i en enkelt fil).
    html = re.sub(r'\s*<link rel="manifest"[^>]*>', "", html)

    out = ROOT / "standalone.html"
    out.write_text(html, encoding="utf-8")
    print(f"Skrev {out} ({len(html):,} tegn, {len(data['places'])} stednavne)")
    return out


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--full", action="store_true", help="brug data/places_full.json hvis den findes")
    build(parser.parse_args().full)


if __name__ == "__main__":
    main()
