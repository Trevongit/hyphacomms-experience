#!/usr/bin/env python3
"""Validate public repository files for privacy, evidence provenance, and simulation honesty.

Guarantees and scope:
- Scans every public repository-relative path (including binary files) against
  generic structural privacy patterns and optional HYPHA_PUBLIC_DENYLIST entries.
- Scans all UTF-8 text files for the same patterns and denylist entries.
- Inspects metadata and extractable text inside supported binary formats
  (PNG, JPEG, WebP, GIF, PDF); fails closed on unsupported binary formats.
- Enforces seed/README.md provenance and evidence/evidence_manifest.json schema,
  required disclosures, and simulation-vs-measured consistency.

Limitations:
- Exact private-name matching requires HYPHA_PUBLIC_DENYLIST to be set to an
  uncommitted local denylist file (failing closed if set but missing).
- Factual sourcing of free-form public prose outside evidence/evidence_manifest.json
  is not mechanically verified by this script and requires human review.
"""

from __future__ import annotations

import json
import os
import re
import struct
import subprocess
import sys
import zlib
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent

VALID_STATUSES = {"live", "gated", "dated_baseline", "simulation", "projected"}
EXPECTED_SEED_SHA256 = "e91b03f6d8dae077a4f5f7dfe2addb371199a7e60ae5db3f929ae102feb86480"

INSPECTABLE_BINARY_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf"}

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

PRINTABLE_STR_RE = re.compile(rb"[\x20-\x7e]{4,}")
UTF16LE_RUN_RE = re.compile(rb"(?:[\x20-\x7e]\x00){4,}")
UTF16BE_RUN_RE = re.compile(rb"(?:\x00[\x20-\x7e]){4,}")
CLAUSE_SPLIT_RE = re.compile(
    r"[.;!?]+|\b(?:but|while|whereas|however|and|yet)\b",
    re.IGNORECASE,
)
MEASURED_WORD_RE = re.compile(r"\bmeasured\b", re.IGNORECASE)
NEGATED_MEASURED_PREFIX_RE = re.compile(
    r"(?:\b(?:not|never|no|without|neither|nor)\b|\brather\s+than\b|\binstead\s+of\b)(?:\s+(?!but\b|while\b|whereas\b|however\b|and\b|yet\b)[a-z0-9_-]+){0,3}\s*$",
    re.IGNORECASE,
)
SIM_WORD_RE = re.compile(r"\b(?:simulated|simulation|illustrative)\b", re.IGNORECASE)
POSITIVE_TELEMETRY_RE = re.compile(
    r"(?<!\bnot\s)(?<!\bnot\s\s)\b(?:actual|real)\s+telemetry\b",
    re.IGNORECASE,
)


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


def has_unnegated_measured(text: str) -> bool:
    """Return True if any clause contains an unnegated 'measured' assertion."""
    for clause in CLAUSE_SPLIT_RE.split(text):
        for match in MEASURED_WORD_RE.finditer(clause):
            prefix = clause[: match.start()]
            if not NEGATED_MEASURED_PREFIX_RE.search(prefix):
                return True
    return False


def has_contradictory_sim_measured(text: str) -> bool:
    """Return True if any clause pairs simulation wording with an unnegated measured/telemetry assertion."""
    # Check sentence/major-clause level for simulation context paired with unnegated measured or telemetry.
    for sentence in re.split(r"[.;!?]+", text):
        if not SIM_WORD_RE.search(sentence):
            continue
        if has_unnegated_measured(sentence):
            return True
        if POSITIVE_TELEMETRY_RE.search(sentence):
            return True
    return False


def scan_text_lines(
    location: str,
    text: str,
    extra_deny: list[str],
    errors: list[str],
    *,
    check_contradictions: bool = False,
) -> None:
    """Scan text content against generic patterns, denylist entries, and simulation honesty."""
    for label, pattern in GENERIC_FORBIDDEN_PATTERNS:
        for match in pattern.finditer(text):
            line_no = text.count("\n", 0, match.start()) + 1
            errors.append(f"{location}:{line_no}: forbidden {label} ({match.group(0).strip()!r})")

    if extra_deny or check_contradictions:
        for line_no, line in enumerate(text.splitlines(), start=1):
            lowered = line.lower()
            for extra in extra_deny:
                if extra in lowered:
                    errors.append(f"{location}:{line_no}: forbidden denylist match ({extra!r})")
            if check_contradictions and has_contradictory_sim_measured(line):
                errors.append(
                    f"{location}:{line_no}: contradictory simulation/measured wording"
                )


def check_repo_path(rel: Path, extra_deny: list[str], errors: list[str]) -> None:
    """Scan a repository-relative path string for forbidden patterns and denylist entries."""
    rel_posix = rel.as_posix()
    for label, pattern in GENERIC_FORBIDDEN_PATTERNS:
        match = pattern.search(rel_posix)
        if match:
            errors.append(f"{rel_posix}: forbidden {label} in path ({match.group(0).strip()!r})")
    lowered = rel_posix.lower()
    for extra in extra_deny:
        if extra in lowered:
            errors.append(f"{rel_posix}: forbidden denylist match in path ({extra!r})")


