import base64
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from scripts import prepare_theme_review as review
from scripts.theme_submission import HTTPClient, SubmissionError, TransientError
from test_theme_submission import make_theme_zip, VALID_PNG


class ReviewPackageTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name) / ".ai-review"
        self.package = make_theme_zip()
        self.client = Mock(spec=HTTPClient)
        self.client.download.return_value = self.package
        self.client.download_preview.return_value = VALID_PNG
        self.theme = {
            "short": "TestTheme", "version": "1.2.3", "name": "Main",
            "sha256": hashlib.sha256(self.package).hexdigest(),
            "description": {"zh-CN": "主题"}, "url": "https://github.com/example/theme",
            "preview": "https://example.org/preview.png",
            "download": "https://github.com/example/theme/releases/download/v1.2.3/theme.zip",
        }
        self.readme = {"encoding": "base64", "content": base64.b64encode(b"# Public").decode()}

    def prepare(self):
        review.prepare(self.theme, self.directory, self.client)
        return json.loads((self.directory / "review-targets.json").read_text())["targets"][0]

    def test_pinned_release_readme_and_preview(self):
        self.client.get_github_json.side_effect = [{"tag_name": "v1.2.3", "body": "Notes"}, self.readme]
        target = self.prepare()
        self.assertEqual(target["readme_ref"], "v1.2.3")
        self.assertEqual(target["description"], {"zh-CN": "主题"})
        self.assertEqual((self.directory / target["package"]).read_bytes(), self.package)
        self.assertEqual((self.directory / target["preview"]).read_bytes(), VALID_PNG)
        self.assertEqual((self.directory / target["release"]).read_text(), "Notes")
        self.assertEqual((self.directory / target["readme"]).read_text(), "# Public")
        self.client.get_github_json.assert_any_call("/repos/example/theme/readme?ref=v1.2.3")
        self.client.get_github_json.assert_any_call("/repos/example/theme/releases/tags/v1.2.3")

    def test_optional_docs_and_preview(self):
        self.client.get_github_json.side_effect = [TransientError(), SubmissionError(), self.readme]
        self.client.download_preview.return_value = b"html"
        target = self.prepare()
        self.assertNotIn("release", target)
        self.assertEqual(target["readme_ref"], "default branch")
        self.assertIsNone(target["preview"])

    def test_external_project(self):
        self.theme["url"] = "https://example.org/theme"
        self.theme["download"] = "https://example.org/theme.zip"
        self.assertNotIn("readme", self.prepare())
        self.client.get_github_json.assert_not_called()

    def test_wrong_tag_is_not_labelled_as_matching_release(self):
        self.client.get_github_json.side_effect = [{"tag_name": "v9", "body": "new"}, self.readme]
        self.assertNotIn("release", self.prepare())

    def test_mismatched_package_rejected_before_review(self):
        for field in ("sha256", "version", "short"):
            with self.subTest(field=field):
                original = self.theme[field]
                self.theme[field] = "incorrect"
                with self.assertRaises(SubmissionError):
                    self.prepare()
                self.theme[field] = original
        self.assertFalse(self.directory.exists())
        self.client.get_github_json.assert_not_called()
