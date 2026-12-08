"""`make reparse-bots`: re-read the stored raw bot notes with the current parsers, without calling GitLab
(EXISTING-BOTS §3, addendum 267af06). Run it after changing a parser in domain/bots.py. Prints counts only, never
note bodies. In the demo it works on backend/demo_state.json, so restart the API afterwards (make dev).
"""

from __future__ import annotations

import sys

from ..config import bots_config, plan_summary_config, settings
from ..domain.bots import PARSER_VERSION
from ..domain.plan_summary import PARSER_VERSION as PLAN_PARSER_VERSION
from ..services.bots import purge_bodies, reparse_all
from ..services.sample import load_sample
from ..services.seed import seed
from ..services.state import Store


def main() -> int:
    sample = load_sample(str(settings.sample_dir))
    store = Store(settings.state_file, lambda: seed(sample))
    with store.lock:
        mrs = list(store.state.mrs.values())
        purged = purge_bodies(mrs, store.state.now)
        n = reparse_all(mrs, bots_config(), plan_summary_config())
        unreadable = sum(1 for m in mrs if m.bot and m.bot.raw.get("change_management") and not m.bot.cm_readable)
        plan_bad = sum(len([e for e in m.bot.plan_summary.envs if not e.readable]) for m in mrs
                       if m.bot and m.bot.plan_summary)
        store.save()
    print(f"Re-parsed {n} MRs with parser version {PARSER_VERSION} (plan summary v{PLAN_PARSER_VERSION}); {purged} MRs "
          f"past retention had their bodies deleted; {unreadable} change-management notes and {plan_bad} plan-summary "
          "sections still can't be read.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