def _extract_text_runs(blob: bytes) -> list[str]:
    """Extract ASCII/UTF-8 and UTF-16LE/UTF-16BE (both alignments) text runs from binary metadata."""
    runs: list[str] = [m.decode("ascii", errors="ignore") for m in PRINTABLE_STR_RE.findall(blob)]
    for offset in (0, 1):
        sliced = blob[offset:]
        for match in UTF16LE_RUN_RE.findall(sliced):
            runs.append(match.decode("utf-16-le", errors="ignore"))
        for match in UTF16BE_RUN_RE.findall(sliced):
            runs.append(match.decode("utf-16-be", errors="ignore"))
        # Also decode full aligned UTF-16 slices to catch non-ASCII Unicode runs
        even_len = len(sliced) - (len(sliced) % 2)
        if even_len >= 8:
            for enc in ("utf-16-le", "utf-16-be"):
                decoded = sliced[:even_len].decode(enc, errors="ignore")
                printable = "".join(ch if ch.isprintable() else "\n" for ch in decoded)
                for seg in printable.splitlines():
                    if len(seg.strip()) >= 4:
                        runs.append(seg)
    return runs


def _extract_png_metadata(data: bytes) -> list[str]:
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("invalid PNG header")
    chunks: list[str] = []
    pos = 8
    while pos + 12 <= len(data):
        length = struct.unpack(">I", data[pos : pos + 4])[0]
        ctype = data[pos + 4 : pos + 8]
        cdata = data[pos + 8 : pos + 8 + length]
        pos += 12 + length
        if ctype == b"tEXt":
            chunks.append(cdata.replace(b"\x00", b": ").decode("latin-1", errors="replace"))
        elif ctype == b"zTXt":
            nul = cdata.find(b"\x00")
            if nul != -1 and nul + 2 <= len(cdata):
                key = cdata[:nul].decode("latin-1", errors="replace")
                val = zlib.decompress(cdata[nul + 2 :]).decode("latin-1", errors="replace")
                chunks.append(f"{key}: {val}")
        elif ctype == b"iTXt":
            nul = cdata.find(b"\x00")
            if nul != -1 and nul + 3 <= len(cdata):
                key = cdata[:nul].decode("utf-8", errors="replace")
                comp_flag = cdata[nul + 1]
                rest = cdata[nul + 3 :]
                parts = rest.split(b"\x00", 2)
                raw_text = parts[2] if len(parts) == 3 else rest
                if comp_flag == 1:
                    raw_text = zlib.decompress(raw_text)
                chunks.append(f"{key}: {raw_text.decode('utf-8', errors='replace')}")
        elif ctype == b"eXIf":
            chunks.extend(_extract_text_runs(cdata))
        if ctype == b"IEND":
            break
    return chunks


def _extract_jpeg_metadata(data: bytes) -> list[str]:
    if not data.startswith(b"\xff\xd8"):
        raise ValueError("invalid JPEG header")
    chunks: list[str] = []
    pos = 2
    while pos + 4 <= len(data):
        if data[pos] != 0xFF:
            break
        marker = data[pos + 1]
        pos += 2
        if marker in (0xD8, 0xD9) or (0xD0 <= marker <= 0xD7):
            continue
        if marker == 0xDA:  # SOS: image scan data starts
            break
        if pos + 2 > len(data):
            break
        seg_len = struct.unpack(">H", data[pos : pos + 2])[0]
        if seg_len < 2 or pos + seg_len > len(data):
            break
        seg_data = data[pos + 2 : pos + seg_len]
        pos += seg_len
        if marker == 0xFE or (0xE1 <= marker <= 0xEF):
            chunks.extend(_extract_text_runs(seg_data))
    return chunks


def _extract_webp_metadata(data: bytes) -> list[str]:
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise ValueError("invalid WebP header")
    chunks: list[str] = []
    pos = 12
    while pos + 8 <= len(data):
        fourcc = data[pos : pos + 4]
        size = struct.unpack("<I", data[pos + 4 : pos + 8])[0]
        cdata = data[pos + 8 : pos + 8 + size]
        pos += 8 + size + (size % 2)
        if fourcc in (b"EXIF", b"XMP ", b"ICCP"):
            chunks.extend(_extract_text_runs(cdata))
    return chunks


def _extract_gif_metadata(data: bytes) -> list[str]:
    if not (data.startswith(b"GIF87a") or data.startswith(b"GIF89a")):
        raise ValueError("invalid GIF header")
    chunks: list[str] = []
    for match in re.finditer(rb"\x21[\xfe\xff]", data):
        idx = match.start() + 2
        if data[match.start() + 1] == 0xFF and idx < len(data):
            block_size = data[idx]
            idx += 1 + block_size
        collected = bytearray()
        while idx < len(data):
            sub_len = data[idx]
            idx += 1
            if sub_len == 0:
                break
            collected.extend(data[idx : idx + sub_len])
            idx += sub_len
        if collected:
            chunks.extend(_extract_text_runs(bytes(collected)))
    return chunks


