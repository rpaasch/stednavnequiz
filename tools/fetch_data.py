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

Teknik: /stednavne2 understøtter IKKE ndjson (giver 400). Vi bruger derfor
format=json og henter siderne via paginering (side/per_side), indtil en side er
kortere end per_side. Kun Python-standardbibliotek — ingen pip-install nødvendig.
Feltnavne mappes defensivt (flere mulige nøgler + evt. indlejret "sted"-objekt),
så justér MAP-nøglerne i to_place() hvis din DAWA-udgave bruger andre navne.
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

DEFAULT_BASE = "https://api.dataforsyningen.dk"
DEFAULT_PATH = "/stednavne2"  # navn-centreret: ét objekt pr. stednavn med navnestatus
ATTRIBUTION = (
    "Frie geografiske data — Klimadatastyrelsen (DAWA / Danske Stednavne). "
    "Kreditering påkrævet, ellers fri brug."
)
VALID_STATUS = {"suAutoriseret", "officielt", "uofficielt"}


def _first(record: dict, keys: tuple[str, ...]) -> str | None:
    """Første ikke-tomme værdi blandt flere mulige nøgler (også i indlejret "sted")."""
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
    sted = record.get("sted") if isinstance(record.get("sted"), dict) else record
    # Kommune (til afsløringen) — tag den første.
    kommuner = sted.get("kommuner") if isinstance(sted, dict) else None
    if isinstance(kommuner, list) and kommuner and isinstance(kommuner[0], dict):
        navn = kommuner[0].get("navn")
        if isinstance(navn, str) and navn.strip():
            place["kommune"] = navn.strip()
    # Koordinater (til danmarkskortet): visueltcenter = [lon, lat].
    center = sted.get("visueltcenter") if isinstance(sted, dict) else None
    if isinstance(center, list) and len(center) == 2:
        lon, lat = center
        if isinstance(lon, (int, float)) and isinstance(lat, (int, float)):
            place["lon"] = round(float(lon), 4)
            place["lat"] = round(float(lat), 4)
    return place


def fetch_page(base_url: str, path: str, params: dict, retries: int = 4) -> list[dict]:
    """Hent én side som JSON-array. Retry med backoff ved midlertidige netværksfejl."""
    url = f"{base_url}{path}?{urllib.parse.urlencode(params)}"
    delay = 2.0
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers={"Accept": "application/json"})
            with urllib.request.urlopen(req, timeout=120) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as exc:
            body = exc.read().decode("utf-8", "replace")[:300] if exc.fp else ""
            # 4xx er permanente (fx forkert parameter) — vis og stop.
            raise SystemExit(
                f"DAWA svarede HTTP {exc.code} på:\n  {url}\n  {body}\n"
                "Tjek endpoint/parametre (fx --hovedtype/--undertype)."
            )
        except urllib.error.URLError as exc:
            if attempt == retries - 1:
                raise SystemExit(f"NETVÆRKSFEJL mod {base_url}: {exc}")
            print(f"  netværksfejl, prøver igen om {delay:.0f}s …", file=sys.stderr)
            time.sleep(delay)
            delay *= 2
    return []


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--out", default="data/places_full.json", help="output-fil")
    parser.add_argument("--base-url", default=DEFAULT_BASE, help="DAWA base-URL")
    parser.add_argument("--path", default=DEFAULT_PATH, help="endpoint-sti (fx /stednavne2 eller /steder)")
    parser.add_argument("--per-side", type=int, default=1000, help="poster pr. side")
    parser.add_argument("--limit", type=int, default=0, help="stop efter ca. N unikke navne (0 = alle)")
    parser.add_argument("--hovedtype", default=None, help="valgfrit filter, fx Bebyggelse")
    parser.add_argument("--undertype", default=None, help="valgfrit filter, fx by")
    args = parser.parse_args()

    base_params = {"format": "json", "per_side": args.per_side}
    if args.hovedtype:
        base_params["hovedtype"] = args.hovedtype
    if args.undertype:
        base_params["undertype"] = args.undertype

    print(f"Henter fra {args.base_url}{args.path} (per_side={args.per_side}) …", file=sys.stderr)

    places: list[dict] = []
    seen: set[str] = set()
    skipped = 0
    side = 1
    while True:
        page = fetch_page(args.base_url, args.path, {**base_params, "side": side})
        if not page:
            break
        for record in page:
            place = to_place(record)
            if place is None:
                skipped += 1
                continue
            key = place["name"].casefold()
            if key in seen:
                continue  # samme navn optræder mange steder — vi vil have unikke navne
            seen.add(key)
            places.append(place)
        print(f"  side {side}: i alt {len(places)} unikke navne", file=sys.stderr)
        if args.limit and len(places) >= args.limit:
            break
        if len(page) < args.per_side:
            break  # sidste side
        side += 1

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
