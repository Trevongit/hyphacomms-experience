#!/usr/bin/env python3
"""Validate public repository files for privacy, evidence provenance, and simulation honesty."""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

VALID_STATUSES = {"live", "gated", "dated_baseline", "simulation", "projected"}
EXPECTED_SEED_SHA256 = "e91b03f6d8dae077a4f5f7dfe2addb371199a7e60ae5db3f929ae102feb86480"

BINARY_EXTENSIONS = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".wav",
    ".mp3",
    ".ogg",
    ".woff",
    ".woff2",
    ".ttf",
    ".pdf",
}

# Generic structural patterns only (no private identifiers or encodings).
GENERIC_FORBIDDEN_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("private mesh FQDN", re.compile(r"[A-Za-z0-9-]+\.ts\.net\b", re.IGNORECASE)),
    ("local hostname", re.compile(r"[A-Za-z0-9-]+\.local\b", re.IGNORECASE)),
    ("IPv4 address", re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")),
    (
        "home directory path",
        re.compile(r"(?:^|[\s\"'(])(?:/home/|/Users/|~/)[A-Za-z0-9_.-]+"),
    ),
]


def load_extra_denylist(errors: list[str]) -> tuple[list[str], Path | None]:
    """Load optional uncommitted denylist patterns from HYPHA_PUBLIC_DENYLIST."""
    env_path = os.environ.get("HYPHA_PUBLIC_DENYLIST", "").strip()
    if not env_path:
        return [], None
    path = Path(env_path).expanduser()
    if not path.is_file():
        errors.append(f"HYPHA_PUBLIC_DENYLIST is set but file does not exist: {env_path}")
        return [], path.resolve()
    patterns = [
        line.strip().lower()
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]
    return patterns, path.resolve()


def iter_public_files(root: Path, denylist_path: Path | None) -> list[Path]:
    """Return tracked and non-ignored files in the repository, excluding any denylist file."""
    try:
        proc = subprocess.run(
            ["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard"],
            cwd=root,
            check=True,
            capture_output=True,
        )
        candidates = [
            root / rel
            for rel in proc.stdout.decode("utf-8").split("\0")
            if rel
        ]
    except (subprocess.CalledProcessError, FileNotFoundError):
        candidates = [p for p in root.rglob("*") if ".git" not in p.parts]

    files: list[Path] = []
    for path in sorted(candidates):
        if not path.is_file():
            continue
        if denylist_path is not None and path.resolve() == denylist_path:
            continue
        files.append(path)
    return files


def check_text_file(path: Path, extra_deny: list[str], errors: list[str]) -> None:
    """Check a text file for generic forbidden patterns and optional denylist entries."""
    rel = path.relative_to(REPO_ROOT)
    try:
        text = path.read_text(encoding="utf-8")
    except UnicodeDecodeError:
        errors.append(f"{rel}: non-UTF-8 text file")
        return

    for label, pattern in GENERIC_FORBIDDEN_PATTERNS:
        for match in pattern.finditer(text):
            line_no = text.count("\n", 0, match.start()) + 1
            errors.append(f"{rel}:{line_no}: forbidden {label} ({match.group(0).strip()!r})")

    if extra_deny:
        for line_no, line in enumerate(text.splitlines(), start=1):
            lowered = line.lower()
            for extra in extra_deny:
                if extra in lowered:
                    errors.append(f"{rel}:{line_no}: forbidden denylist match ({extra!r})")


def check_seed_readme(errors: list[str]) -> None:
    """Verify seed/README.md exists and records the expected archive SHA-256."""
    seed_readme = REPO_ROOT / "seed" / "README.md"
    if not seed_readme.is_file():
        errors.append("seed/README.md: missing provenance file")
        return
    content = seed_readme.read_text(encoding="utf-8")
    if EXPECTED_SEED_SHA256 not in content:
        errors.append("seed/README.md: missing expected handoff ZIP SHA-256")


def check_evidence_manifest(errors: list[str]) -> None:
    """Validate evidence/evidence_manifest.json structure, sourcing, and honesty."""
    manifest_path = REPO_ROOT / "evidence" / "evidence_manifest.json"
    if not manifest_path.is_file():
        errors.append("evidence/evidence_manifest.json: missing manifest file")
        return

    try:
        data = json.loads(manifest_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        errors.append(f"evidence/evidence_manifest.json: invalid JSON ({exc})")
        return

    disclosures = " ".join(str(d) for d in data.get("disclosures", [])).lower()
    if "not been independently security-audited" not in disclosures:
        errors.append("evidence/evidence_manifest.json: missing encryption audit disclosure")
    if "not re-measured" not in disclosures:
        errors.append("evidence/evidence_manifest.json: missing dated-baseline re-measurement disclosure")

    claims = data.get("claims")
    if not isinstance(claims, list) or not claims:
        errors.append("evidence/evidence_manifest.json: 'claims' must be a non-empty list")
        return

    for idx, claim in enumerate(claims):
        if not isinstance(claim, dict):
            errors.append(f"evidence/evidence_manifest.json: claim[{idx}] is not an object")
            continue

        cid = claim.get("id", f"index-{idx}")
        for field in ("source", "commit_or_edition", "measured_at", "status"):
            val = claim.get(field)
            if not isinstance(val, str) or not val.strip():
                errors.append(f"evidence/evidence_manifest.json: claim '{cid}' missing '{field}'")

        status = claim.get("status")
        if status not in VALID_STATUSES:
            errors.append(
                f"evidence/evidence_manifest.json: claim '{cid}' has invalid status {status!r}"
            )

        claim_text = str(claim.get("claim", ""))
        if "6/10 heard" in claim_text.lower():
            errors.append(
                f"evidence/evidence_manifest.json: claim '{cid}' uses inaccurate '6/10 heard' phrasing"
            )

        if status == "simulation":
            lowered = claim_text.lower()
            if "measured" in lowered and "not measured" not in lowered:
                errors.append(
                    f"evidence/evidence_manifest.json: simulation claim '{cid}' labels output as measured"
                )


def main() -> int:
    """Run all public repository validation checks."""
    errors: list[str] = []
    extra_deny, denylist_path = load_extra_denylist(errors)

    for path in iter_public_files(REPO_ROOT, denylist_path):
        rel = path.relative_to(REPO_ROOT)
        if path.suffix.lower() == ".zip":
            errors.append(f"{rel}: ZIP archives must not be committed to the public repo")
            continue
        if path.suffix.lower() in BINARY_EXTENSIONS:
            continue
        check_text_file(path, extra_deny, errors)

    check_seed_readme(errors)
    check_evidence_manifest(errors)

    if errors:
        print("Public validation FAILED:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1

    print("Public validation PASSED.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
