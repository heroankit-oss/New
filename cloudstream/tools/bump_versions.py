#!/usr/bin/env python3
"""Raise a plugin's version when its build inputs differ from the last published build.

usage: bump_versions.py PREVIOUS.json OUTPUT.json
"""
import hashlib, json, pathlib, re, subprocess, sys

root = pathlib.Path(__file__).resolve().parent.parent
VERSION = re.compile(r'("version"\s*:\s*"?)(\d+)("?\s*[,}])')
SHARED_ALL = ("build.gradle.kts", "settings.gradle.kts", "gradle.properties",
              "gradle/libs.versions.toml", "shared/assets/")
ECLIPSIA_CORE = "shared/src/eclipsia/main/kotlin/com/eclipsia/core/"

tracked = subprocess.check_output(["git", "-C", str(root), "ls-files", "-z"]).decode().split("\0")
tracked = [f for f in tracked if f and (root / f).is_file()]

block = re.search(r"val commonCore = listOf\((.*?)\n\)",
                  (root / "gradle/shared-core.gradle.kts").read_text(), re.S)
common_core = [ECLIPSIA_CORE + n for n in re.findall(r'"([^"]+)"', block.group(1))]


def modules():
    mod = root / "soryn"
    if (mod / "build.gradle.kts").exists():
        yield mod


def describe(mod):
    rel = mod.relative_to(root).as_posix()
    inputs = [rel + "/", *SHARED_ALL]
    variant = re.search(r'extra\["coreVariant"\]\s*=\s*"(\w+)"', (mod / "build.gradle.kts").read_text()).group(1)
    inputs += [f"shared/src/{variant}/", "gradle/shared-core.gradle.kts", *common_core]
    return mod / "src/main/assets/core/source.json", inputs


def digest(inputs, version_file):
    h = hashlib.sha256()
    for f in sorted(tracked):
        if not any(f.startswith(i) if i.endswith("/") else f == i for i in inputs):
            continue
        if "/src/test/" in f or f.endswith("/sources.lock.json"):
            continue
        data = (root / f).read_bytes()
        if root / f == version_file:
            data = VERSION.sub(r"\g<1>0\g<3>", data.decode(), count=1).encode()
        h.update(f.encode() + b"\0" + hashlib.sha256(data).digest())
    return h.hexdigest()


previous_path, output_path = map(pathlib.Path, sys.argv[1:3])
text = previous_path.read_text() if previous_path.exists() else ""
previous = json.loads(text) if text.strip() else {}
state = {}
for mod in modules():
    key = mod.relative_to(root).as_posix()
    version_file, inputs = describe(mod)
    source = version_file.read_text()
    current = int(VERSION.search(source).group(2))
    sha = digest(inputs, version_file)
    old = previous.get(key)
    if old is None:
        version = current
    else:
        version = max(current, old["version"] + (old["hash"] != sha))
    if version != current:
        version_file.write_text(VERSION.sub(rf"\g<1>{version}\g<3>", source, count=1))
    state[key] = {"version": version, "hash": sha}
    print(f"{key}: {version}" + (" (bumped)" if old and version > old["version"] else ""))

output_path.parent.mkdir(parents=True, exist_ok=True)
output_path.write_text(json.dumps(state, indent=2, sort_keys=True) + "\n")
