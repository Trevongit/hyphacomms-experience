#!/usr/bin/env python3
"""Automated Gate 2 smoke, XSS, CSP, and honesty verification.

Dependency-free (Python standard library only) and makes no network requests.

Usage:
    python3 -B scripts/verify_gate2.py
"""

from __future__ import annotations

import html.parser
import re
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

DANGEROUS_DOM_SINKS_RE = re.compile(
    r"""(?:\.(?:innerHTML|outerHTML|insertAdjacentHTML)\b|\[\s*['"](?:innerHTML|outerHTML|insertAdjacentHTML)['"]\s*\]|\bdocument(?:\.write(?:ln)?\b|\s*\[\s*['"]write(?:ln)?['"]\s*\]))"""
)

HONESTY_CLAIM_RE = re.compile(
    r"\b(?:BIP-340|live\s+signature|live\s+delivery)\b",
    re.IGNORECASE,
)

ILLUSTRATIVE_LABEL_RE = re.compile(
    r"\b(?:illustrative|simulation|simulated|not\s+a\s+live\s+delivery|not\s+a\s+live\s+signature|not\s+cryptographically)\b",
    re.IGNORECASE,
)

DISALLOWED_OVERRIDE_DIRECTIVES = {
    "script-src-elem",
    "script-src-attr",
    "style-src-elem",
    "style-src-attr",
}


class _CspParser(html.parser.HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.csp_values: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "meta":
            return
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        if attr_map.get("http-equiv", "").lower() == "content-security-policy":
            self.csp_values.append(attr_map.get("content", ""))


def run_public_validator(errors: list[str]) -> None:
    """Run scripts/validate_public.py across the full repository."""
    proc = subprocess.run(
        [sys.executable, "-B", str(REPO_ROOT / "scripts" / "validate_public.py")],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout).strip()
        errors.append(f"validate_public.py failed:\n{detail}")


def check_xss_sinks(errors: list[str]) -> None:
    """Fail if shell JS or HTML contains dangerous DOM HTML sinks."""
    targets: list[Path] = []
    index_html = REPO_ROOT / "index.html"
    if index_html.is_file():
        targets.append(index_html)
    js_dir = REPO_ROOT / "js"
    if js_dir.is_dir():
        targets.extend(sorted(js_dir.rglob("*.js")))

    for path in targets:
        rel = path.relative_to(REPO_ROOT)
        text = path.read_text(encoding="utf-8")
        for line_no, line in enumerate(text.splitlines(), start=1):
            match = DANGEROUS_DOM_SINKS_RE.search(line)
            if match:
                errors.append(f"{rel}:{line_no}: dangerous DOM sink ({match.group(0)!r})")


REQUIRED_CSP_DIRECTIVES: dict[str, str] = {
    "default-src": "'self'",
    "img-src": "'self'",
    "style-src": "'self'",
    "script-src": "'self'",
    "font-src": "'self'",
    "connect-src": "'none'",
    "media-src": "'none'",
    "object-src": "'none'",
    "base-uri": "'none'",
    "form-action": "'none'",
}


def validate_csp_policy(raw_csp: str, errors: list[str], source: str = "index.html") -> None:
    """Validate a single CSP policy string against required directives, duplicates, and overrides."""
    directives: dict[str, str] = {}
    for part in raw_csp.split(";"):
        part = part.strip()
        if not part:
            continue
        tokens = part.split()
        key = tokens[0].lower()
        val = " ".join(tokens[1:])
        if key in directives:
            errors.append(f"{source}: duplicate CSP directive '{key}'")
            continue
        directives[key] = val
        if key in DISALLOWED_OVERRIDE_DIRECTIVES and val != "'none'":
            errors.append(
                f"{source}: weaker CSP override directive '{key}' ({val!r}) is not allowed"
            )

    for key, expected in REQUIRED_CSP_DIRECTIVES.items():
        actual = directives.get(key)
        if actual != expected:
            errors.append(
                f"{source}: CSP directive '{key}' expected {expected!r}, got {actual!r}"
            )


def check_csp(errors: list[str]) -> None:
    """Fail if index.html is missing the CSP meta tag, has duplicates, or weakens directives."""
    index_html = REPO_ROOT / "index.html"
    if not index_html.is_file():
        errors.append("index.html: missing shell entry point")
        return

    parser = _CspParser()
    parser.feed(index_html.read_text(encoding="utf-8"))
    if not parser.csp_values:
        errors.append("index.html: missing Content-Security-Policy meta tag")
        return
    if len(parser.csp_values) > 1:
        errors.append("index.html: multiple Content-Security-Policy meta tags are not allowed")
        return

    validate_csp_policy(parser.csp_values[0], errors, source="index.html")


def check_shell_honesty(errors: list[str]) -> None:
    """Check shell text for BIP-340 / live signature / live delivery claims and private mesh wording."""
    targets: list[Path] = []
    index_html = REPO_ROOT / "index.html"
    if index_html.is_file():
        targets.append(index_html)
    js_dir = REPO_ROOT / "js"
    if js_dir.is_dir():
        targets.extend(sorted(js_dir.rglob("*.js")))

    saw_private_mesh = False
    for path in targets:
        rel = path.relative_to(REPO_ROOT)
        text = path.read_text(encoding="utf-8")
        if "private mesh" in text.lower():
            saw_private_mesh = True
        for match in HONESTY_CLAIM_RE.finditer(text):
            start = max(0, match.start() - 160)
            end = min(len(text), match.end() + 160)
            window = text[start:end]
            if not ILLUSTRATIVE_LABEL_RE.search(window):
                line_no = text.count("\n", 0, match.start()) + 1
                errors.append(
                    f"{rel}:{line_no}: '{match.group(0)}' lacks nearby illustrative-simulation label"
                )

    if not saw_private_mesh:
        errors.append("index.html / js: expected 'private mesh' terminology for private transport")


def main() -> int:
    """Run all Gate 2 verification checks."""
    errors: list[str] = []
    run_public_validator(errors)
    check_xss_sinks(errors)
    check_csp(errors)
    check_shell_honesty(errors)

    if errors:
        print("Gate 2 verification FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print("Gate 2 verification PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