def _extract_pdf_metadata(data: bytes) -> list[str]:
    if not data.startswith(b"%PDF-"):
        raise ValueError("invalid PDF header")
    chunks = _extract_text_runs(data)
    for match in re.finditer(rb"<<(.*?)>>\s*stream\r?\n(.*?)\r?\nendstream", data, re.DOTALL):
        dict_bytes, raw_stream = match.group(1), match.group(2)
        if b"/FlateDecode" in dict_bytes:
            decompressed = zlib.decompress(raw_stream)
            chunks.extend(_extract_text_runs(decompressed))
        else:
            try:
                decompressed = zlib.decompress(raw_stream)
                chunks.extend(_extract_text_runs(decompressed))
            except zlib.error:
                pass
    return chunks


def inspect_binary_file(path: Path, extra_deny: list[str], errors: list[str]) -> None:
    """Inspect supported binary metadata/text; fail closed on unsupported binary formats."""
    rel = path.relative_to(REPO_ROOT)
    ext = path.suffix.lower()
    if ext not in INSPECTABLE_BINARY_EXTENSIONS:
        errors.append(f"{rel}: unsupported binary format for metadata inspection ({ext or 'no extension'})")
        return

    data = path.read_bytes()
    try:
        if ext == ".png":
            extracted = _extract_png_metadata(data)
        elif ext in {".jpg", ".jpeg"}:
            extracted = _extract_jpeg_metadata(data)
        elif ext == ".webp":
            extracted = _extract_webp_metadata(data)
        elif ext == ".gif":
            extracted = _extract_gif_metadata(data)
        elif ext == ".pdf":
            extracted = _extract_pdf_metadata(data)
        else:
            errors.append(f"{rel}: unsupported binary format ({ext})")
            return
    except (ValueError, zlib.error, struct.error) as exc:
        errors.append(f"{rel}: failed to inspect {ext} metadata ({exc})")
        return

    if extracted:
        scan_text_lines(f"{rel} [metadata]", "\n".join(extracted), extra_deny, errors)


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
        lowered = claim_text.lower()
        if "6/10 heard" in lowered:
            errors.append(
                f"evidence/evidence_manifest.json: claim '{cid}' uses inaccurate '6/10 heard' phrasing"
            )

        if has_contradictory_sim_measured(claim_text):
            errors.append(
                f"evidence/evidence_manifest.json: claim '{cid}' has contradictory simulation/measured wording"
            )

        is_simulated = claim.get("is_simulated")
        if is_simulated is not None and not isinstance(is_simulated, bool):
            errors.append(
                f"evidence/evidence_manifest.json: claim '{cid}' has non-boolean is_simulated"
            )
        if is_simulated is True:
            if status in {"live", "dated_baseline"} or status != "simulation":
                errors.append(
                    f"evidence/evidence_manifest.json: claim '{cid}' has is_simulated=true with status {status!r}"
                )
            if has_unnegated_measured(claim_text):
                errors.append(
                    f"evidence/evidence_manifest.json: claim '{cid}' with is_simulated=true claims a measured outcome"
                )
        if is_simulated is False and status == "simulation":
            errors.append(
                f"evidence/evidence_manifest.json: claim '{cid}' has is_simulated=false with status 'simulation'"
            )

        if status == "simulation" and has_unnegated_measured(claim_text):
            errors.append(
                f"evidence/evidence_manifest.json: simulation claim '{cid}' labels output as measured"
            )
        if status in {"live", "dated_baseline"} and any(
            word in lowered for word in ("simulated", "simulation", "illustrative")
        ):
            errors.append(
                f"evidence/evidence_manifest.json: {status} claim '{cid}' uses simulation wording"
            )


def main() -> int:
    """Run all public repository validation checks."""
    errors: list[str] = []
    extra_deny, denylist_path = load_extra_denylist(errors)

    for path in iter_public_files(REPO_ROOT, denylist_path):
        rel = path.relative_to(REPO_ROOT)
        check_repo_path(rel, extra_deny, errors)

        ext = path.suffix.lower()
        if ext == ".zip":
            errors.append(f"{rel}: ZIP archives must not be committed to the public repo")
            continue
        if ext in INSPECTABLE_BINARY_EXTENSIONS:
            inspect_binary_file(path, extra_deny, errors)
            continue

        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            inspect_binary_file(path, extra_deny, errors)
            continue

        check_contradictions = ext in {".md", ".html", ".js", ".json"} and path.name != "validate_public.py"
        scan_text_lines(str(rel), text, extra_deny, errors, check_contradictions=check_contradictions)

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
