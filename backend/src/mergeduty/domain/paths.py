"""Glob matching for repo paths, and areas / environments from changed files (S-6)."""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass
from functools import lru_cache


@lru_cache(maxsize=512)
def _glob_regex(pattern: str) -> re.Pattern[str]:
    """`**` matches across folders, `*` within one folder, `?` one character."""
    out, i = [], 0
    p = pattern.lstrip("/")
    while i < len(p):
        if p.startswith("**/", i):
            out.append("(?:.*/)?")
            i += 3
        elif p.startswith("**", i):
            out.append(".*")
            i += 2
        elif p[i] == "*":
            out.append("[^/]*")
            i += 1
        elif p[i] == "?":
            out.append("[^/]")
            i += 1
        else:
            out.append(re.escape(p[i]))
            i += 1
    return re.compile("^" + "".join(out) + "$")


def glob_match(pattern: str, path: str) -> bool:
    return bool(_glob_regex(pattern).match(path.lstrip("/")))


@dataclass(frozen=True)
class AreaRule:
    glob: str
    area: str


@dataclass(frozen=True)
class EnvRule:
    glob: str
    env: str


def areas_for(paths: Sequence[str], rules: Sequence[AreaRule]) -> list[str]:
    found: list[str] = []
    for r in rules:
        if r.area not in found and any(glob_match(r.glob, p) for p in paths):
            found.append(r.area)
    return found


def envs_for(paths: Sequence[str], rules: Sequence[EnvRule]) -> list[str]:
    """Environments in rule order (dev, staging, prod)."""
    found: list[str] = []
    for r in rules:
        if r.env not in found and any(glob_match(r.glob, p) for p in paths):
            found.append(r.env)
    return found
