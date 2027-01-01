#!/usr/bin/env python3
import hashlib, json, sys, zipfile

REQUIRED = [
    "manifest.json", "classes.dex", "assets/core/source.json", "assets/core/catalog.js",
    "assets/core/stream.js", "assets/sources.lock.json", "assets/shim/shim-common.js",
    "assets/shim/contract-soryn.js",
    "assets/fonts/inter-regular.ttf", "assets/fonts/inter-medium.ttf", "assets/fonts/inter-bold.ttf",
]
bad = 0
for path in sys.argv[1:]:
    z = zipfile.ZipFile(path)
    names = set(z.namelist())
    missing = [r for r in REQUIRED if r not in names]
    lock_problems = []
    if "assets/sources.lock.json" in names and "classes.dex" in names:
        lock_bytes = z.read("assets/sources.lock.json")
        lock_hash = hashlib.sha256(lock_bytes).hexdigest()
        if lock_hash.encode() not in z.read("classes.dex"):
            lock_problems.append("lock hash not embedded in classes.dex")
        for rel, digest in json.loads(lock_bytes)["files"].items():
            entry = "assets/" + rel
            if entry not in names:
                lock_problems.append(f"lock entry missing: {rel}")
            elif hashlib.sha256(z.read(entry)).hexdigest() != digest:
                lock_problems.append(f"lock hash mismatch: {rel}")
    missing += lock_problems
    rhino = [n for n in names if n.startswith("org/mozilla/")]
    if missing or rhino:
        bad += 1
        print(f"FAIL {path}: missing={missing[:5]} rhino_classes={len(rhino)}")
    else:
        print(f"ok {path} ({len(names)} entries)")
sys.exit(1 if bad or len(sys.argv) < 2 else 0)
