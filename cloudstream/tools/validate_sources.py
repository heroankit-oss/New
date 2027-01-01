#!/usr/bin/env python3
import json
import pathlib
import sys

root = pathlib.Path(__file__).resolve().parent.parent
module = root / "soryn"
assets = module / "src/main/assets"
problems = []

source_path = assets / "core/source.json"
try:
    source = json.loads(source_path.read_text())
except Exception as exc:
    problems.append(f"netmirror: source.json unreadable: {exc}")
    source = {}

for field in ("id", "name", "baseUrl"):
    if not isinstance(source.get(field), str) or not source[field].strip():
        problems.append(f"netmirror: source.json missing '{field}'")
if not isinstance(source.get("version"), int) or isinstance(source.get("version"), bool) or source.get("version", 0) < 1:
    problems.append("netmirror: source.json version must be a positive integer")
if not isinstance(source.get("variants"), list) or not source["variants"]:
    problems.append("netmirror: source.json needs at least one variant")
else:
    ids = set()
    for variant in source["variants"]:
        if not isinstance(variant, dict) or not variant.get("id") or not variant.get("name"):
            problems.append("netmirror: variant without id or name")
            continue
        if variant["id"] in ids:
            problems.append(f"netmirror: duplicate variant '{variant['id']}'")
        ids.add(variant["id"])
        if variant.get("config", {}).get("providerId") != variant["id"]:
            problems.append(f"netmirror: variant '{variant['id']}' has a mismatched providerId")

for name in ("source.json", "catalog.js", "stream.js"):
    path = assets / "core" / name
    if not path.is_file() or not path.read_text().strip():
        problems.append(f"netmirror: missing or empty core/{name}")

for path in (
    root / "shared/assets/shim/shim-common.js",
    root / "shared/src/soryn/main/assets/shim/contract-soryn.js",
):
    if not path.is_file() or not path.read_text().strip():
        problems.append(f"netmirror: missing shared shim {path.relative_to(root)}")

if problems:
    sys.exit("ERROR:\n  " + "\n  ".join(problems))
print("netmirror: source ok")
