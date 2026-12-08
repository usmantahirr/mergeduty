"""Readability guard (design round 8 Dec): every text colour in web/src/styles/theme.css reaches 4.5:1 on every
surface it is used on, in light and dark. Translucent fills are blended over the card they sit on.
The rendered pages are checked with axe-core by `make a11y`; this test keeps the tokens honest in `make check`."""

import re
from pathlib import Path

import pytest

THEME = Path(__file__).resolve().parents[2] / "web" / "src" / "styles" / "theme.css"


def _tokens(block: str) -> dict[str, str]:
    return dict(re.findall(r"--md-([\w-]+):\s*([^;]+);", block))


def themes() -> dict[str, dict[str, str]]:
    css = THEME.read_text()
    light = _tokens(css[css.index(":root"):css.index(".dark")])
    dark = {**light, **_tokens(css[css.index(".dark"):])}
    return {"light": light, "dark": dark}


def rgba(v: str) -> tuple[float, float, float, float]:
    v = v.strip()
    if v.startswith("#"):
        h = v[1:]
        return int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), 1.0
    r, g, b, *a = (float(x) for x in re.findall(r"[\d.]+", v))
    return r, g, b, a[0] if a else 1.0


def over(fg: str, bg: tuple[float, float, float]) -> tuple[float, float, float]:
    r, g, b, a = rgba(fg)
    return r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)


def lum(c: tuple[float, float, float]) -> float:
    def ch(x: float) -> float:
        x /= 255
        return x / 12.92 if x <= 0.03928 else ((x + 0.055) / 1.055) ** 2.4
    return 0.2126 * ch(c[0]) + 0.7152 * ch(c[1]) + 0.0722 * ch(c[2])


def ratio(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    la, lb = sorted((lum(a), lum(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


# (text token, surface token, fill blended over the surface or None)
PAIRS = [(t, s, None) for t in ("ink", "muted", "faint") for s in ("ground", "panel", "inset", "raised")] + [
    ("ink", "panel", "tint"),  # selected list item: text-1 on the blue tint
    ("muted", "panel", "tint"),  # its subline
    ("pill-ink", "inset", "tint"),  # field pills inside a part
    ("cond-ink", "inset", "cond"),  # condition tags
    ("muted", "inset", "subtle"),  # the "Always" tag
    ("blue", "panel", None),  # links and the interactive blue
    ("navy-ink", "navy", None),  # sidebar labels
]


@pytest.mark.parametrize("theme", ["light", "dark"])
@pytest.mark.parametrize(("text", "surface", "fill"), PAIRS)
def test_text_reaches_4_5_to_1(theme: str, text: str, surface: str, fill: str | None) -> None:
    t = themes()[theme]
    base = over(t[surface], (255, 255, 255) if theme == "light" else (0, 0, 0))
    bg = over(t[fill], base) if fill else base
    fg = over(t[text], bg)
    assert ratio(fg, bg) >= 4.5, f"{theme}: {text} on {fill or surface} is {ratio(fg, bg):.2f}:1"


@pytest.mark.parametrize("theme", ["light", "dark"])
def test_heatmap_top_level_stands_out_from_the_card(theme: str) -> None:
    """Arrival heatmap (Research 8 Dec): level 4 is a graphic, so it needs 3:1 against the card (WCAG 1.4.11)."""
    t = themes()[theme]
    card = over(t["panel"], (255, 255, 255))
    assert ratio(over(t["heat-4"], card), card) >= 3.0
