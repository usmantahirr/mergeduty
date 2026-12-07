"""`make check-templates`: render every template against the sample data and fail on an undefined field, a missing
required field, a limit breach or a broken button (docs/MESSAGE-TEMPLATES.md section 6)."""

from __future__ import annotations

import sys

from ..config import settings
from ..services import templates as tpl
from ..services.facts import Ctx
from ..services.sample import load_sample
from ..services.seed import seed


def main() -> int:
    sample = load_sample(str(settings.sample_dir))
    ctx = Ctx(seed(sample), sample, {})
    failed = 0
    for tid, t in tpl.defaults().items():
        checks, slack, _ = tpl.check(ctx, t)
        bad = [c for c in checks if not c.ok]
        status = "ok  " if not bad else "FAIL"
        print(f"{status} {tid}: {len(slack)} lines")
        for c in bad:
            print(f"     - {c.label}: {c.detail}")
        failed += bool(bad)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
