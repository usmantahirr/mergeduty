"""Area owners: the repo's CODEOWNERS file (read-only) plus portal rules that add or override (P-3, P-4)."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass

from .paths import glob_match


@dataclass(frozen=True)
class OwnerRule:
    pattern: str  # glob form, e.g. "lobs/billing/**"
    owners: tuple[str, ...]
    source: str  # "codeowners" | "portal"
    id: str = ""
    override: bool = False  # a portal rule that replaces a CODEOWNERS rule for the same pattern
    line: int | None = None  # line in the CODEOWNERS file


def codeowners_to_glob(pattern: str) -> str:
    """Translate a CODEOWNERS pattern to our glob form."""
    p = pattern.strip()
    if p in ("*", "/*", "**"):
        return "**"
    anchored = p.startswith("/")
    p = p.lstrip("/")
    if p.endswith("/"):
        p = p + "**"
    elif "*" not in p and "." not in p.rsplit("/", 1)[-1]:
        p = p + "/**"
    if not anchored and not p.startswith("**/"):
        p = "**/" + p
    return p


def parse_codeowners(text: str) -> list[OwnerRule]:
    rules: list[OwnerRule] = []
    for n, raw in enumerate(text.splitlines(), start=1):
        line = raw.split("#", 1)[0].strip()
        if not line or line.startswith("["):
            continue
        parts = line.split()
        owners = tuple(dict.fromkeys(o.lstrip("@") for o in parts[1:]))
        rules.append(OwnerRule(codeowners_to_glob(parts[0]), owners, "codeowners", id=f"co-{n}", line=n))
    return rules


def effective_rules(codeowners: Sequence[OwnerRule], portal: Sequence[OwnerRule]) -> list[OwnerRule]:
    """CODEOWNERS rules first, then portal rules. A portal override drops the CODEOWNERS rule with the same
    pattern. Later rules win when matching, as in CODEOWNERS."""
    overridden = {r.pattern for r in portal if r.override}
    return [r for r in codeowners if r.pattern not in overridden] + list(portal)


@dataclass(frozen=True)
class OwnerMatch:
    path: str
    rule: OwnerRule | None
    owners: tuple[str, ...]
    also_matched: tuple[OwnerRule, ...]


def owners_for(path: str, rules: Sequence[OwnerRule]) -> OwnerMatch:
    hits = [r for r in rules if glob_match(r.pattern, path)]
    if not hits:
        return OwnerMatch(path, None, (), ())
    winner = hits[-1]
    return OwnerMatch(path, winner, winner.owners, tuple(hits[:-1]))


def owners_for_paths(paths: Sequence[str], rules: Sequence[OwnerRule], skip_catch_all: bool = True) -> list[str]:
    """Union of owners over a set of paths, most specific rules only (the catch-all `**` is skipped when
    a more specific rule exists)."""
    out: list[str] = []
    for p in paths:
        m = owners_for(p, rules)
        if m.rule is None or (skip_catch_all and m.rule.pattern == "**" and len(paths) > 1):
            continue
        for o in m.owners:
            if o not in out:
                out.append(o)
    return out
