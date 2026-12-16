"""Build the portable source and demo package without copying local state or stale exports.

Security review (16 Dec): the package is built from the committed tree (`git archive HEAD`), never from local
edits. A dirty working tree is refused unless `--allow-dirty` is given explicitly. Audit notes stay out, and every
file is scanned for credential-shaped text before it is written.
"""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import re
import subprocess
import tarfile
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


def wanted(name: str) -> bool:
    if any(p.startswith(".") for p in Path(name).parts) and name not in BASE:
        return False
    if name.startswith("docs/") and "-AUDIT-" in name:
        return False  # dated audit notes describe the authoring machine and its reviews, not the product
    if name in BASE:
        return True
    return any(name.startswith(prefix) and Path(name).suffix in suffixes for prefix, suffixes in TREES.items())


def committed(stage: Path) -> list[str]:
    """Write the wanted files of HEAD into the stage, straight from git (no local edits, no untracked files)."""
    archive = subprocess.check_output(["git", "archive", "--format=tar", "HEAD"], cwd=ROOT)
    names = []
    with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
        for member in tar.getmembers():
            if member.issym() or member.islnk():
                if wanted(member.name):
                    raise SystemExit(f"Unexpected source link: {member.name}")
                continue
            if not member.isfile() or not wanted(member.name):
                continue
            data = tar.extractfile(member)
            assert data is not None
            target = stage / member.name
            target.parent.mkdir(exist_ok=True, parents=True)
            target.write_bytes(data.read())
            names.append(member.name)
    missing = BASE - set(names)
    if missing:
        raise SystemExit("Missing from HEAD: " + ", ".join(sorted(missing)))
    return sorted(names)


def working_tree(stage: Path) -> list[str]:
    """--allow-dirty only: tracked and untracked files as they are on disk."""
    files = subprocess.check_output(["git", "ls-files", "-zc", "--others", "--exclude-standard"], cwd=ROOT)
    names = sorted({n for n in files.decode().split("\0") if n and (ROOT / n).is_file() and wanted(n)} | BASE)
    for name in names:
        source = ROOT / name
        if source.is_symlink() or not source.resolve().is_relative_to(ROOT):
            raise SystemExit(f"Unexpected source link: {name}")
        target = stage / name
        target.parent.mkdir(exist_ok=True, parents=True)
        target.write_bytes(source.read_bytes())
    return names


# Credential shapes. Each prefix is split so this file does not match itself.
SECRET_PATTERNS = [
    re.compile(rb"-----BEGIN " rb"[A-Z ]*PRIVATE KEY-----"),
    re.compile(rb"glp" rb"at-[A-Za-z0-9_-]{8,}"),
    re.compile(rb"gh" rb"[pousr]_[A-Za-z0-9]{20,}"),
    re.compile(rb"github" rb"_pat_[A-Za-z0-9_]{20,}"),
    re.compile(rb"AK" rb"IA[0-9A-Z]{16}"),
    re.compile(rb"xox" rb"[abpors]-[A-Za-z0-9-]{8,}"),
    re.compile(rb"xap" rb"p-[A-Za-z0-9-]{8,}"),
    re.compile(rb"sk-" rb"ant-[A-Za-z0-9_-]{8,}"),
    # .env-style assignments of a token, secret, password or key with a literal value (not a placeholder).
    re.compile(rb"(?m)^[ \t]*(?:export[ \t]+)?[A-Z0-9_]*(?:TOKEN|SECRET|PASSWORD|PASSWD|API_KEY|PRIVATE_KEY)"
               rb"[A-Z0-9_]*[ \t]*=[ \t]*['\"]?(?![<$({'\"]|\.\.\.|xxx|changeme|example|none|null|false|true)"
               rb"[^\s'\"#(]{8,}(?=[\s'\"#]|$)"),
]


def secret_hits(data: bytes, local: tuple[bytes, ...] = ()) -> list[str]:
    """Names of the credential-like patterns (or local paths) found in a file."""
    hits = [p.pattern.decode(errors="replace")[:24] for p in SECRET_PATTERNS if p.search(data)]
    return hits + ["local path" for marker in local if marker and marker in data]


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--allow-dirty", action="store_true",
                        help="Package uncommitted and untracked files too (never for a real transfer)")
    args = parser.parse_args()
    dirty = subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT).strip()
    if dirty and not args.allow_dirty:
        raise SystemExit("The working tree has uncommitted or untracked changes. Commit them (the package is built "
                         "from HEAD) or pass --allow-dirty for a local experiment.")
    OUT.parent.mkdir(exist_ok=True)
    env = {k: v for k, v in os.environ.items() if not k.startswith(("MERGEDUTY_", "NEXT_PUBLIC_"))}
    env["NEXT_TELEMETRY_DISABLED"] = "1"
    with tempfile.TemporaryDirectory() as temp:
        stage = Path(temp).resolve()
        source_names = working_tree(stage) if args.allow_dirty else committed(stage)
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
                hits = secret_hits(data, (str(Path.home()).encode(), str(stage).encode()))
                if hits:
                    raise SystemExit(f"Check local or credential-like text in {name}: {', '.join(hits)}")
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
