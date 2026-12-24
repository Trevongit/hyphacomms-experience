#!/usr/bin/env python3
"""Validate public repository files for privacy, evidence provenance, and simulation honesty."""

from __future__ import annotations

import hashlib
import json
import os
import re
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

# Generic structural patterns (no private identifiers embedded).
GENERIC_FORBIDDEN_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("private mesh FQDN", re.compile(r"[A-Za-z0-9-]+\.ts\.net\b", re.IGNORECASE)),
    ("local hostname", re.compile(r"[A-Za-z0-9-]+\.local\b", re.IGNORECASE)),
    ("IPv4 address", re.compile(r"\b(?:\d{1,3}\.){3}\d{1,3}\b")),
    (
        "home directory path",
        re.compile(r"(?:^|[\s\"'(])(?:/home/|/Users/|~/)[A-Za-z0-9_.-]+"),
    ),
]

# One-way SHA-256 hashes (lowercase UTF-8) of forbidden transport, machine,
# hostname-fragment, seat/bot, and personal-name tokens.
FORBIDDEN_TOKEN_HASHES: frozenset[str] = frozenset(
    {
        "795b104abe3e4134960ca245ded0e617f162c751209347b7f003bc35e062f43e",
        "b69c50e45effcd656181645230f3521cc4a1b07e715fa28e75ca2f71a3b698d9",
        "ee46c6d00d36e1bde2c007c2e1009ee0e82a74ab40c5a2ae550a1db0e4d42993",
        "d2beb58608a95d437a8a7fadf7ca654e84abb3f594c10589b05eff8708d447bb",
        "bfe0a8205d1917c9f1097aee9ea4f150d33d8e4527152c1ac435aad767293fe1",
        "dbc83c8a105dfd206c5348f583b8736aeb9693c4a7fa4682c169a3b1dfc5a35d",
        "155ff762d0b98358979969bb06167ac9e7db374b5f4a9e88e5d54a4c090f5d17",
        "bd2f90eddb18f14443d4a1ce0af6052ee1dbaabdb4845275a80e85ac9cd49f3f",
        "6d16bb32ee3e7f7cba9f36383113dc99b930a94bad4c433a2f9fa21808e461c9",
        "6a475c1f705cb819558fb8fa57986e177d04bde5160e9a10bf87e859a03ab550",
        "23c6283b196dfd325048dfa6ccd863af1a370f3a64360287ced0deb6f0d3aacd",
        "c31dac13ed988dc0930d8d27e984585c73ad9d694eb168804ceff64310c2597e",
        "d6dceeadf7b2e0c8ac44f2f0b96d348ee74cc326104c7c01dbafd81a843084a0",
        "114cd53f1a9bbc131f140229c6234b2259750858a505371ebf80ffd0af3c04a2",
        "18e1753d6a34c005e67145934a2f5e4eddc98a326ef2fb0f5c2990501ae2726e",
        "b77942b9dd2ab14b637ea518335f9fbfc22b193b3157c3b5ddf17e9bd156b141",
        "113360f550e2adab14e7cacee15a91e34a6b5f03be1de14aeeb2988a9bca0b6b",
        "5804d7308ee8346a6439618489b2ebaec1a51171b5fa82e2d4d732ce387526e3",
        "ea6bceda950b109cce19158236fdae06d8f2c42a648910a3939ae6393b38a444",
        "8845f90b18e8e198f8032d69efa98f79bcc5fcb7242772e39bf1e9feef931fec",
        "80c163cccb9ec31dfd1510e7a093a3f880f34bea969c2f82a7f9abc1ddcd2428",
        "4b47d2e58c827bf9c3665457dd7f3a4a0e6141427522d6b69e6c5a9987989ba9",
        "7a14e8bf6ffcf1b1a8afb358254bfa7b44de4e4686d9c2b10346c401212987df",
        "f41c1aa8e90e2fdcede8a7e6205c467d39db41e3e2464f2a99fb3a880643b43a",
        "b8c2461e7d899d806d99d5472d308619958d62732e5e39f64220934271a3f0f7",
        "eeac7816005ff0bde67004b95a5563844d60901f3db3baaafc62ac4e850e08de",
        "e99edcc58eabfa19d849fc9632379638a110c847382d4aa7b59e7c9512cbb3c3",
        "d93feaf8c84752d0b9b2fea5f92c86f1b95357f5cb18ba59121fe08bcb4c0b16",
    }
)

TOKEN_RE = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
SUBTOKEN_RE = re.compile(r"[a-z0-9]+")


def load_extra_denylist() -> list[str]:
    """Load optional uncommitted denylist patterns from HYPHA_PUBLIC_DENYLIST."""
    env_path = os.environ.get("HYPHA_PUBLIC_DENYLIST")
    if not env_path:
        return []
    path = Path(env_path)
    if not path.is_file():
        return []
    return [
        line.strip().lower()
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip() and not line.strip().startswith("#")
    ]


def iter_public_files(root: Path) -> list[Path]:
    """Return all non-git files in the repository."""
    files: list[Path] = []
    for path in sorted(root.rglob("*")):
        if ".git" in path.parts:
            continue
        if path.is_file():
            files.append(path)
    return files


def _sha256(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def check_text_file(path: Path, extra_deny: list[str], errors: list[str]) -> None:
    """Check a text file for forbidden identifiers, paths, IPs, and hostnames."""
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

    for line_no, line in enumerate(text.splitlines(), start=1):
        lowered = line.lower()
        candidates: set[str] = set(TOKEN_RE.findall(lowered))
        candidates.update(SUBTOKEN_RE.findall(lowered))
        for tok in sorted(candidates):
            if _sha256(tok) in FORBIDDEN_TOKEN_HASHES:
                errors.append(f"{rel}:{line_no}: forbidden identifier token ({tok!r})")
        for extra in extra_deny:
            if extra in lowered:
                errors.append(f"{rel}:{line_no}: forbidden extra denylist match ({extra!r})")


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
    extra_deny = load_extra_denylist()

    for path in iter_public_files(REPO_ROOT):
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
