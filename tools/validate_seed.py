#!/usr/bin/env python3
"""Validér Resources/places_seed.json.

Kører offline (ingen netværk) og bekræfter at det bundtede startdatasæt har
det format som Swift-laget (StednavneCore.PlaceStore) forventer:

- gyldig JSON med et "places"-array og et "attribution"-felt (licenskrav),
- hver post har ikke-tomt "name" og en gyldig "status",
- ingen dubletnavne (så kollisionsfilteret i FakeNameGenerator har et rent korpus).

Afslutter med kode 0 ved succes, 1 ved fejl, og udskriver en optælling
pr. status og type. Køres: python3 Tools/validate_seed.py
"""
from __future__ import annotations

import json
import sys
from collections import Counter
from pathlib import Path

VALID_STATUS = {"suAutoriseret", "officielt", "uofficielt"}
SEED_PATH = Path(__file__).resolve().parent.parent / "data" / "places_seed.json"


def main() -> int:
    if not SEED_PATH.exists():
        print(f"FEJL: finder ikke {SEED_PATH}")
        return 1

    try:
        data = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"FEJL: ugyldig JSON i {SEED_PATH.name}: {exc}")
        return 1

    errors: list[str] = []

    if not data.get("attribution"):
        errors.append("mangler 'attribution' (kreditering er et licenskrav)")

    places = data.get("places")
    if not isinstance(places, list) or not places:
        print("FEJL: 'places' skal være et ikke-tomt array")
        return 1

    seen: set[str] = set()
    status_count: Counter[str] = Counter()
    type_count: Counter[str] = Counter()

    for i, place in enumerate(places):
        where = f"post #{i}"
        name = place.get("name") if isinstance(place, dict) else None
        if not isinstance(name, str) or not name.strip():
            errors.append(f"{where}: tomt eller manglende 'name'")
            continue
        where = f"'{name}'"

        status = place.get("status")
        if status not in VALID_STATUS:
            errors.append(f"{where}: ugyldig status {status!r} (skal være en af {sorted(VALID_STATUS)})")
        else:
            status_count[status] += 1

        type_count[place.get("type", "(uden type)")] += 1

        key = name.strip().casefold()
        if key in seen:
            errors.append(f"{where}: dubletnavn")
        seen.add(key)

    if errors:
        print(f"VALIDERING FEJLEDE — {len(errors)} problem(er):")
        for err in errors:
            print(f"  - {err}")
        return 1

    print(f"OK: {len(places)} ægte stednavne, alle felter gyldige, ingen dubletter.")
    print("\nFordeling pr. status:")
    for status in ("suAutoriseret", "officielt", "uofficielt"):
        print(f"  {status:>14}: {status_count.get(status, 0)}")
    print("\nFordeling pr. type:")
    for typ, count in type_count.most_common():
        print(f"  {typ:>14}: {count}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
