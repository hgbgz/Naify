"""소스 실행 환경의 개발 표시 회귀 검증."""

import subprocess
import unittest
from unittest.mock import patch

from core import naify_paths


class SourceChannelTests(unittest.TestCase):
    def test_development_branch(self):
        with patch.object(naify_paths.sys, "frozen", False, create=True), \
                patch.object(naify_paths.subprocess, "run", return_value=subprocess.CompletedProcess([], 0, "regression-check\n")):
            self.assertTrue(naify_paths.is_development_source())

    def test_main_and_detached_head(self):
        with patch.object(naify_paths.sys, "frozen", False, create=True):
            for result in (subprocess.CompletedProcess([], 0, "main\n"), subprocess.CompletedProcess([], 1, "")):
                with patch.object(naify_paths.subprocess, "run", return_value=result):
                    self.assertFalse(naify_paths.is_development_source())

    def test_missing_git(self):
        with patch.object(naify_paths.sys, "frozen", False, create=True), \
                patch.object(naify_paths.subprocess, "run", side_effect=FileNotFoundError):
            self.assertFalse(naify_paths.is_development_source())

    def test_frozen_build_does_not_call_git(self):
        with patch.object(naify_paths.sys, "frozen", True, create=True), \
                patch.object(naify_paths.subprocess, "run") as run:
            self.assertFalse(naify_paths.is_development_source())
            run.assert_not_called()
