#!/usr/bin/env python3
"""Hent den fulde Danske Stednavne-bunke fra DAWA og skriv places_full.json.

KØRES AF DIG på en maskine med åben netadgang — IKKE i appen. Appen bundter kun
den færdige JSON-fil, så der er ingen netværksafhængighed på run-tid.

    python3 tools/fetch_data.py --out data/places_full.json

Datakilde: DAWA (Danske Stednavne), api.dataforsyningen.dk — frie geografiske
data fra Klimadatastyrelsen. Kreditering påkrævet, ellers fri brug.

VIGTIGT om levetid: DAWA lukker 17. august 2026, og Danske Stednavne er ikke
opdateret siden september 2025 (statiske data). Hent derfor bunken ned i god tid
og bag den ind i appen — så er der hverken nøgler, netværk eller lukkedato at
forholde sig til.

Scriptet bruger kun Python-standardbiblioteket (ingen pip-install nødvendig).
Det streamer NDJSON linje for linje, så hele ~140k-bunken kan hentes uden at
fylde hukommelsen. Feltnavne mappes defensivt (flere mulige nøgler prøves),
fordi DAWA-schemaet kan variere lidt mellem endpoints — justér MAP-nøglerne
nedenfor hvis din DAWA-udgave bruger andre navne.
"""
from __future__ import annotations

import argparse
import json
import sys
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_BASE = "https://api.dataforsyningen.dk"
# Navn-centreret endpoint: ét objekt pr. stednavn med tilhørende navnestatus.
DEFAULT_PATH = "/stednavne2"
ATTRIBUTION = (
    "Frie geografiske data — Klimadatastyrelsen (DAWA / Danske Stednavne). "
    "Kreditering påkrævet, ellers fri brug."
)
VALID_STATUS = {"suAutoriseret", "officielt", "uofficielt"}


def _first(record: dict, keys: tuple[str, ...]) -> str | None:
    """Returnér den første ikke-tomme værdi blandt flere mulige nøgler.

    Understøtter både flade felter ("hovedtype") og et indlejret "sted"-objekt
    ({"sted": {"hovedtype": ...}}), så scriptet virker på tværs af DAWA-varianter.
    """
    for key in keys:
        val = record.get(key)
        if isinstance(val, str) and val.strip():
            return val.strip()
    sted = record.get("sted")
    if isinstance(sted, dict):
        for key in keys:
            val = sted.get(key)
            if isinstance(val, str) and val.strip():
                return val.strip()
    return None


def to_place(record: dict) -> dict | None:
    """Map en rå DAWA-post til appens schema, eller None hvis den er ubrugelig."""
    name = _first(record, ("navn", "primærtnavn", "betegnelse", "navnGrundform"))
    if not name:
        return None
    status = _first(record, ("navnestatus", "primærtnavnestatus", "status"))
    if status not in VALID_STATUS:
        status = "officielt"  # rimeligt default hvis feltet mangler/afviger
    place = {
        "name": name,
        "type": _first(record, ("hovedtype",)) or "Ukendt",
        "subtype": _first(record, ("undertype",)) or "",
        "status": status,
    }
    return place


def stream_ndjson(url: str):
    """Yield hver JSON-linje fra et DAWA NDJSON-svar (streamet)."""
    req = urllib.request.Request(url, headers={"Accept": "application/x-ndjson"})
    with urllib.request.urlopen(req, timeout=120) as resp:
        for raw in resp:
            line = raw.decode("utf-8").strip()
            if line:
                yield json.loads(line)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", default="data/places_full.json", help="output-fil")
    parser.add_argument("--base-url", default=DEFAULT_BASE, help="DAWA base-URL")
    parser.add_argument("--path", default=DEFAULT_PATH, help="endpoint-sti (fx /stednavne2 eller /steder)")
    parser.add_argument("--limit", type=int, default=0, help="stop efter N poster (0 = alle) — nyttigt til test")
    args = parser.parse_args()

    query = urllib.parse.urlencode({"format": "ndjson"})
    url = f"{args.base_url}{args.path}?{query}"
    print(f"Henter fra {url} …", file=sys.stderr)

    places: list[dict] = []
    seen: set[str] = set()
    skipped = 0
    try:
        for record in stream_ndjson(url):
            place = to_place(record)
            if place is None:
                skipped += 1
                continue
            key = place["name"].casefold()
            if key in seen:
                continue  # samme navn kan optræde mange steder — vi vil have unikke navne
            seen.add(key)
            places.append(place)
            if args.limit and len(places) >= args.limit:
                break
            if len(places) % 10000 == 0:
                print(f"  … {len(places)} unikke navne", file=sys.stderr)
    except urllib.error.URLError as exc:
        print(f"NETVÆRKSFEJL: {exc}. Kør scriptet et sted med adgang til {args.base_url}.", file=sys.stderr)
        return 1

    output = {"attribution": ATTRIBUTION, "places": places}
    with open(args.out, "w", encoding="utf-8") as fh:
        json.dump(output, fh, ensure_ascii=False, indent=0)

    by_status = {s: sum(1 for p in places if p["status"] == s) for s in sorted(VALID_STATUS)}
    print(
        f"Færdig: {len(places)} unikke navne skrevet til {args.out} "
        f"({skipped} poster sprunget over). Status: {by_status}",
        file=sys.stderr,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
