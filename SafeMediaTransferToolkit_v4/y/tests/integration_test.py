#!/usr/bin/env python3
import json
import shutil
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from smart_media_transfer import Config, Executor, Planner, file_sha256


def make_pattern(path: Path, size=(1600, 1200), fmt="JPEG", quality=95):
    path.parent.mkdir(parents=True, exist_ok=True)
    img = Image.new("RGB", size, (32, 80, 140))
    d = ImageDraw.Draw(img)
    for i in range(0, size[0], max(20, size[0] // 20)):
        d.line((i, 0, size[0] - i // 2, size[1]), fill=(220, (i * 3) % 255, 70), width=max(2, size[0] // 300))
    d.ellipse((size[0] // 4, size[1] // 4, 3 * size[0] // 4, 3 * size[1] // 4), outline=(255, 255, 255), width=max(3, size[0] // 200))
    d.text((size[0] // 3, size[1] // 2), "SAME PHOTO", fill=(255, 245, 20))
    img.save(path, format=fmt, quality=quality)


def run():
    with tempfile.TemporaryDirectory(prefix="smt_test_") as td:
        base = Path(td)
        src1, src2, dest = base / "source one", base / "source two", base / "destination"
        src1.mkdir(); src2.mkdir(); dest.mkdir()

        # Existing misaligned destination data and a lower-resolution visual copy.
        (dest / "old random folder").mkdir()
        (dest / "old random folder" / "same.txt").write_text("exact duplicate content", encoding="utf-8")
        make_pattern(dest / "misc" / "old_photo.jpg", size=(400, 300), fmt="JPEG", quality=55)

        # Sources: exact duplicate, better visual version, exact copy across a second source,
        # a corrupted image, and documents that should be segregated by format.
        (src1 / "renamed_exact.txt").write_text("exact duplicate content", encoding="utf-8")
        make_pattern(src1 / "better_different_name.png", size=(1600, 1200), fmt="PNG")
        shutil.copy2(src1 / "better_different_name.png", src2 / "another_name.png")
        (src1 / "broken.jpg").write_bytes(b"not a real image")
        Image.new("RGB", (300, 200), "white").save(src1 / "manual.pdf", "PDF")
        (src2 / "notes.doc").write_bytes(b"legacy word placeholder")

        cfg = Config(
            sources=[str(src1), str(src2)], destination=str(dest), mode="move",
            visual_threshold=8, review_threshold=12, reconcile_destination=True,
        )
        planner = Planner(cfg, logger=lambda _: None)
        try:
            plan = planner.analyze()
            actions = [p.action for p in plan]
            reasons = [p.reason for p in plan]
            assert any("Byte-identical" in r for r in reasons), reasons
            assert any("visual duplicate" in r for r in reasons), reasons
            assert any(p.action == "QUARANTINE_MOVE" and "broken.jpg" in p.source for p in plan)
            assert any("DOCUMENTS/PDF" in p.target.replace("\\", "/") for p in plan if "manual.pdf" in p.source)
            assert any("DOCUMENTS/WORD" in p.target.replace("\\", "/") for p in plan if "notes.doc" in p.source)
            assert (planner.report_dir / "plan.csv").exists()
            assert (planner.report_dir / "review_needed.csv").exists()

            result = Executor(plan, logger=lambda _: None).execute(planner.report_dir)
            assert result["failed"] == 0, (result, json.loads((planner.report_dir / "execution_result.json").read_text()))

            master_files = [p for p in (dest / "MASTER").rglob("*") if p.is_file()]
            duplicate_files = [p for p in (dest / "DUPLICATES").rglob("*") if p.is_file()]
            corrupt_files = [p for p in (dest / "CORRUPTED").rglob("*") if p.is_file()]
            deleted_files = [p for p in (dest / "DELETED").rglob("*") if p.is_file()]
            assert master_files, "No master files"
            assert duplicate_files, "No quarantined duplicates"
            assert corrupt_files, "No corrupted quarantine"
            assert deleted_files, "No lower-quality destination replacement"
            assert any("PDF" in p.parts for p in master_files), master_files
            assert any("WORD" in p.parts for p in master_files), master_files
            assert not any(src1.rglob("*")), "Move mode left source-one files"
            assert not any(src2.rglob("*")), "Move mode left source-two files"

            # Every master hash must be unique.
            hashes = [file_sha256(p) for p in master_files]
            assert len(hashes) == len(set(hashes)), "Duplicate content remained in MASTER"
            print("INTEGRATION TEST PASSED")
            print(json.dumps({
                "plan_items": len(plan), "master_files": len(master_files),
                "duplicate_files": len(duplicate_files), "corrupt_files": len(corrupt_files),
                "deleted_files": len(deleted_files), "execution": result,
            }, indent=2))
        finally:
            planner.close()


if __name__ == "__main__":
    run()
