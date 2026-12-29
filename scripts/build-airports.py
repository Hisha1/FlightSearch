"""Rebuild public/airports.json from OurAirports (public domain).

  curl -sO https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
  python3 scripts/build-airports.py airports.csv

Row format: [code, city, airport name, country code, size, state]
(size 2 = large, 1 = other; state only for the US and Canada)
"""
import csv, json, pathlib, re, sys

rows = []
for r in csv.DictReader(open(sys.argv[1], encoding="utf-8")):
    code = r["iata_code"]
    if not re.fullmatch(r"[A-Z]{3}", code) or r["scheduled_service"] != "yes":
        continue
    if r["type"] not in ("large_airport", "medium_airport", "small_airport"):
        continue
    city = re.sub(r"\s*\(.*?\)", "", r["municipality"]).strip() or r["name"]
    row = [code, city, r["name"], r["iso_country"], 2 if r["type"] == "large_airport" else 1]
    if r["iso_country"] in ("US", "CA"):
        row.append(r["iso_region"].split("-")[1])
    rows.append(row)
rows.sort()
out = pathlib.Path(__file__).parent.parent / "public" / "airports.json"
out.write_text("[\n" + ",\n".join(json.dumps(x, ensure_ascii=False, separators=(",", ":")) for x in rows) + "\n]\n", encoding="utf-8")
print(len(rows), "airports")
