#!/usr/bin/env python3
"""Smart Media Transfer Toolkit 3.0

Destination-aware, preview-first file consolidation for Windows/Linux/macOS.
It scans existing destination content and multiple sources, identifies exact and
conservative visual duplicates, chooses the best image copy, organizes files,
and performs verified copy/move operations without permanent deletion.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import json
import math
import os
import queue
import shutil
import sqlite3
import sys
import threading
import time
import traceback
import zipfile
from collections import defaultdict
from dataclasses import asdict, dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Callable, Iterable, Optional

try:
    from PIL import Image, ImageFile, ImageFilter, ImageStat
    import numpy as np
    ImageFile.LOAD_TRUNCATED_IMAGES = False
    PIL_AVAILABLE = True
except Exception:
    PIL_AVAILABLE = False

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
except Exception:
    pass

try:
    import fitz  # PyMuPDF
    FITZ_AVAILABLE = True
except Exception:
    FITZ_AVAILABLE = False

APP_NAME = "Smart Media Transfer Toolkit"
VERSION = "3.0.0"
CONTROL_DIRS = {"MASTER", "DUPLICATES", "DELETED", "CORRUPTED", "REVIEW", "REPORTS", ".SMT"}
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".tif", ".tiff", ".webp", ".heic", ".heif", ".avif", ".dng"}
VIDEO_EXTS = {".mp4", ".mov", ".m4v", ".avi", ".mkv", ".wmv", ".webm", ".mpeg", ".mpg", ".3gp", ".mts", ".m2ts"}
AUDIO_EXTS = {".mp3", ".wav", ".flac", ".aac", ".m4a", ".ogg", ".wma", ".aiff"}
PDF_EXTS = {".pdf"}
WORD_EXTS = {".doc", ".docx", ".odt", ".rtf"}
EXCEL_EXTS = {".xls", ".xlsx", ".xlsm", ".ods", ".csv"}
POWERPOINT_EXTS = {".ppt", ".pptx", ".odp"}
TEXT_EXTS = {".txt", ".md", ".log", ".json", ".xml", ".yaml", ".yml"}
EBOOK_EXTS = {".epub", ".mobi", ".azw", ".azw3"}
ARCHIVE_EXTS = {".zip", ".rar", ".7z", ".tar", ".gz", ".bz2", ".xz"}
CODE_EXTS = {".py", ".js", ".ts", ".java", ".c", ".cpp", ".h", ".cs", ".go", ".rs", ".sql", ".html", ".css"}
OFFICE_ZIP_EXTS = {".docx", ".xlsx", ".xlsm", ".pptx", ".odt", ".ods", ".odp", ".epub"}
FORMAT_PRIORITY = {"DNG": 100, "TIFF": 95, "TIF": 95, "PNG": 85, "HEIC": 80, "HEIF": 80, "AVIF": 78, "WEBP": 72, "JPEG": 68, "JPG": 68, "BMP": 55, "GIF": 40}


def now_stamp() -> str:
    return datetime.now().strftime("%Y%m%d_%H%M%S")


def human_bytes(n: int) -> str:
    units = ["B", "KB", "MB", "GB", "TB", "PB"]
    value = float(n)
    for unit in units:
        if value < 1024 or unit == units[-1]:
            return f"{value:.2f} {unit}"
        value /= 1024
    return f"{value:.2f} PB"


def is_relative_to(path: Path, parent: Path) -> bool:
    try:
        path.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def safe_name(value: str) -> str:
    bad = '<>:"/\\|?*\0'
    cleaned = "".join("_" if c in bad else c for c in value).strip(" .")
    return cleaned or "unnamed"


def file_sha256(path: Path, chunk: int = 8 * 1024 * 1024) -> str:
    h = hashlib.sha256()
    with path.open("rb", buffering=0) as f:
        while True:
            block = f.read(chunk)
            if not block:
                break
            h.update(block)
    return h.hexdigest()


def quick_fingerprint(path: Path, size: int, sample: int = 1024 * 1024) -> str:
    h = hashlib.blake2b(digest_size=16)
    h.update(str(size).encode("ascii"))
    with path.open("rb", buffering=0) as f:
        h.update(f.read(sample))
        if size > sample * 2:
            f.seek(max(0, size - sample))
            h.update(f.read(sample))
    return h.hexdigest()


def hamming_hex(a: str, b: str) -> int:
    return (int(a, 16) ^ int(b, 16)).bit_count()


def bits_to_hex(bits) -> str:
    value = 0
    for bit in np.asarray(bits, dtype=bool).flatten():
        value = (value << 1) | int(bit)
    width = (len(np.asarray(bits).flatten()) + 3) // 4
    return f"{value:0{width}x}"


def dhash_image(img) -> str:
    data = np.asarray(img.convert("L").resize((9, 8), Image.Resampling.LANCZOS), dtype=np.float32)
    return bits_to_hex(data[:, 1:] > data[:, :-1])


def phash_image(img) -> str:
    """64-bit perceptual hash using a small, dependency-light 2-D DCT."""
    data = np.asarray(img.convert("L").resize((32, 32), Image.Resampling.LANCZOS), dtype=np.float64)
    n = 32
    x = np.arange(n)
    k = np.arange(n)[:, None]
    matrix = np.cos((math.pi / n) * (x + 0.5) * k)
    matrix[0, :] *= 1 / math.sqrt(2)
    matrix *= math.sqrt(2 / n)
    dct = matrix @ data @ matrix.T
    low = dct[:8, :8]
    median = np.median(low.flatten()[1:])
    return bits_to_hex(low > median)


def whash_image(img) -> str:
    """64-bit Haar-wavelet hash compatible with the tool's distance policy."""
    data = np.asarray(img.convert("L").resize((16, 16), Image.Resampling.LANCZOS), dtype=np.float64)
    rows = (data[:, 0::2] + data[:, 1::2]) / math.sqrt(2)
    low = (rows[0::2, :] + rows[1::2, :]) / math.sqrt(2)
    return bits_to_hex(low > np.median(low))


