#!/usr/bin/env python3
import hashlib
import json
import pathlib
import sys

root = pathlib.Path(__file__).resolve().parent.parent
module = root / "soryn"
own = module / "src/main/assets"
out = own / "sources.lock.json"
check = "--check" in sys.argv


def runtime_files(base):
    for path in sorted(base.rglob("*")):
        if path.is_file() and path.suffix in (".js", ".json") and path.name != "sources.lock.json":
            yield path


files = {}
for base in (own, root / "shared/src/soryn/main/assets", root / "shared/assets"):
    for path in runtime_files(base):
        files[path.relative_to(base).as_posix()] = hashlib.sha256(path.read_bytes()).hexdigest()

text = json.dumps({"version": 1, "files": files}, indent=2, sort_keys=True) + "\n"
if check:
    if not out.exists() or out.read_text() != text:
        sys.exit("sources.lock.json is stale for: netmirror - run tools/lock_sources.py")
    print(f"lock ok netmirror ({len(files)} files)")
else:
    out.write_text(text)
    print(f"wrote {out.relative_to(root)} ({len(files)} files)")
