"""The running demo: one store, the sample data and the facts cache. Actions go through `act` so every change
is saved, can be previewed (who will be notified) and undone for a short time."""

from __future__ import annotations

import copy
from collections.abc import Callable
from typing import TypeVar

from ..config import Settings
from .accounts import AuthStore
from .facts import Ctx, MRFacts
from .ops import ActionError
from .sample import Sample, load_sample
from .seed import seed
from .state import Store

T = TypeVar("T")


class Runtime:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.sample: Sample = load_sample(str(settings.sample_dir))
        self.facts_cache: dict[str, MRFacts] = {}
        self.store = Store(settings.state_file, lambda: seed(self.sample))
        self.auth = AuthStore(settings.auth_state_file)

    def ctx(self) -> Ctx:
        return Ctx(self.store.state, self.sample, self.facts_cache)

    def read(self, fn: Callable[[Ctx], T]) -> T:
        with self.store.lock:
            return fn(self.ctx())

    def act(self, fn: Callable[[Ctx], str], *, preview: bool = False, undoable: bool = False,
            clears_facts: bool = False) -> tuple[str, list[str], str | None, list[str]]:
        """Run an action. Returns (message, people notified, undo token, detail lines)."""
        with self.store.lock:
            if preview:
                state = copy.deepcopy(self.store.state)
                cache = {} if clears_facts else dict(self.facts_cache)
                ctx = Ctx(state, self.sample, cache)
                ctx.preview = True
                before = len(state.messages)
                msg = fn(ctx)
                return msg, _recipients(ctx, before), None, ctx.details
            token = None
            if undoable:
                token = f"undo{self.store.state.seq + 1}-{self.store.state.version}"
                self.store.snapshot(token)
            if clears_facts:
                self.facts_cache.clear()
            ctx = self.ctx()
            before = len(ctx.s.messages)
            try:
                msg = fn(ctx)
            except ActionError:
                if token:
                    self.store.restore(token, 1e9)
                raise
            self.store.save()
            return msg, _recipients(ctx, before), token, ctx.details

    def undo(self, token: str) -> bool:
        with self.store.lock:
            ok = self.store.restore(token, self.settings.undo_seconds)
            if ok:
                self.facts_cache.clear()
                self.store.save()
            return ok

    def reset(self) -> None:
        with self.store.lock:
            self.facts_cache.clear()
            self.store.reset()


def _recipients(ctx: Ctx, before: int) -> list[str]:
    out: list[str] = []
    for m in ctx.s.messages[before:]:
        if m.delivery == "dashboard":
            continue  # Slack off: the team post reaches nobody, so don't say it was sent (N-15)
        who = m.to if m.channel == "channel" else ctx.s.name(m.to)
        label = f"{who} (email)" if m.channel == "email" else who
        if label not in out:
            out.append(label)
    return out
