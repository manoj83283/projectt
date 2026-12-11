#!/usr/bin/env python3
import tempfile
import sys
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from smart_media_transfer import Config, Executor, Planner


def inventory(root: Path):
    excluded = {"REPORTS", ".SMT"}
    return sorted((str(p.relative_to(root)), p.read_bytes()) for p in root.rglob("*") if p.is_file() and not (set(p.relative_to(root).parts) & excluded))


def run():
    with tempfile.TemporaryDirectory(prefix="smt_safety_") as td:
        base = Path(td); src = base / "src"; dest = base / "dest"
        src.mkdir(); dest.mkdir()
        Image.new("RGB", (80, 60), "red").save(src / "photo.jpg")
        (dest / "wrong").mkdir(); (dest / "wrong" / "data.csv").write_text("a,b\n1,2\n", encoding="utf-8")
        before_src, before_dest = inventory(src), inventory(dest)

        dry = Planner(Config([str(src)], str(dest), mode="dry-run"), logger=lambda _: None)
        try:
            plan = dry.analyze()
            assert plan
            assert inventory(src) == before_src
            assert inventory(dest) == before_dest
        finally:
            dry.close()

        copy = Planner(Config([str(src)], str(dest), mode="copy"), logger=lambda _: None)
        try:
            plan = copy.analyze()
            result = Executor(plan, logger=lambda _: None).execute(copy.report_dir)
            assert result["failed"] == 0
            assert (src / "photo.jpg").exists(), "Copy mode removed source"
            assert any((dest / "MASTER" / "IMAGES" / "JPG").rglob("photo.jpg"))
            assert any((dest / "MASTER" / "DOCUMENTS" / "EXCEL").rglob("data.csv"))
        finally:
            copy.close()
    print("SAFETY TEST PASSED")


if __name__ == "__main__":
    run()
