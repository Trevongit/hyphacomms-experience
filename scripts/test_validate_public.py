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

    def test_same_clause_negation_is_allowed(self) -> None:
        text = "Interactive counters are deterministic client-side simulations, not measured production telemetry."
        self.assertFalse(vp.has_unnegated_measured(text))
        self.assertFalse(vp.has_contradictory_sim_measured(text))


class TestGate2Checks(unittest.TestCase):
    """Smoke checks for Gate 2 verification helpers."""

    def test_repo_passes_gate2(self) -> None:
        errors: list[str] = []
        vg2.run_public_validator(errors)
        vg2.check_xss_sinks(errors)
        vg2.check_csp(errors)
        vg2.check_shell_honesty(errors)
        self.assertEqual(errors, [])


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    unittest.main()
