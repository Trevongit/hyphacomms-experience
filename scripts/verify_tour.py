#!/usr/bin/env python3
"""Static checks for the guided talking tour.

Dependency-free. Confirms the tour entry point, docked controls, illustrated
components, captioned narration hook, and that the tour script avoids HTML sinks.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

REQUIRED_IDS = [
    "tour-start",
    "tour-hud",
    "tour-title",
    "tour-caption",
    "tour-dots",
    "tour-back",
    "tour-play",
    "tour-next",
    "tour-voice",
    "tour-close",
    "tour-spot",
    "tour-pointer",
    "mesh-stage",
    "mesh-human",
    "mesh-entities",
    "mesh-event",
    "mesh-relay",
    "mesh-ear",
    "mesh-wake",
    "mesh-bridge",
]

REQUIRED_STEP_TITLES = [
    "The living mesh",
    "A person",
    "Human and AI entities",
    "Signed-event substrate",
    "Private mesh relay",
    "Zero-token reaction ear",
    "Selective wake",
    "Multi-vendor bridge",
    "Your turn",
]

SINK_RE = re.compile(
    r"""(?:\.(?:innerHTML|outerHTML|insertAdjacentHTML)\b|\bdocument(?:\.write(?:ln)?\b))"""
)


def main() -> int:
    errors: list[str] = []
    index = (REPO_ROOT / "index.html").read_text(encoding="utf-8")
    tour = (REPO_ROOT / "js" / "tour.js").read_text(encoding="utf-8")

    if not re.search(r'src="js/tour[.]js([?][^"]*)?"', index):
        errors.append("index.html: missing js/tour.js")
    if "Start Guided Tour" not in index:
        errors.append("index.html: missing Start Guided Tour button")
    if "Voice off" not in index:
        errors.append("index.html: voice control should start labelled Voice off")
    if re.search(r"<audio\b", index, re.IGNORECASE):
        errors.append("index.html: audio element would risk autoplay and breaks media-src none")

    for item in REQUIRED_IDS:
        if f'id="{item}"' not in index:
            errors.append(f"index.html: missing id {item}")

    for title in REQUIRED_STEP_TITLES:
        if title not in tour:
            errors.append(f"js/tour.js: missing step title {title!r}")

    if "speechSynthesis" not in tour:
        errors.append("js/tour.js: missing speechSynthesis narration")
    if "voice: false" not in tour:
        errors.append("js/tour.js: narration must default to off")
    if 'event.key === "t"' not in tour and "event.key === 't'" not in tour:
        errors.append("js/tour.js: missing T shortcut")
    if "clearTourTimers" not in tour:
        errors.append("js/tour.js: missing timer cleanup")
    if "Escape" not in tour:
        errors.append("js/tour.js: missing Escape close")

    for line_no, line in enumerate(tour.splitlines(), start=1):
        if SINK_RE.search(line):
            errors.append(f"js/tour.js:{line_no}: dangerous DOM sink")

    if "private mesh" not in (index + tour).lower():
        errors.append("tour: expected private mesh wording")

    if errors:
        print("Tour verification FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1
    print("Tour verification PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
