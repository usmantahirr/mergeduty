"""Build the portable source and demo package without copying local state or stale exports."""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import tempfile
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "handoff/MergeDuty-internal.zip"
TOP = "MergeDuty"
BASE = {".gitignore", "LICENSE", "THIRD_PARTY.md", "Makefile", "README.md", "CLAUDE.md", "START-HERE.md",
        "start.py", "pilot.example.toml", "backend/pyproject.toml", "backend/uv.lock", "backend/.gitignore",
        "web/.gitignore", "web/README.md", "web/components.json", "web/eslint.config.mjs", "web/next.config.ts",
        "web/package.json", "web/pnpm-lock.yaml", "web/postcss.config.mjs", "web/tsconfig.json",
        "tools/build_handoff.py", "ci/mergeduty-plan.gitlab-ci.yml"}
TREES = {
    "backend/src/mergeduty/": {".py", ".txt", ".yaml"}, "backend/tests/": {".py", ".txt"},
    "sample-data/": {".json", ".py", ".CODEOWNERS"}, "docs/": {".md", ".html"},
    "design/": {".svg", ".md", ".html"}, "web/scripts/": {".mjs"},
    "web/public/": {".svg"}, "web/src/": {".tsx", ".ts", ".css", ".svg", ".md"},
}


def sources() -> list[str]:
    # The source snapshot also includes reviewed files that have not yet been committed.
    files = subprocess.check_output(["git", "ls-files", "-zc", "--others", "--exclude-standard"], cwd=ROOT)
    names = set(BASE)
    for name in files.decode().split("\0"):
        path = ROOT / name
        if not path.is_file() or any(p.startswith(".") for p in Path(name).parts):
            continue
        if any(name.startswith(prefix) and path.suffix in suffixes for prefix, suffixes in TREES.items()):
            names.add(name)
    return sorted(names)


def main() -> None:
    OUT.parent.mkdir(exist_ok=True)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MERGEDUTY_", "NEXT_PUBLIC_"))}
    env["NEXT_TELEMETRY_DISABLED"] = "1"
    with tempfile.TemporaryDirectory() as temp:
        stage = Path(temp).resolve()
        source_names = sources()
        for name in source_names:
            source = ROOT / name
            if source.is_symlink() or not source.resolve().is_relative_to(ROOT):
                raise SystemExit(f"Unexpected source link: {name}")
            target = stage / name
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(source.read_bytes())
        requirements = subprocess.check_output(
            ["uv", "export", "--locked", "--no-header", "--no-dev", "--no-emit-project"],
            cwd=stage / "backend", env=env)
        (stage / "requirements.txt").write_bytes(requirements)
        web = stage / "web"
        deps = web / "node_modules"
        deps.symlink_to(ROOT / "web/node_modules", target_is_directory=True)
        try:
            subprocess.run(["pnpm", "build"], cwd=web, env=env, check=True)
        finally:
            deps.unlink()
        members = source_names + ["requirements.txt"]
        members.extend(p.relative_to(stage).as_posix() for p in (web / "out").rglob("*") if p.is_file())
        checksums = {}
        temporary = OUT.with_suffix(".tmp")
        with ZipFile(temporary, "w", compression=ZIP_DEFLATED, compresslevel=9) as bundle:
            for name in sorted(members):
                path = stage / name
                if path.is_symlink() or not path.resolve().is_relative_to(stage):
                    raise SystemExit(f"Unexpected link: {name}")
                data = path.read_bytes()
                if any(marker in data for marker in (b"-----BEGIN " b"PRIVATE KEY-----", b"glpat" b"-", b"xoxb" b"-",
                                                      str(Path.home()).encode(), str(stage).encode())):
                    raise SystemExit(f"Check local or credential-like text in {name}")
                bundle.writestr(f"{TOP}/{name}", data)
                checksums[name] = hashlib.sha256(data).hexdigest()
            bundle.writestr(f"{TOP}/SHA256.json", json.dumps(checksums, indent=2))
        # Exercise the actual archive before replacing the previous known-good package.
        unpack = stage / "unpacked"
        with ZipFile(temporary) as archive:
            archive.extractall(unpack)
        for args in (["verify"], ["rehearse", "--home", str(stage / "rehearsal")], ["smoke"]):
            subprocess.run(["uv", "run", "--locked", "--no-sync", "python", "-I",
                            str(unpack / TOP / "start.py"), *args], cwd=ROOT / "backend", env=env, check=True)
        temporary.replace(OUT)
        digest = hashlib.sha256(OUT.read_bytes()).hexdigest()
        OUT.with_suffix(".zip.sha256").write_text(f"{digest}  {OUT.name}\n")
        print(f"Packaged {len(checksums)} files. SHA-256 {digest}")


if __name__ == "__main__":
    main()
