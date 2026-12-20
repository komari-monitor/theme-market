"""Prepare one verified catalog package and optional public disclosures for offline review."""

import argparse
import base64
import hashlib
import json
import os
import re
import subprocess
from pathlib import Path
from urllib.parse import quote, unquote, urlparse

from scripts.theme_submission import (
    HTTPClient, SubmissionError, TransientError, inspect_theme_package,
    normalize_preview_url, parse_github_repository, validate_preview_image, validate_short,
)


def release_tag(download, owner, repo):
    url = urlparse(download)
    parts = url.path.strip("/").split("/")
    if (url.hostname not in ("github.com", "www.github.com") or len(parts) != 6
            or [part.lower() for part in parts[:2]] != [owner.lower(), repo.lower()]
            or parts[2:4] != ["releases", "download"]):
        return None
    return unquote(parts[4]) or None


def disclosures(theme, client, directory):
    files = {}
    # Public documentation and previews are optional. Never substitute a different release.
    try:
        owner, repo = parse_github_repository(theme["url"])
    except SubmissionError:
        return files
    root = f"/repos/{quote(owner, safe='')}/{quote(repo, safe='')}"
    tag = release_tag(theme["download"], owner, repo)
    if tag:
        try:
            release = client.get_github_json(f"{root}/releases/tags/{quote(tag, safe='')}")
            if release.get("tag_name") == tag and release.get("body"):
                (directory / "release.md").write_text(release["body"], encoding="utf-8")
                files.update(release="release.md", release_tag=tag)
        except (SubmissionError, TransientError, OSError, ValueError):
            print("Release notes unavailable")
    for ref in ([tag, None] if tag else [None]):
        try:
            query = f"?ref={quote(ref, safe='')}" if ref else ""
            readme = client.get_github_json(f"{root}/readme{query}")
            if readme.get("encoding") != "base64" or not readme.get("content"):
                continue
            text = base64.b64decode(readme["content"]).decode("utf-8")
            (directory / "README.md").write_text(text, encoding="utf-8")
            files.update(readme="README.md", readme_ref=ref or "default branch")
            break
        except (SubmissionError, TransientError, OSError, ValueError):
            print("README unavailable for", "release" if ref else "default branch")
    return files


def preview(url, client, directory):
    if not url:
        return None
    try:
        data = client.download_preview(normalize_preview_url(url))
        validate_preview_image(data)
        extension = next(ext for signature, ext in [
            (b"\x89PNG", "png"), (b"\xff\xd8", "jpg"), (b"GIF", "gif"),
            (b"RIFF", "webp"), (b"", "avif"),
        ] if data.startswith(signature))
        filename = f"preview.{extension}"
        (directory / filename).write_bytes(data)
        return filename
    except (SubmissionError, TransientError, OSError, ValueError):
        print("Preview unavailable")
        return None


def prepare(theme, directory, client):
    short = validate_short(theme["short"])
    data = client.download(theme["download"])
    if hashlib.sha256(data).hexdigest() != theme["sha256"]:
        raise SubmissionError("ZIP SHA-256 does not match the PR catalog")
    manifest = inspect_theme_package(data)
    if manifest["short"] != short or manifest["version"] != theme["version"]:
        raise SubmissionError("ZIP short/version does not match the PR catalog")
    directory.mkdir(parents=True, exist_ok=False)
    (directory / "theme.zip").write_bytes(data)
    target = {
        "short": short, "version": theme["version"], "name": theme["name"],
        "description": theme.get("description", ""), "source": theme["url"],
        "sha256": theme["sha256"], "package": "theme.zip",
        "manifest": "komari-theme.json (inside theme.zip)",
        "preview": preview(theme.get("preview"), client, directory),
        **disclosures(theme, client, directory),
    }
    (directory / "review-targets.json").write_text(
        json.dumps({"targets": [target]}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    print(f"Verified {short}. README: {'readme' in target}, release: {'release' in target}, preview: {bool(target['preview'])}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--head", required=True)
    parser.add_argument("--short", required=True)
    args = parser.parse_args()
    if not re.fullmatch("[a-f0-9]{40}", args.head):
        parser.error("Expected a pinned pull request SHA")
    catalog = json.loads(subprocess.check_output(["git", "show", f"{args.head}:v1.json"]))
    [theme] = [item for item in catalog["themes"] if item["short"] == args.short]
    prepare(theme, Path(".ai-review"), HTTPClient(os.getenv("GITHUB_TOKEN")))