@dataclass
class FileRecord:
    path: str
    origin: str
    origin_label: str
    relative: str
    size: int
    mtime_ns: int
    extension: str
    category: str = ""
    format_group: str = ""
    year: int = 0
    quick_hash: str = ""
    sha256: str = ""
    corrupt: bool = False
    corrupt_reason: str = ""
    width: int = 0
    height: int = 0
    bit_depth: int = 0
    sharpness: float = 0.0
    phash: str = ""
    dhash: str = ""
    whash: str = ""
    quality_score: float = 0.0

    @property
    def p(self) -> Path:
        return Path(self.path)

    @property
    def is_image(self) -> bool:
        return self.extension in IMAGE_EXTS


@dataclass
class PlanItem:
    action: str
    source: str
    target: str
    reason: str
    origin: str
    winner: str = ""
    confidence: str = ""
    expected_sha256: str = ""
    size: int = 0
    status: str = "PLANNED"
    error: str = ""


@dataclass
class Config:
    sources: list[str]
    destination: str
    mode: str = "dry-run"
    visual_threshold: int = 8
    review_threshold: int = 12
    reconcile_destination: bool = True
    include_hidden: bool = False
    min_image_size: int = 4096
    report_dir: str = ""


class HashCache:
    def __init__(self, db_path: Path):
        db_path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(db_path))
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=NORMAL")
        self.conn.execute("""CREATE TABLE IF NOT EXISTS file_cache(
            path TEXT PRIMARY KEY, size INTEGER, mtime_ns INTEGER,
            quick_hash TEXT, sha256 TEXT, corrupt INTEGER, corrupt_reason TEXT,
            width INTEGER, height INTEGER, bit_depth INTEGER, sharpness REAL,
            phash TEXT, dhash TEXT, whash TEXT, quality_score REAL, updated REAL)""")
        self.conn.commit()

    def get(self, rec: FileRecord) -> Optional[dict]:
        row = self.conn.execute("SELECT quick_hash,sha256,corrupt,corrupt_reason,width,height,bit_depth,sharpness,phash,dhash,whash,quality_score FROM file_cache WHERE path=? AND size=? AND mtime_ns=?", (rec.path, rec.size, rec.mtime_ns)).fetchone()
        if not row:
            return None
        keys = ["quick_hash", "sha256", "corrupt", "corrupt_reason", "width", "height", "bit_depth", "sharpness", "phash", "dhash", "whash", "quality_score"]
        return dict(zip(keys, row))

    def put(self, rec: FileRecord) -> None:
        self.conn.execute("""INSERT OR REPLACE INTO file_cache
            (path,size,mtime_ns,quick_hash,sha256,corrupt,corrupt_reason,width,height,bit_depth,sharpness,phash,dhash,whash,quality_score,updated)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
            (rec.path, rec.size, rec.mtime_ns, rec.quick_hash, rec.sha256, int(rec.corrupt), rec.corrupt_reason,
             rec.width, rec.height, rec.bit_depth, rec.sharpness, rec.phash, rec.dhash, rec.whash, rec.quality_score, time.time()))

    def commit(self) -> None:
        self.conn.commit()

    def close(self) -> None:
        self.conn.commit()
        self.conn.close()


class UnionFind:
    def __init__(self, n: int):
        self.parent = list(range(n))
        self.rank = [0] * n

    def find(self, x: int) -> int:
        while self.parent[x] != x:
            self.parent[x] = self.parent[self.parent[x]]
            x = self.parent[x]
        return x

    def union(self, a: int, b: int) -> None:
        ra, rb = self.find(a), self.find(b)
        if ra == rb:
            return
        if self.rank[ra] < self.rank[rb]:
            ra, rb = rb, ra
        self.parent[rb] = ra
        if self.rank[ra] == self.rank[rb]:
            self.rank[ra] += 1


class Planner:
    def __init__(self, cfg: Config, logger: Callable[[str], None] = print):
        self.cfg = cfg
        self.log = logger
        self.destination = Path(cfg.destination).expanduser().resolve()
        self.sources = [Path(p).expanduser().resolve() for p in cfg.sources]
        self.run_id = now_stamp()
        report_base = Path(cfg.report_dir).expanduser().resolve() if cfg.report_dir else self.destination / "REPORTS"
        self.report_dir = report_base / f"run_{self.run_id}"
        self.report_dir.mkdir(parents=True, exist_ok=True)
        self.cache = HashCache(self.destination / ".SMT" / "index.sqlite3")
        self.records: list[FileRecord] = []
        self.plan: list[PlanItem] = []
        self.review_pairs: list[dict] = []
        self.reserved_targets: set[str] = set()
        self.stats = defaultdict(int)

    def validate(self) -> None:
        if not self.sources:
            raise ValueError("At least one source folder is required.")
        for source in self.sources:
            if not source.is_dir():
                raise ValueError(f"Source folder not found: {source}")
            if source == self.destination or is_relative_to(source, self.destination) or is_relative_to(self.destination, source):
                raise ValueError(f"Source and destination must not contain one another: {source} / {self.destination}")
        self.destination.mkdir(parents=True, exist_ok=True)
        if self.cfg.mode not in {"dry-run", "copy", "move"}:
            raise ValueError("Mode must be dry-run, copy, or move.")
        if not (0 <= self.cfg.visual_threshold <= self.cfg.review_threshold <= 32):
            raise ValueError("Require 0 <= visual threshold <= review threshold <= 32.")

    def classify(self, path: Path) -> tuple[str, str]:
        ext = path.suffix.lower()
        if ext in IMAGE_EXTS: return "IMAGES", ext[1:].upper() or "UNKNOWN"
        if ext in VIDEO_EXTS: return "VIDEOS", ext[1:].upper() or "UNKNOWN"
        if ext in AUDIO_EXTS: return "AUDIO", ext[1:].upper() or "UNKNOWN"
        if ext in PDF_EXTS: return "DOCUMENTS", "PDF"
        if ext in WORD_EXTS: return "DOCUMENTS", "WORD"
        if ext in EXCEL_EXTS: return "DOCUMENTS", "EXCEL"
        if ext in POWERPOINT_EXTS: return "DOCUMENTS", "POWERPOINT"
        if ext in TEXT_EXTS: return "DOCUMENTS", "TEXT"
        if ext in EBOOK_EXTS: return "DOCUMENTS", "EBOOKS"
        if ext in ARCHIVE_EXTS: return "ARCHIVES", ext[1:].upper() or "UNKNOWN"
        if ext in CODE_EXTS: return "CODE", ext[1:].upper() or "UNKNOWN"
        return "OTHER", ext[1:].upper() if ext else "NO_EXTENSION"

    def scan_tree(self, root: Path, origin: str, label: str) -> None:
        self.log(f"Scanning {origin}: {root}")
        for dirpath, dirnames, filenames in os.walk(root):
            dp = Path(dirpath)
            if origin == "destination":
                rel_parts = dp.relative_to(root).parts
                if rel_parts and rel_parts[0].upper() in {"DUPLICATES", "DELETED", "CORRUPTED", "REVIEW", "REPORTS", ".SMT"}:
                    dirnames[:] = []
                    continue
                dirnames[:] = [d for d in dirnames if d.upper() not in {"DUPLICATES", "DELETED", "CORRUPTED", "REVIEW", "REPORTS", ".SMT"}]
            if not self.cfg.include_hidden:
                dirnames[:] = [d for d in dirnames if not d.startswith(".")]
            for name in filenames:
                if not self.cfg.include_hidden and name.startswith("."):
                    continue
                p = dp / name
                try:
                    if p.is_symlink() or not p.is_file():
                        continue
                    st = p.stat()
                    category, fmt = self.classify(p)
                    year = datetime.fromtimestamp(st.st_mtime).year
                    self.records.append(FileRecord(
                        path=str(p.resolve()), origin=origin, origin_label=label,
                        relative=str(p.relative_to(root)), size=st.st_size, mtime_ns=st.st_mtime_ns,
                        extension=p.suffix.lower(), category=category, format_group=fmt, year=year))
                    self.stats["files_scanned"] += 1
                    self.stats["bytes_scanned"] += st.st_size
                except (OSError, PermissionError) as e:
                    self.log(f"WARN cannot inspect {p}: {e}")
                    self.stats["scan_errors"] += 1

    def scan(self) -> None:
        if self.cfg.reconcile_destination:
            self.scan_tree(self.destination, "destination", "DESTINATION")
        for i, source in enumerate(self.sources, 1):
            self.scan_tree(source, "source", f"SOURCE_{i}_{safe_name(source.name)}")
        self.log(f"Discovered {len(self.records):,} files ({human_bytes(self.stats['bytes_scanned'])}).")

    def apply_cached(self, rec: FileRecord) -> bool:
        cached = self.cache.get(rec)
        if not cached:
            return False
        for key, value in cached.items():
            setattr(rec, key, bool(value) if key == "corrupt" else (value or "" if key in {"quick_hash", "sha256", "corrupt_reason", "phash", "dhash", "whash"} else value or 0))
        return True

    def inspect_file(self, rec: FileRecord) -> None:
        if self.apply_cached(rec):
            return
        p = rec.p
        try:
            rec.quick_hash = quick_fingerprint(p, rec.size)
            if rec.size == 0:
                raise ValueError("Zero-byte file")
            if rec.is_image:
                if not PIL_AVAILABLE:
                    raise RuntimeError("Pillow/numpy not installed; image validation unavailable")
                with Image.open(p) as img:
                    img.verify()
                with Image.open(p) as img:
                    img.load()
                    rec.width, rec.height = img.size
                    mode_bits = {"1": 1, "L": 8, "P": 8, "RGB": 24, "RGBA": 32, "I;16": 16, "I": 32, "F": 32}
                    rec.bit_depth = mode_bits.get(img.mode, max(8, len(img.getbands()) * 8))
                    gray = img.convert("L")
                    thumb = gray.copy()
                    thumb.thumbnail((1024, 1024))
                    edges = thumb.filter(ImageFilter.FIND_EDGES)
                    rec.sharpness = float(ImageStat.Stat(edges).rms[0])
                    rec.phash = phash_image(img)
                    rec.dhash = dhash_image(img)
                    rec.whash = whash_image(img)
                    exif = img.getexif()
                    date_text = exif.get(36867) or exif.get(306)
                    if date_text:
                        try:
                            rec.year = datetime.strptime(str(date_text)[:19], "%Y:%m:%d %H:%M:%S").year
                        except ValueError:
                            pass
                    pixels = max(1, rec.width * rec.height)
                    fmt = (img.format or rec.extension[1:]).upper()
                    rec.quality_score = (math.log10(pixels) * 1_000_000 + rec.bit_depth * 10_000 + min(rec.sharpness, 255) * 100 + FORMAT_PRIORITY.get(fmt, 50) * 10 + min(math.log10(max(rec.size, 1)), 10))
            elif rec.extension == ".pdf":
                if FITZ_AVAILABLE:
                    with fitz.open(p) as doc:
                        _ = doc.page_count
                elif not p.read_bytes()[:5] == b"%PDF-":
                    raise ValueError("Invalid PDF header")
            elif rec.extension in OFFICE_ZIP_EXTS or rec.extension == ".zip":
                with zipfile.ZipFile(p) as z:
                    bad = z.testzip()
                    if bad:
                        raise ValueError(f"ZIP CRC failure: {bad}")
        except Exception as e:
            rec.corrupt = True
            rec.corrupt_reason = f"{type(e).__name__}: {e}"
        self.cache.put(rec)

    def inspect(self) -> None:
        self.log("Fingerprinting and validating files (cached results are reused)...")
        for i, rec in enumerate(self.records, 1):
            self.inspect_file(rec)
            if i % 250 == 0:
                self.cache.commit()
                self.log(f"Inspected {i:,}/{len(self.records):,}")
        self.cache.commit()

        candidates = defaultdict(list)
        for rec in self.records:
            if not rec.corrupt:
                candidates[(rec.size, rec.quick_hash)].append(rec)
        for group in candidates.values():
            if len(group) > 1:
                for rec in group:
                    if not rec.sha256:
                        try:
                            rec.sha256 = file_sha256(rec.p)
                            self.cache.put(rec)
                        except Exception as e:
                            rec.corrupt = True
                            rec.corrupt_reason = f"Hash failure: {e}"
        self.cache.commit()

    def better(self, rec: FileRecord) -> tuple:
        return (
            1 if rec.is_image else 0,
            rec.quality_score,
            1 if rec.origin == "destination" else 0,
            rec.size,
            rec.mtime_ns,
            rec.path.lower(),
        )

    def exact_groups(self, active: list[FileRecord]) -> tuple[dict[str, FileRecord], set[str]]:
        by_sha = defaultdict(list)
        for rec in active:
            if rec.sha256:
                by_sha[rec.sha256].append(rec)
        winners: dict[str, FileRecord] = {}
        losers: set[str] = set()
        for sha, group in by_sha.items():
            if len(group) > 1:
                winner = max(group, key=self.better)
                winners[sha] = winner
                for rec in group:
                    if rec is not winner:
                        losers.add(rec.path)
        return winners, losers

    def visual_groups(self, active: list[FileRecord]) -> tuple[dict[str, FileRecord], dict[str, FileRecord]]:
        images = [r for r in active if r.is_image and r.phash and r.size >= self.cfg.min_image_size]
        uf = UnionFind(len(images))
        buckets: dict[tuple[int, str], list[int]] = defaultdict(list)
        for i, rec in enumerate(images):
            # Eight 8-bit bands provide scalable candidate generation. Any two
            # 64-bit hashes with <=7 differing bits must share at least one band.
            for band in range(8):
                buckets[(band, rec.phash[band * 2:(band + 1) * 2])].append(i)
        compared: set[tuple[int, int]] = set()
        for ids in buckets.values():
            for x in range(len(ids)):
                for y in range(x + 1, len(ids)):
                    i, j = ids[x], ids[y]
                    pair = (min(i, j), max(i, j))
                    if pair in compared:
                        continue
                    compared.add(pair)
                    a, b = images[i], images[j]
                    ar_a = a.width / max(a.height, 1)
                    ar_b = b.width / max(b.height, 1)
                    ar_delta = abs(ar_a - ar_b) / max(ar_a, ar_b, 0.0001)
                    pd = hamming_hex(a.phash, b.phash)
                    dd = hamming_hex(a.dhash, b.dhash)
                    wd = hamming_hex(a.whash, b.whash)
                    maximum = max(pd, dd, wd)
                    if ar_delta <= 0.02 and maximum <= self.cfg.visual_threshold:
                        uf.union(i, j)
                    elif ar_delta <= 0.08 and max(pd, dd, wd) <= self.cfg.review_threshold:
                        self.review_pairs.append({
                            "file_a": a.path, "file_b": b.path, "phash_distance": pd,
                            "dhash_distance": dd, "whash_distance": wd,
                            "aspect_ratio_delta": round(ar_delta, 6), "decision": "REVIEW_ONLY"})
        groups = defaultdict(list)
        for i, rec in enumerate(images):
            groups[uf.find(i)].append(rec)
        winner_for: dict[str, FileRecord] = {}
        loser_for: dict[str, FileRecord] = {}
        for group in groups.values():
            if len(group) < 2:
                continue
            winner = max(group, key=self.better)
            for rec in group:
                winner_for[rec.path] = winner
                if rec is not winner:
                    # Re-check every loser directly against the selected winner.
                    # This prevents transitive A~B~C chains from auto-removing C
                    # when A and C are not actually within the safe threshold.
                    ar_rec = rec.width / max(rec.height, 1)
                    ar_win = winner.width / max(winner.height, 1)
                    ar_delta = abs(ar_rec - ar_win) / max(ar_rec, ar_win, 0.0001)
                    pd = hamming_hex(rec.phash, winner.phash)
                    dd = hamming_hex(rec.dhash, winner.dhash)
                    wd = hamming_hex(rec.whash, winner.whash)
                    if ar_delta <= 0.02 and max(pd, dd, wd) <= self.cfg.visual_threshold:
                        loser_for[rec.path] = winner
                    else:
                        self.review_pairs.append({
                            "file_a": rec.path, "file_b": winner.path,
                            "phash_distance": pd, "dhash_distance": dd,
                            "whash_distance": wd, "aspect_ratio_delta": round(ar_delta, 6),
                            "decision": "REVIEW_TRANSITIVE_CHAIN"})
        return winner_for, loser_for

    def canonical(self, rec: FileRecord) -> Path:
        year = str(rec.year) if 1900 <= rec.year <= 2200 else "UNKNOWN_YEAR"
        return self.destination / "MASTER" / rec.category / rec.format_group / year / safe_name(rec.p.name)

    def quarantine(self, zone: str, rec: FileRecord, subtype: str = "") -> Path:
        parts = [self.destination, zone]
        if subtype:
            parts.append(subtype)
        parts.extend([self.run_id, rec.origin_label])
        base = Path(*map(str, parts))
        return base / rec.relative

    def reserve(self, target: Path, rec: FileRecord) -> Path:
        candidate = target
        key = str(candidate).lower()
        if key not in self.reserved_targets and (not candidate.exists() or candidate.resolve() == rec.p.resolve()):
            self.reserved_targets.add(key)
            return candidate
        stem, suffix = candidate.stem, candidate.suffix
        token = (rec.sha256 or rec.quick_hash or hashlib.sha1(rec.path.encode()).hexdigest())[:10]
        candidate = candidate.with_name(f"{stem}__{token}{suffix}")
        n = 2
        while str(candidate).lower() in self.reserved_targets or candidate.exists():
            candidate = target.with_name(f"{stem}__{token}_{n}{suffix}")
            n += 1
        self.reserved_targets.add(str(candidate).lower())
        return candidate

    def add_plan(self, action: str, rec: FileRecord, target: Path, reason: str, winner: str = "", confidence: str = "", sha: str = "") -> None:
        if rec.p.resolve() == target.resolve():
            action = "KEEP"
        self.plan.append(PlanItem(action=action, source=rec.path, target=str(target), reason=reason,
                                  origin=rec.origin, winner=winner, confidence=confidence,
                                  expected_sha256=sha or rec.sha256, size=rec.size))
        self.stats[f"plan_{action.lower()}"] += 1

    def build_plan(self) -> None:
        active = [r for r in self.records if not r.corrupt]
        exact_winners, exact_losers = self.exact_groups(active)
        exact_winner_for: dict[str, FileRecord] = {}
        for rec in active:
            if rec.sha256 and rec.sha256 in exact_winners:
                exact_winner_for[rec.path] = exact_winners[rec.sha256]
        visual_candidates = [r for r in active if r.path not in exact_losers]
        _, visual_loser_for = self.visual_groups(visual_candidates)

        # Reserve winner targets first so duplicates can safely reference them.
        winners = [r for r in active if r.path not in exact_losers and r.path not in visual_loser_for]
        canonical_targets: dict[str, Path] = {}
        for rec in sorted(winners, key=lambda r: (0 if r.origin == "destination" else 1, r.path.lower())):
            canonical_targets[rec.path] = self.reserve(self.canonical(rec), rec)

        for rec in self.records:
            if rec.corrupt:
                target = self.reserve(self.quarantine("CORRUPTED", rec), rec)
                action = "QUARANTINE_MOVE" if rec.origin == "destination" or self.cfg.mode == "move" else "QUARANTINE_COPY"
                self.add_plan(action, rec, target, rec.corrupt_reason, confidence="validated-corrupt")
                continue
            if rec.path in exact_losers:
                winner = exact_winner_for[rec.path]
                target = self.reserve(self.quarantine("DUPLICATES", rec, "EXACT"), rec)
                action = "QUARANTINE_MOVE" if rec.origin == "destination" or self.cfg.mode == "move" else "QUARANTINE_COPY"
                self.add_plan(action, rec, target, "Byte-identical SHA-256 duplicate", winner.path, "exact", rec.sha256)
                continue
            if rec.path in visual_loser_for:
                winner = visual_loser_for[rec.path]
                zone, subtype = ("DELETED", "REPLACED_BY_BETTER") if rec.origin == "destination" else ("DUPLICATES", "VISUAL")
                target = self.reserve(self.quarantine(zone, rec, subtype), rec)
                action = "QUARANTINE_MOVE" if rec.origin == "destination" or self.cfg.mode == "move" else "QUARANTINE_COPY"
                self.add_plan(action, rec, target, "Conservative visual duplicate; lower image quality score", winner.path, "visual-high")
                continue
            target = canonical_targets[rec.path]
            if rec.origin == "destination":
                action = "RELOCATE_DESTINATION" if rec.p.resolve() != target.resolve() else "KEEP"
                self.add_plan(action, rec, target, "Unique destination file normalized into canonical folder")
            else:
                action = "TRANSFER_MOVE" if self.cfg.mode == "move" else "TRANSFER_COPY"
                self.add_plan(action, rec, target, "Unique source file selected as authoritative copy")

    def write_reports(self) -> None:
        self.report_dir.mkdir(parents=True, exist_ok=True)
        config_data = asdict(self.cfg)
        summary = {
            "application": APP_NAME, "version": VERSION, "run_id": self.run_id,
            "created": datetime.now().isoformat(), "config": config_data,
            "statistics": dict(self.stats), "plan_items": len(self.plan),
            "review_pairs": len(self.review_pairs), "report_directory": str(self.report_dir),
        }
        (self.report_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
        (self.report_dir / "plan.json").write_text(json.dumps([asdict(x) for x in self.plan], indent=2), encoding="utf-8")
        with (self.report_dir / "plan.csv").open("w", newline="", encoding="utf-8-sig") as f:
            fields = list(asdict(self.plan[0]).keys()) if self.plan else list(PlanItem.__dataclass_fields__)
            w = csv.DictWriter(f, fieldnames=fields)
            w.writeheader()
            w.writerows(asdict(x) for x in self.plan)
        with (self.report_dir / "review_needed.csv").open("w", newline="", encoding="utf-8-sig") as f:
            fields = ["file_a", "file_b", "phash_distance", "dhash_distance", "whash_distance", "aspect_ratio_delta", "decision"]
            w = csv.DictWriter(f, fieldnames=fields)
            w.writeheader()
            w.writerows(self.review_pairs)
        with (self.report_dir / "all_files.csv").open("w", newline="", encoding="utf-8-sig") as f:
            fields = list(FileRecord.__dataclass_fields__)
            w = csv.DictWriter(f, fieldnames=fields)
            w.writeheader()
            for rec in self.records:
                w.writerow(asdict(rec))
        lines = [
            f"{APP_NAME} v{VERSION}", f"Run: {self.run_id}", f"Mode: {self.cfg.mode}",
            f"Files scanned: {self.stats['files_scanned']:,}", f"Data scanned: {human_bytes(self.stats['bytes_scanned'])}",
            f"Plan items: {len(self.plan):,}", f"Review-only pairs: {len(self.review_pairs):,}", "",
            "Planned actions:",
        ]
        for key, value in sorted(self.stats.items()):
            if key.startswith("plan_"):
                lines.append(f"  {key[5:].upper()}: {value:,}")
        lines.extend(["", "Safety: no permanent delete action exists; redundant files are quarantined.", f"Full plan: {self.report_dir / 'plan.csv'}"])
        (self.report_dir / "summary.txt").write_text("\n".join(lines), encoding="utf-8")

    def analyze(self) -> list[PlanItem]:
        self.validate()
        self.scan()
        self.inspect()
        self.build_plan()
        self.write_reports()
        self.log(f"Analysis complete. Preview: {self.report_dir / 'plan.csv'}")
        return self.plan

    def close(self) -> None:
        self.cache.close()


def ensure_parent(path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)


def same_file_content(a: Path, b: Path, expected: str = "") -> bool:
    if not a.exists() or not b.exists() or a.stat().st_size != b.stat().st_size:
        return False
    sha_a = expected or file_sha256(a)
    return sha_a == file_sha256(b)


def copy_verified(source: Path, target: Path, expected_sha: str = "", remove_source: bool = False) -> str:
    ensure_parent(target)
    if target.exists():
        if same_file_content(source, target, expected_sha):
            if remove_source and source.resolve() != target.resolve():
                source.unlink()
            return file_sha256(target)
        token = (expected_sha or file_sha256(source))[:10]
        target = target.with_name(f"{target.stem}__collision_{token}{target.suffix}")
    part = target.with_name(target.name + f".{os.getpid()}.part")
    if part.exists():
        part.unlink()
    source_sha = expected_sha or file_sha256(source)
    try:
        with source.open("rb", buffering=0) as src, part.open("wb", buffering=0) as dst:
            while True:
                block = src.read(8 * 1024 * 1024)
                if not block:
                    break
                dst.write(block)
            dst.flush()
            os.fsync(dst.fileno())
        if file_sha256(part) != source_sha:
            raise IOError("Destination read-back SHA-256 verification failed")
        shutil.copystat(source, part, follow_symlinks=False)
        os.replace(part, target)
        if remove_source:
            source.unlink()
        return source_sha
    except Exception:
        if part.exists():
            part.unlink()
        raise


def move_verified(source: Path, target: Path, expected_sha: str = "") -> str:
    if source.resolve() == target.resolve():
        return expected_sha or file_sha256(source)
    # Always use copy + read-back + delete for a uniform safety guarantee.
    return copy_verified(source, target, expected_sha, remove_source=True)


class Executor:
    def __init__(self, plan: list[PlanItem], logger: Callable[[str], None] = print):
        self.plan = plan
        self.log = logger

    def execute(self, report_dir: Path) -> dict:
        if not self.plan:
            return {"completed": 0, "failed": 0, "bytes": 0}
        completed = failed = bytes_done = 0
        log_path = report_dir / "execution.log"
        with log_path.open("a", encoding="utf-8") as logf:
            for i, item in enumerate(self.plan, 1):
                src, dst = Path(item.source), Path(item.target)
                try:
                    if item.action == "KEEP":
                        item.status = "KEPT"
                    elif item.action in {"TRANSFER_COPY", "QUARANTINE_COPY"}:
                        copy_verified(src, dst, item.expected_sha256, remove_source=False)
                        item.status = "COMPLETED"
                        bytes_done += item.size
                    elif item.action in {"TRANSFER_MOVE", "QUARANTINE_MOVE", "RELOCATE_DESTINATION"}:
                        move_verified(src, dst, item.expected_sha256)
                        item.status = "COMPLETED"
                        bytes_done += item.size
                    else:
                        raise ValueError(f"Unknown action: {item.action}")
                    completed += 1
                    message = f"[{i}/{len(self.plan)}] {item.status}: {item.action} {src} -> {dst}"
                except Exception as e:
                    item.status = "FAILED"
                    item.error = f"{type(e).__name__}: {e}"
                    failed += 1
                    message = f"[{i}/{len(self.plan)}] FAILED: {item.action} {src}: {item.error}"
                self.log(message)
                logf.write(f"{datetime.now().isoformat()} {message}\n")
                logf.flush()
        (report_dir / "execution_result.json").write_text(json.dumps([asdict(x) for x in self.plan], indent=2), encoding="utf-8")
        result = {"completed": completed, "failed": failed, "bytes": bytes_done, "bytes_human": human_bytes(bytes_done)}
        (report_dir / "execution_summary.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
        return result


def run_cli(args: argparse.Namespace) -> int:
    cfg = Config(
        sources=args.source, destination=args.destination, mode=args.mode,
        visual_threshold=args.visual_threshold, review_threshold=args.review_threshold,
        reconcile_destination=not args.no_reconcile_destination,
        include_hidden=args.include_hidden, report_dir=args.report_dir or "")
    planner = Planner(cfg)
    try:
        plan = planner.analyze()
        counts = defaultdict(int)
        for item in plan:
            counts[item.action] += 1
        print("\nPreview summary")
        for action, count in sorted(counts.items()):
            print(f"  {action}: {count:,}")
        print(f"Reports: {planner.report_dir}")
        if cfg.mode == "dry-run":
            print("Dry run complete: no files were changed.")
            return 0
        if not args.yes:
            answer = input(f"\nExecute {len(plan):,} planned actions in {cfg.mode.upper()} mode? Type EXECUTE: ")
            if answer.strip() != "EXECUTE":
                print("Cancelled. Preview reports were retained.")
                return 2
        result = Executor(plan).execute(planner.report_dir)
        planner.write_reports()
        print(f"Completed: {result['completed']:,}; failed: {result['failed']:,}; processed: {result['bytes_human']}")
        return 1 if result["failed"] else 0
    finally:
        planner.close()


class AppGUI:
    def __init__(self):
        import tkinter as tk
        from tkinter import filedialog, messagebox, ttk
        self.tk, self.filedialog, self.messagebox, self.ttk = tk, filedialog, messagebox, ttk
        self.root = tk.Tk()
        self.root.title(f"{APP_NAME} v{VERSION}")
        self.root.geometry("960x720")
        self.sources: list[str] = []
        self.current_planner: Optional[Planner] = None
        self.current_plan: list[PlanItem] = []
        self.messages: queue.Queue = queue.Queue()
        self.busy = False
        self._build()
        self.root.after(150, self._drain_messages)

    def _build(self):
        tk, ttk = self.tk, self.ttk
        frame = ttk.Frame(self.root, padding=12)
        frame.pack(fill="both", expand=True)
        ttk.Label(frame, text="Destination-aware transfer, deduplication, quality selection, and organization", font=("Segoe UI", 12, "bold")).pack(anchor="w")
        ttk.Label(frame, text="Always analyze in Dry run first. No permanent delete operation exists.").pack(anchor="w", pady=(0, 10))

        src_box = ttk.LabelFrame(frame, text="Source folders", padding=8)
        src_box.pack(fill="x")
        self.src_list = tk.Listbox(src_box, height=5)
        self.src_list.pack(side="left", fill="x", expand=True)
        buttons = ttk.Frame(src_box)
        buttons.pack(side="right", padx=(8, 0))
        ttk.Button(buttons, text="Add source", command=self.add_source).pack(fill="x")
        ttk.Button(buttons, text="Remove selected", command=self.remove_source).pack(fill="x", pady=4)

        dest_row = ttk.Frame(frame)
        dest_row.pack(fill="x", pady=8)
        ttk.Label(dest_row, text="Destination:").pack(side="left")
        self.dest_var = tk.StringVar()
        ttk.Entry(dest_row, textvariable=self.dest_var).pack(side="left", fill="x", expand=True, padx=6)
        ttk.Button(dest_row, text="Browse", command=self.pick_destination).pack(side="right")

        opts = ttk.LabelFrame(frame, text="Options", padding=8)
        opts.pack(fill="x")
        self.mode_var = tk.StringVar(value="dry-run")
        for text, value in [("Dry run (preview only)", "dry-run"), ("Verified copy", "copy"), ("Verified move", "move")]:
            ttk.Radiobutton(opts, text=text, variable=self.mode_var, value=value).pack(side="left", padx=(0, 14))
        self.reconcile_var = tk.BooleanVar(value=True)
        ttk.Checkbutton(opts, text="Reconcile and reorganize existing destination", variable=self.reconcile_var).pack(side="left")
        threshold_row = ttk.Frame(frame)
        threshold_row.pack(fill="x", pady=6)
        ttk.Label(threshold_row, text="Conservative visual threshold (0-10; lower is safer):").pack(side="left")
        self.threshold_var = tk.IntVar(value=8)
        ttk.Spinbox(threshold_row, from_=0, to=10, textvariable=self.threshold_var, width=5).pack(side="left", padx=6)

        action_row = ttk.Frame(frame)
        action_row.pack(fill="x", pady=6)
        self.analyze_btn = ttk.Button(action_row, text="1. Analyze and save preview", command=self.start_analyze)
        self.analyze_btn.pack(side="left")
        self.execute_btn = ttk.Button(action_row, text="2. Execute approved plan", command=self.start_execute, state="disabled")
        self.execute_btn.pack(side="left", padx=8)
        self.open_btn = ttk.Button(action_row, text="Open report folder", command=self.open_report, state="disabled")
        self.open_btn.pack(side="left")

        self.status_var = tk.StringVar(value="Ready")
        ttk.Label(frame, textvariable=self.status_var).pack(anchor="w")
        self.log_widget = tk.Text(frame, height=22, wrap="word")
        self.log_widget.pack(fill="both", expand=True, pady=(4, 0))

    def log(self, text: str):
        self.messages.put(text)

    def _drain_messages(self):
        try:
            while True:
                text = self.messages.get_nowait()
                self.log_widget.insert("end", text + "\n")
                self.log_widget.see("end")
                self.status_var.set(text)
        except queue.Empty:
            pass
        self.root.after(150, self._drain_messages)

    def add_source(self):
        path = self.filedialog.askdirectory(title="Select source folder")
        if path and path not in self.sources:
            self.sources.append(path)
            self.src_list.insert("end", path)

    def remove_source(self):
        selected = list(self.src_list.curselection())
        for idx in reversed(selected):
            self.sources.pop(idx)
            self.src_list.delete(idx)

    def pick_destination(self):
        path = self.filedialog.askdirectory(title="Select existing or new destination folder")
        if path:
            self.dest_var.set(path)

    def set_busy(self, busy: bool):
        self.busy = busy
        self.analyze_btn.configure(state="disabled" if busy else "normal")
        if busy:
            self.execute_btn.configure(state="disabled")

    def start_analyze(self):
        if self.busy:
            return
        if not self.sources or not self.dest_var.get():
            self.messagebox.showerror("Missing folders", "Add at least one source and select a destination.")
            return
        if self.current_planner:
            self.current_planner.close()
        cfg = Config(sources=self.sources[:], destination=self.dest_var.get(), mode=self.mode_var.get(),
                     visual_threshold=int(self.threshold_var.get()), review_threshold=max(12, int(self.threshold_var.get())),
                     reconcile_destination=self.reconcile_var.get())
        self.current_planner = Planner(cfg, logger=self.log)
        self.current_plan = []
        self.set_busy(True)
        threading.Thread(target=self._analyze_worker, daemon=True).start()

    def _analyze_worker(self):
        try:
            self.current_plan = self.current_planner.analyze() if self.current_planner else []
            counts = defaultdict(int)
            for x in self.current_plan:
                counts[x.action] += 1
            self.log("Preview: " + ", ".join(f"{k}={v}" for k, v in sorted(counts.items())))
            self.root.after(0, lambda: self.open_btn.configure(state="normal"))
            if self.mode_var.get() != "dry-run":
                self.root.after(0, lambda: self.execute_btn.configure(state="normal"))
            else:
                self.log("Dry run finished. Select Verified copy/move and analyze again before execution.")
        except Exception as e:
            self.log(f"ERROR: {type(e).__name__}: {e}")
            self.log(traceback.format_exc())
            self.root.after(0, lambda: self.messagebox.showerror("Analysis failed", str(e)))
        finally:
            self.root.after(0, lambda: self.set_busy(False))

    def start_execute(self):
        if self.busy or not self.current_plan or not self.current_planner:
            return
        mode = self.current_planner.cfg.mode
        message = (f"Execute {len(self.current_plan):,} approved actions in {mode.upper()} mode?\n\n"
                   "Existing destination duplicates may be moved to quarantine. Source files are removed only in Verified move mode and only after SHA-256 read-back verification.")
        if not self.messagebox.askyesno("Confirm execution", message):
            return
        self.set_busy(True)
        threading.Thread(target=self._execute_worker, daemon=True).start()

    def _execute_worker(self):
        try:
            result = Executor(self.current_plan, logger=self.log).execute(self.current_planner.report_dir)
            self.log(f"Execution complete: {result['completed']} completed, {result['failed']} failed, {result['bytes_human']} processed")
            self.root.after(0, lambda: self.messagebox.showinfo("Finished", f"Completed: {result['completed']}\nFailed: {result['failed']}\nProcessed: {result['bytes_human']}"))
        except Exception as e:
            self.log(f"EXECUTION ERROR: {type(e).__name__}: {e}")
            self.root.after(0, lambda: self.messagebox.showerror("Execution failed", str(e)))
        finally:
            self.root.after(0, lambda: self.set_busy(False))

    def open_report(self):
        if not self.current_planner:
            return
        path = str(self.current_planner.report_dir)
        if sys.platform.startswith("win"):
            os.startfile(path)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            os.system(f"open {json.dumps(path)}")
        else:
            os.system(f"xdg-open {json.dumps(path)} >/dev/null 2>&1 &")

    def run(self):
        self.root.mainloop()
        if self.current_planner:
            self.current_planner.close()


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(description=f"{APP_NAME} v{VERSION}")
    p.add_argument("--source", action="append", help="Source folder; repeat for multiple sources")
    p.add_argument("--destination", help="Existing or new destination library")
    p.add_argument("--mode", choices=["dry-run", "copy", "move"], default="dry-run")
    p.add_argument("--visual-threshold", type=int, default=8, help="Max pHash/dHash/wHash distance for automatic visual duplicate (default 8)")
    p.add_argument("--review-threshold", type=int, default=12, help="Max distance for review-only report (default 12)")
    p.add_argument("--no-reconcile-destination", action="store_true", help="Do not scan/reorganize existing destination files")
    p.add_argument("--include-hidden", action="store_true")
    p.add_argument("--report-dir", default="")
    p.add_argument("--yes", action="store_true", help="Execute copy/move without command-line confirmation")
    p.add_argument("--gui", action="store_true", help="Open graphical interface")
    return p


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    if args.gui or not (args.source and args.destination):
        AppGUI().run()
        return 0
    return run_cli(args)


if __name__ == "__main__":
    raise SystemExit(main())
