#!/usr/bin/env python3
"""Regression tests for validate_public.py and verify_gate2.py."""

from __future__ import annotations

import importlib.util
import sys
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent


def _load_module(name: str):
    spec = importlib.util.spec_from_file_location(name, SCRIPTS_DIR / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    spec.loader.exec_module(mod)
    return mod


vp = _load_module("validate_public")
vg2 = _load_module("verify_gate2")


class TestClauseScopedMeasuredCheck(unittest.TestCase):
    """Ensure a negation in one clause cannot mask a positive measured assertion in another."""

    def test_unrelated_not_measured_does_not_mask_measured_claim(self) -> None:
        text = "Baseline A was not measured, while simulated counter B is a measured outcome."
        self.assertTrue(vp.has_unnegated_measured(text))
        self.assertTrue(vp.has_contradictory_sim_measured(text))

    def test_contrastive_conjunction_stops_negation_scope(self) -> None:
        for text in (
            "Simulation is not measured but measured at 4",
            "Simulated results are not estimates but measured outcomes.",
        ):
            with self.subTest(text=text):
                self.assertTrue(vp.has_unnegated_measured(text))
                self.assertTrue(vp.has_contradictory_sim_measured(text))

    def test_telemetry_negation_does_not_mask_measured_assertion(self) -> None:
        text = "Simulated counters are measured outcomes, not actual telemetry."
        self.assertTrue(vp.has_unnegated_measured(text))
        self.assertTrue(vp.has_contradictory_sim_measured(text))

    def test_same_clause_negation_is_allowed(self) -> None:
        text = "Interactive counters are deterministic client-side simulations, not measured production telemetry."
        self.assertFalse(vp.has_unnegated_measured(text))
        self.assertFalse(vp.has_contradictory_sim_measured(text))


class TestGate2Checks(unittest.TestCase):
    """Smoke and regression checks for Gate 2 verification helpers."""

    def test_repo_passes_gate2(self) -> None:
        errors: list[str] = []
        vg2.run_public_validator(errors)
        vg2.check_xss_sinks(errors)
        vg2.check_csp(errors)
        vg2.check_shell_honesty(errors)
        self.assertEqual(errors, [])

    def test_duplicate_and_override_csp_directives_fail(self) -> None:
        dup_policy = (
            "default-src 'self'; img-src 'self'; style-src 'self'; "
            "script-src *; script-src 'self'; font-src 'self'; "
            "connect-src 'none'; media-src 'none'; object-src 'none'; "
            "base-uri 'none'; form-action 'none'"
        )
        errs: list[str] = []
        vg2.validate_csp_policy(dup_policy, errs, source="test.html")
        self.assertTrue(any("duplicate CSP directive 'script-src'" in e for e in errs), errs)

        override_policy = (
            "default-src 'self'; img-src 'self'; style-src 'self'; "
            "script-src 'self'; script-src-elem *; script-src-attr 'unsafe-inline'; "
            "font-src 'self'; connect-src 'none'; media-src 'none'; "
            "object-src 'none'; base-uri 'none'; form-action 'none'"
        )
        errs2: list[str] = []
        vg2.validate_csp_policy(override_policy, errs2, source="test.html")
        self.assertTrue(any("script-src-elem" in e for e in errs2), errs2)
        self.assertTrue(any("script-src-attr" in e for e in errs2), errs2)

    def test_bracket_access_xss_sinks_detected(self) -> None:
        for expr in ('node["innerHTML"] = v;', "node['outerHTML'] = v;", 'document["write"](x);'):
            with self.subTest(expr=expr):
                self.assertIsNotNone(vg2.DANGEROUS_DOM_SINKS_RE.search(expr))


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    unittest.main()
