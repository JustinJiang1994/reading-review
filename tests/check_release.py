"""Check the exact files needed by a split release, optionally against Git's index."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def release_files():
    page = (ROOT / "index.html").read_bytes()
    if len(page) >= 180000:
        raise ValueError(f"Shelf size exceeded: {len(page)} bytes")
    raw = re.search(rb'id="book">(.*?)</script>', page, re.S)[1]
    data = json.loads(raw)
    if not data.get("readerStyle") or not data.get("rotationAsset"):
        raise ValueError("Expected a split web build")
    files = {"index.html"}
    for asset in set(re.findall(r'"(volumes/[^"]+)"', raw.decode())):
        if not re.fullmatch(r"volumes/[a-f0-9]{24}\.(js|css)", asset):
            raise ValueError(asset)
        payload = (ROOT / asset).read_bytes()
        if Path(asset).stem != hashlib.sha256(payload).hexdigest()[:24]:
            raise ValueError(f"Asset hash mismatch: {asset}")
        files.add(asset)
    if (ROOT / data["readerStyle"]).read_bytes() != (ROOT / "reader.css").read_bytes():
        raise ValueError("Rebuild the release after updating reader.css")
    for book in data["books"]:
        cover = book["metadata"].get("coverFile")
        if not cover:
            continue
        if not re.fullmatch(r"covers/[\w.-]+", cover):
            raise ValueError(cover)
        files.add(cover)
        if book.get("small"):
            files.add(cover.replace("covers/", "covers/small-", 1))
    for name in files:
        if not (ROOT / name).is_file() or (ROOT / name).stat().st_size == 0:
            raise ValueError(f"Missing or empty release file: {name}")
    return sorted(files)


def check_index(files):
    tracked = set(subprocess.check_output(["git", "ls-files"], cwd=ROOT, text=True).splitlines())
    missing = set(files) - tracked
    if missing:
        raise ValueError(f"Release files missing from Git: {sorted(missing)}")
    if any(p.startswith((".weread-local/", "node_modules/", ".env")) for p in tracked):
        raise ValueError("Private local files or dependencies in Git")
    subprocess.run(["git", "diff", "--exit-code", "--quiet", "--", *files], cwd=ROOT, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--staged", action="store_true", help="Verify files in Git before pushing")
    parser.add_argument("--list", action="store_true", help="Print paths for packaging")
    args = parser.parse_args()
    files = release_files()
    if args.staged:
        check_index(files)
    if args.list:
        print(*files, sep="\n")
    else:
        print(f"{len(files)} release files OK")
