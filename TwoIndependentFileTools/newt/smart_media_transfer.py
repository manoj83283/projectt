#!/usr/bin/env python3
"""Smart Media Transfer Toolkit.

Safely consolidates one or more source trees into an organized destination.
Regular files are copied to a destination-side .part file, flushed, SHA-256
verified, atomically finalized, and only then removed from the source when
verified-move mode is enabled. ZIP members are streamed to destination-side
.part files without creating a permanent extraction tree. The original ZIP is
removed only when every eligible member succeeds.

The tool intentionally treats strong perceptual-image matches as duplicates
only when three independent hashes agree. Ambiguous matches stay unique and
are reported for review; it never silently deletes a visually similar image.
"""
from __future__ import annotations

import argparse
import contextlib
import csv
import datetime as dt
import hashlib
import json
import logging
import math
import os
import queue
import re
import shutil
import signal
import sqlite3
import stat
import sys
import threading
import time
import traceback
import uuid
import zipfile
from dataclasses import dataclass, field, asdict
from pathlib import Path, PurePosixPath
from typing import BinaryIO, Iterable, Optional

try:
    from PIL import Image, ImageOps, UnidentifiedImageError
except ImportError as exc:  # BAT file installs these before launch.
    print("Missing required package. Run setup_and_run_media_transfer.bat first.")
    print(f"Details: {exc}")
    raise SystemExit(3)

try:
    import imagehash as _imagehash
except Exception:
    _imagehash = None

try:
    import pillow_heif
    pillow_heif.register_heif_opener()
    HEIF_AVAILABLE = True
except Exception:
    pillow_heif = None
    HEIF_AVAILABLE = False

APP_NAME = "Smart Media Transfer Toolkit"
APP_VERSION = "1.0.0"
CHUNK = 8 * 1024 * 1024
PROGRESS_INTERVAL_SECONDS = 2
DB_BATCH = 100
IMAGE_EXTS = {".jpg", ".jpeg", ".png", ".gif", ".bmp", ".tif", ".tiff", ".webp", ".heic", ".heif", ".avif"}
VIDEO_EXTS = {".mp4", ".mov", ".avi", ".mkv", ".wmv", ".m4v", ".3gp", ".webm", ".mts", ".m2ts"}
DOCUMENT_EXTS = {".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx", ".txt", ".csv", ".rtf", ".odt"}
AUDIO_EXTS = {".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".wma"}
ARCHIVE_EXTS = {".zip", ".rar", ".7z", ".tar", ".gz", ".bz2"}
DATE_PATTERNS = [
    re.compile(r"(?<!\d)(20\d{2})[-_]?([01]\d)[-_]?([0-3]\d)(?!\d)"),
    re.compile(r"(?<!\d)(19\d{2})[-_]?([01]\d)[-_]?([0-3]\d)(?!\d)"),
]


class StopRequested(Exception):
    pass


class UnsafeArchiveError(Exception):
    pass


class UnsupportedImageFormat(Exception):
    pass


@dataclass
class Counters:
    discovered_files: int = 0
    discovered_bytes: int = 0
    processed_files: int = 0
    processed_bytes: int = 0
    moved_files: int = 0
    moved_bytes: int = 0
    unique_files: int = 0
    exact_duplicates: int = 0
    visual_duplicates: int = 0
    corrupted_files: int = 0
    failed_files: int = 0
    skipped_files: int = 0
    archives_completed: int = 0
    archives_failed: int = 0


@dataclass
class ProgressState:
    started: float = field(default_factory=time.time)
    current_operation: str = "Starting"
    current_item: str = ""
    current_bytes: int = 0
    current_size: int = 0
    current_started: float = field(default_factory=time.time)
    counters: Counters = field(default_factory=Counters)
    lock: threading.Lock = field(default_factory=threading.Lock, repr=False)

    def begin_item(self, operation: str, item: str, size: int = 0) -> None:
        with self.lock:
            self.current_operation = operation
            self.current_item = item
            self.current_bytes = 0
            self.current_size = max(0, size)
            self.current_started = time.time()

    def add_current(self, amount: int) -> None:
        with self.lock:
            self.current_bytes += amount

    def snapshot(self) -> dict:
        with self.lock:
            return {
                "started": self.started,
                "current_operation": self.current_operation,
                "current_item": self.current_item,
                "current_bytes": self.current_bytes,
                "current_size": self.current_size,
                "current_started": self.current_started,
                "counters": asdict(self.counters),
            }


@dataclass
class Config:
    sources: list[Path]
    destination_root: Path
    move: bool
    heartbeat_minutes: int
    phash_threshold: int
    secondary_threshold: int
    zip_ratio_limit: int
    zip_member_limit: int
    dry_run: bool
    rebuild_index: bool


class BKNode:
    __slots__ = ("value", "rows", "children")

    def __init__(self, value: int, row: dict):
        self.value = value
        self.rows = [row]
        self.children: dict[int, BKNode] = {}


class BKTree:
    """Hamming-distance index for 64-bit perceptual hashes."""

    def __init__(self):
        self.root: Optional[BKNode] = None
        self.lock = threading.Lock()

    @staticmethod
    def distance(a: int, b: int) -> int:
        return (a ^ b).bit_count()

    def add(self, value: int, row: dict) -> None:
        with self.lock:
            if self.root is None:
                self.root = BKNode(value, row)
                return
            node = self.root
            while True:
                distance = self.distance(value, node.value)
                if distance == 0:
                    node.rows.append(row)
                    return
                child = node.children.get(distance)
                if child is None:
                    node.children[distance] = BKNode(value, row)
                    return
                node = child

    def search(self, value: int, radius: int) -> list[dict]:
        with self.lock:
            root = self.root
            if root is None:
                return []
            results: list[dict] = []
            stack = [root]
            while stack:
                node = stack.pop()
                distance = self.distance(value, node.value)
                if distance <= radius:
                    results.extend(node.rows)
                low, high = distance - radius, distance + radius
                stack.extend(child for edge, child in node.children.items() if low <= edge <= high)
            return results


class IndexDB:
    def __init__(self, path: Path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(path)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA journal_mode=WAL")
        self.conn.execute("PRAGMA synchronous=FULL")
        self.conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS files (
                id INTEGER PRIMARY KEY,
                sha256 TEXT NOT NULL,
                size INTEGER NOT NULL,
                destination TEXT NOT NULL,
                source TEXT,
                category TEXT,
                extension TEXT,
                year TEXT,
                status TEXT NOT NULL,
                canonical TEXT,
                phash TEXT,
                dhash TEXT,
                whash TEXT,
                width INTEGER,
                height INTEGER,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_files_sha ON files(sha256, size);
            CREATE INDEX IF NOT EXISTS idx_files_status ON files(status);
            CREATE TABLE IF NOT EXISTS runs (
                run_id TEXT PRIMARY KEY,
                started_at TEXT NOT NULL,
                ended_at TEXT,
                mode TEXT NOT NULL,
                status TEXT NOT NULL,
                config_json TEXT NOT NULL,
                summary_json TEXT
            );
            CREATE TABLE IF NOT EXISTS outcomes (
                id INTEGER PRIMARY KEY,
                run_id TEXT NOT NULL,
                source TEXT NOT NULL,
                archive_member TEXT,
                destination TEXT,
                status TEXT NOT NULL,
                reason TEXT,
                sha256 TEXT,
                size INTEGER,
                canonical TEXT,
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_outcomes_run ON outcomes(run_id);
            """
        )
        self.conn.commit()
        self.pending = 0

    def close(self) -> None:
        self.conn.commit()
        self.conn.close()

    def find_exact(self, sha256: str, size: int) -> Optional[sqlite3.Row]:
        return self.conn.execute(
            "SELECT * FROM files WHERE sha256=? AND size=? AND status IN ('UNIQUE','EXISTING') ORDER BY id LIMIT 1",
            (sha256, size),
        ).fetchone()

    def add_file(self, row: dict) -> int:
        cur = self.conn.execute(
            """INSERT INTO files
            (sha256,size,destination,source,category,extension,year,status,canonical,
             phash,dhash,whash,width,height,created_at)
            VALUES (:sha256,:size,:destination,:source,:category,:extension,:year,:status,:canonical,
                    :phash,:dhash,:whash,:width,:height,:created_at)""",
            row,
        )
        self._maybe_commit()
        return int(cur.lastrowid)

    def add_outcome(self, row: dict) -> None:
        self.conn.execute(
            """INSERT INTO outcomes
            (run_id,source,archive_member,destination,status,reason,sha256,size,canonical,created_at)
            VALUES (:run_id,:source,:archive_member,:destination,:status,:reason,:sha256,:size,:canonical,:created_at)""",
            row,
        )
        self._maybe_commit()

    def _maybe_commit(self) -> None:
        self.pending += 1
        if self.pending >= DB_BATCH:
            self.conn.commit()
            self.pending = 0

    def image_rows(self) -> Iterable[sqlite3.Row]:
        return self.conn.execute(
            "SELECT id,destination,phash,dhash,whash,width,height FROM files WHERE phash IS NOT NULL AND status IN ('UNIQUE','EXISTING')"
        )

    def count_master(self) -> int:
        return int(self.conn.execute("SELECT COUNT(*) FROM files WHERE status IN ('UNIQUE','EXISTING')").fetchone()[0])

    def begin_run(self, run_id: str, config: Config) -> None:
        config_json = json.dumps({
            "sources": [str(p) for p in config.sources],
            "destination_root": str(config.destination_root),
            "move": config.move,
            "dry_run": config.dry_run,
            "heartbeat_minutes": config.heartbeat_minutes,
        })
        self.conn.execute(
            "INSERT INTO runs(run_id,started_at,mode,status,config_json) VALUES (?,?,?,?,?)",
            (run_id, iso_now(), "MOVE" if config.move else "DRY_RUN", "RUNNING", config_json),
        )
        self.conn.commit()

    def finish_run(self, run_id: str, status: str, summary: dict) -> None:
        self.conn.execute(
            "UPDATE runs SET ended_at=?,status=?,summary_json=? WHERE run_id=?",
            (iso_now(), status, json.dumps(summary, ensure_ascii=False), run_id),
        )
        self.conn.commit()


class ProgressReporter(threading.Thread):
    def __init__(self, state: ProgressState, log: logging.Logger, heartbeat_seconds: int, stop_event: threading.Event):
        super().__init__(name="progress-reporter", daemon=True)
        self.state = state
        self.log = log
        self.heartbeat_seconds = heartbeat_seconds
        self.stop_event = stop_event
        self.last_heartbeat = time.time()

    def run(self) -> None:
        while not self.stop_event.wait(PROGRESS_INTERVAL_SECONDS):
            snap = self.state.snapshot()
            print("\r" + self._line(snap), end="", flush=True)
            if time.time() - self.last_heartbeat >= self.heartbeat_seconds:
                print()
                text = self._heartbeat(snap)
                print(text, flush=True)
                self.log.info("HEARTBEAT %s", text.replace("\n", " | "))
                self.last_heartbeat = time.time()
        print()

    @staticmethod
    def _line(snap: dict) -> str:
        c = snap["counters"]
        elapsed = max(0.001, time.time() - snap["started"])
        rate = c["processed_bytes"] / elapsed
        remaining = max(0, c["discovered_bytes"] - c["processed_bytes"])
        eta = remaining / rate if rate > 0 else None
        item = Path(snap["current_item"]).name[:34] if snap["current_item"] else ""
        return (
            f"[{snap['current_operation'][:18]:18}] {c['processed_files']}/{c['discovered_files']} files | "
            f"{human_bytes(c['processed_bytes'])}/{human_bytes(c['discovered_bytes'])} | "
            f"{human_bytes(rate)}/s | ETA {human_duration(eta)} | {item:34}"
        )[:220].ljust(220)

    @staticmethod
    def _heartbeat(snap: dict) -> str:
        c = snap["counters"]
        elapsed = max(0.001, time.time() - snap["started"])
        rate = c["processed_bytes"] / elapsed
        remaining = max(0, c["discovered_bytes"] - c["processed_bytes"])
        eta = remaining / rate if rate > 0 else None
        current_elapsed = time.time() - snap["current_started"]
        return (
            "\n========== HEARTBEAT =========="
            f"\nActive operation : {snap['current_operation']}"
            f"\nCurrent item      : {snap['current_item']}"
            f"\nCurrent progress  : {human_bytes(snap['current_bytes'])} / {human_bytes(snap['current_size'])}"
            f"\nItem elapsed      : {human_duration(current_elapsed)}"
            f"\nOverall processed : {c['processed_files']} / {c['discovered_files']} files"
            f"\nData processed    : {human_bytes(c['processed_bytes'])} / {human_bytes(c['discovered_bytes'])}"
            f"\nAverage rate      : {human_bytes(rate)}/s"
            f"\nEstimated remain  : {human_duration(eta)}"
            "\n===============================\n"
        )


class Toolkit:
    def __init__(self, config: Config):
        self.config = config
        self.root = config.destination_root.resolve()
        self.master = self.root / "Destination"
        self.duplicates = self.root / "Duplicates"
        self.corrupted = self.root / "Corrupted"
        self.review = self.root / "REVIEW_NEEDED"
        self.meta = self.root / ".media_transfer"
        self.work = self.meta / "work"
        self.reports_base = self.root / "Reports"
        self.run_id = dt.datetime.now().strftime("%Y%m%d_%H%M%S") + "_" + uuid.uuid4().hex[:8]
        self.report_dir = self.reports_base / self.run_id
        self.state = ProgressState()
        self.stop_event = threading.Event()
        self.interrupted = False
        self.db: Optional[IndexDB] = None
        self.tree = BKTree()
        # Ephemeral entries make duplicates visible within a dry run without
        # polluting the persistent index with files that were not moved.
        self.dry_run_exact: dict[tuple[str, int], str] = {}
        self.outcomes: list[dict] = []
        self.log = logging.getLogger("smart-media-transfer")
        self.reporter: Optional[ProgressReporter] = None

    def prepare(self) -> None:
        self._validate_paths()
        for path in (self.master, self.duplicates, self.corrupted, self.review, self.work, self.report_dir):
            path.mkdir(parents=True, exist_ok=True)
        self._setup_logging()
        self._clean_orphan_parts()
        self.db = IndexDB(self.meta / "metadata" / "media_index.sqlite3")
        self.db.begin_run(self.run_id, self.config)
        for row in self.db.image_rows():
            try:
                self.tree.add(int(row["phash"], 16), dict(row))
            except (ValueError, TypeError):
                continue
        if self.config.rebuild_index or (self.db.count_master() == 0 and any_file(self.master)):
            self._index_existing_master()

    def _setup_logging(self) -> None:
        self.log.setLevel(logging.INFO)
        self.log.handlers.clear()
        formatter = logging.Formatter("%(asctime)s | %(levelname)s | %(message)s")
        file_handler = logging.FileHandler(self.report_dir / "transfer.log", encoding="utf-8")
        file_handler.setFormatter(formatter)
        self.log.addHandler(file_handler)

    def _validate_paths(self) -> None:
        if not self.config.sources:
            raise ValueError("At least one source is required")
        roots = []
        for source in self.config.sources:
            resolved = source.resolve()
            if not resolved.exists() or not resolved.is_dir():
                raise ValueError(f"Source folder not found: {source}")
            roots.append(resolved)
        if len(set(map(os.path.normcase, map(str, roots)))) != len(roots):
            raise ValueError("The same source folder was entered more than once")
        for source in roots:
            if is_relative_to(self.root, source) or is_relative_to(source, self.root):
                raise ValueError(
                    f"Source and destination must not contain each other. Source: {source}; destination: {self.root}"
                )
        for i, first in enumerate(roots):
            for second in roots[i + 1:]:
                if is_relative_to(first, second) or is_relative_to(second, first):
                    raise ValueError(f"Overlapping sources are not allowed: {first} and {second}")

    def _clean_orphan_parts(self) -> None:
        for path in self.work.glob("*.part"):
            with contextlib.suppress(OSError):
                path.unlink()

    def request_stop(self, *_: object) -> None:
        if not self.stop_event.is_set():
            self.interrupted = True
            self.stop_event.set()
            print("\nStop requested. Finishing the current safe step; source files will not be deleted prematurely.")

    def run(self) -> int:
        assert self.db is not None
        signal.signal(signal.SIGINT, self.request_stop)
        if hasattr(signal, "SIGTERM"):
            signal.signal(signal.SIGTERM, self.request_stop)
        self.reporter = ProgressReporter(
            self.state, self.log, self.config.heartbeat_minutes * 60, self.stop_event
        )
        self.reporter.start()
        status = "COMPLETED"
        rc = 0
        try:
            self.scan()
            self.process()
            if self.interrupted:
                raise StopRequested()
            if self.state.snapshot()["counters"]["failed_files"]:
                status = "COMPLETED_WITH_ERRORS"
                rc = 4
        except StopRequested:
            status = "INTERRUPTED"
            rc = 130
        except Exception as exc:
            status = "FAILED"
            rc = 1
            self.log.error("Fatal error: %s\n%s", exc, traceback.format_exc())
            print(f"\nFatal error: {exc}")
        finally:
            self.stop_event.set()
            if self.reporter:
                self.reporter.join(timeout=5)
            summary = self.write_reports(status)
            self.db.finish_run(self.run_id, status, summary)
            self.db.close()
            self.db = None
            self._remove_empty_source_dirs()
            self._print_summary(summary)
        return rc

    def scan(self) -> None:
        self.state.begin_item("Scanning sources", "")
        total_files = total_bytes = 0
        for source in self.config.sources:
            for root, dirs, files in os.walk(source):
                if self.stop_event.is_set():
                    raise StopRequested()
                dirs[:] = [d for d in dirs if not is_reparse_point(Path(root) / d)]
                for name in files:
                    path = Path(root) / name
                    try:
                        if is_reparse_point(path):
                            continue
                        size = path.stat().st_size
                        if path.suffix.lower() == ".zip":
                            with zipfile.ZipFile(path) as zf:
                                infos = [i for i in zf.infolist() if not i.is_dir()]
                                total_files += len(infos)
                                total_bytes += sum(max(0, i.file_size) for i in infos)
                        else:
                            total_files += 1
                            total_bytes += size
                    except Exception:
                        total_files += 1
                        total_bytes += max(0, path.stat().st_size if path.exists() else 0)
        with self.state.lock:
            self.state.counters.discovered_files = total_files
            self.state.counters.discovered_bytes = total_bytes
        self.log.info("Scan complete: %d files, %d bytes", total_files, total_bytes)

    def process(self) -> None:
        for source in self.config.sources:
            for root, dirs, files in os.walk(source, topdown=True):
                dirs[:] = [d for d in dirs if not is_reparse_point(Path(root) / d)]
                for name in files:
                    if self.stop_event.is_set():
                        raise StopRequested()
                    path = Path(root) / name
                    if is_reparse_point(path):
                        self._record(path, None, None, "SKIPPED", "Symbolic link/reparse point", None, 0, None)
                        continue
                    if path.suffix.lower() == ".zip":
                        self._process_zip(path)
                    else:
                        self._process_regular(path)

    def _process_regular(self, path: Path) -> None:
        try:
            source_stat = path.stat()
            size = source_stat.st_size
            self.state.begin_item("Processing file", str(path), size)
            if self.config.dry_run:
                sha256 = hash_stream(path.open("rb"), self.state, self.stop_event)
                info = self._classify(path.name, path, size, sha256)
                self._complete_dry_run(path, None, size, sha256, info)
                return
            ensure_free_space(self.root, size)
            part = self.work / f"{uuid.uuid4().hex}.part"
            sha256 = copy_stream_verified_source(path, part, self.state, self.stop_event)
            verify_hash = hash_stream(part.open("rb"), None, self.stop_event)
            if verify_hash != sha256:
                raise IOError("Destination-side verification hash mismatch")
            info = self._classify(path.name, path, size, sha256)
            final = self._finalize_part(part, path.name, info, size, sha256, str(path), None)
            with contextlib.suppress(OSError):
                os.utime(final, (source_stat.st_atime, source_stat.st_mtime))
            if self.config.move:
                path.unlink()
            self._record(path, None, final, info["status"], info["reason"], sha256, size, info.get("canonical"))
            self._increment(info["status"], size, moved=True)
        except StopRequested:
            raise
        except Exception as exc:
            self.log.error("Failed file %s: %s", path, exc)
            self._record(path, None, None, "FAILED", str(exc), None, safe_size(path), None)
            self._increment("FAILED", safe_size(path), moved=False)

    def _process_zip(self, path: Path) -> None:
        archive_ok = True
        member_count = 0
        try:
            self.state.begin_item("Opening ZIP", str(path), safe_size(path))
            with zipfile.ZipFile(path) as zf:
                infos = [i for i in zf.infolist() if not i.is_dir()]
                if len(infos) > self.config.zip_member_limit:
                    raise UnsafeArchiveError(
                        f"Archive contains {len(infos):,} members; safety limit is {self.config.zip_member_limit:,}"
                    )
                for info in infos:
                    if self.stop_event.is_set():
                        raise StopRequested()
                    member_count += 1
                    try:
                        safe_zip_member(info)
                        if info.flag_bits & 0x1:
                            raise UnsafeArchiveError("Encrypted ZIP member is not supported")
                        if info.compress_size > 0 and info.file_size / info.compress_size > self.config.zip_ratio_limit:
                            raise UnsafeArchiveError(
                                f"Suspicious compression ratio {info.file_size / info.compress_size:.0f}:1"
                            )
                        self._process_zip_member(path, zf, info)
                    except StopRequested:
                        raise
                    except Exception as exc:
                        archive_ok = False
                        self.log.error("ZIP member failed %s :: %s: %s", path, info.filename, exc)
                        self._record(path, info.filename, None, "FAILED", str(exc), None, info.file_size, None)
                        self._increment("FAILED", info.file_size, moved=False)
            if archive_ok and self.config.move and not self.config.dry_run:
                path.unlink()
            with self.state.lock:
                if archive_ok:
                    self.state.counters.archives_completed += 1
                else:
                    self.state.counters.archives_failed += 1
        except StopRequested:
            raise
        except Exception as exc:
            self.log.error("ZIP failed %s: %s", path, exc)
            self._record(path, None, None, "FAILED", str(exc), None, safe_size(path), None)
            if member_count == 0:
                self._increment("FAILED", safe_size(path), moved=False)
            with self.state.lock:
                self.state.counters.archives_failed += 1

    def _process_zip_member(self, archive: Path, zf: zipfile.ZipFile, info: zipfile.ZipInfo) -> None:
        label = f"{archive} :: {info.filename}"
        self.state.begin_item("Streaming ZIP member", label, info.file_size)
        if self.config.dry_run:
            metadata = {"zip_date": safe_zip_date(info)}
            name = PurePosixPath(info.filename).name
            # Image fingerprints require a seekable file. Use only the
            # destination-side managed .part area, then remove it immediately.
            if Path(name).suffix.lower() in IMAGE_EXTS:
                part = self.work / f"{uuid.uuid4().hex}.part"
                try:
                    with zf.open(info, "r") as src, part.open("xb") as dst:
                        sha256 = copy_reader(src, dst, self.state, self.stop_event)
                        dst.flush()
                        os.fsync(dst.fileno())
                    classified = self._classify(name, part, info.file_size, sha256, metadata)
                finally:
                    with contextlib.suppress(OSError):
                        part.unlink()
            else:
                with zf.open(info, "r") as src:
                    sha256 = hash_stream(src, self.state, self.stop_event)
                classified = self._classify(name, None, info.file_size, sha256, metadata)
            self._complete_dry_run(archive, info.filename, info.file_size, sha256, classified)
            return
        ensure_free_space(self.root, info.file_size)
        part = self.work / f"{uuid.uuid4().hex}.part"
        with zf.open(info, "r") as src, part.open("xb") as dst:
            sha256 = copy_reader(src, dst, self.state, self.stop_event)
            dst.flush()
            os.fsync(dst.fileno())
        if hash_stream(part.open("rb"), None, self.stop_event) != sha256:
            with contextlib.suppress(OSError):
                part.unlink()
            raise IOError("ZIP member destination-side verification hash mismatch")
        metadata = {"zip_date": safe_zip_date(info)}
        name = PurePosixPath(info.filename).name
        classified = self._classify(name, part, info.file_size, sha256, metadata)
        final = self._finalize_part(part, name, classified, info.file_size, sha256, str(archive), info.filename)
        zip_date = metadata.get("zip_date")
        if zip_date:
            with contextlib.suppress(OSError, ValueError, OverflowError):
                timestamp = zip_date.timestamp()
                os.utime(final, (timestamp, timestamp))
        self._record(archive, info.filename, final, classified["status"], classified["reason"], sha256, info.file_size, classified.get("canonical"))
        self._increment(classified["status"], info.file_size, moved=True)

    def _classify(
        self,
        name: str,
        content_path: Optional[Path],
        size: int,
        sha256: str,
        metadata: Optional[dict] = None,
    ) -> dict:
        assert self.db is not None
        ext = Path(name).suffix.lower()
        category = category_for(ext)
        year = determine_year(name, content_path, metadata)
        group = naming_group(name)
        result = {
            "status": "UNIQUE",
            "reason": "No duplicate found",
            "canonical": None,
            "category": category,
            "extension": extension_label(ext),
            "year": year,
            "group": group,
            "phash": None,
            "dhash": None,
            "whash": None,
            "width": None,
            "height": None,
        }
        exact = self.db.find_exact(sha256, size)
        if exact:
            result.update(status="EXACT_DUPLICATE", reason="Matching SHA-256 and size", canonical=exact["destination"])
            return result
        dry_run_canonical = self.dry_run_exact.get((sha256, size))
        if dry_run_canonical:
            result.update(
                status="EXACT_DUPLICATE",
                reason="Matching SHA-256 and size within this dry run",
                canonical=dry_run_canonical,
            )
            return result
        if ext in IMAGE_EXTS and content_path is not None:
            try:
                image_data = image_fingerprints(content_path)
                result.update(image_data)
                visual = self._find_visual_match(image_data)
                if visual:
                    result.update(
                        status="VISUAL_DUPLICATE",
                        reason=(
                            f"Strong perceptual match: pHash {visual['pdist']}, "
                            f"dHash {visual['ddist']}, wHash {visual['wdist']}"
                        ),
                        canonical=visual["destination"],
                    )
            except UnsupportedImageFormat as exc:
                # Preserve the file as unique; lack of an optional decoder is
                # not evidence that the source file is corrupted.
                result["reason"] = str(exc)
            except Exception as exc:
                result.update(status="CORRUPTED", reason=f"Image validation failed: {exc}")
        return result

    def _find_visual_match(self, image_data: dict) -> Optional[dict]:
        phash_int = int(image_data["phash"], 16)
        width, height = image_data["width"], image_data["height"]
        ratio = width / height if height else 0
        best = None
        for row in self.tree.search(phash_int, self.config.phash_threshold):
            if not row.get("dhash") or not row.get("whash"):
                continue
            other_ratio = row["width"] / row["height"] if row.get("height") else 0
            if ratio and other_ratio and abs(ratio - other_ratio) / max(ratio, other_ratio) > 0.03:
                continue
            pdist = hamming_hex(image_data["phash"], row["phash"])
            ddist = hamming_hex(image_data["dhash"], row["dhash"])
            wdist = hamming_hex(image_data["whash"], row["whash"])
            if pdist <= self.config.phash_threshold and ddist <= self.config.secondary_threshold and wdist <= self.config.secondary_threshold:
                score = pdist + ddist + wdist
                candidate = dict(row)
                candidate.update(pdist=pdist, ddist=ddist, wdist=wdist, score=score)
                if best is None or score < best["score"]:
                    best = candidate
        return best

    def _finalize_part(
        self,
        part: Path,
        name: str,
        info: dict,
        size: int,
        sha256: str,
        source: str,
        archive_member: Optional[str],
    ) -> Path:
        assert self.db is not None
        base = {
            "UNIQUE": self.master,
            "EXACT_DUPLICATE": self.duplicates,
            "VISUAL_DUPLICATE": self.duplicates,
            "CORRUPTED": self.corrupted,
        }[info["status"]]
        folder = base / info["category"] / info["extension"] / info["year"] / info["group"]
        folder.mkdir(parents=True, exist_ok=True)
        final = unique_path(folder / sanitize_filename(name), sha256)
        os.replace(part, final)
        row = {
            "sha256": sha256,
            "size": size,
            "destination": str(final),
            "source": source if archive_member is None else f"{source}::{archive_member}",
            "category": info["category"],
            "extension": info["extension"],
            "year": info["year"],
            "status": "UNIQUE" if info["status"] == "UNIQUE" else info["status"],
            "canonical": info.get("canonical"),
            "phash": info.get("phash"),
            "dhash": info.get("dhash"),
            "whash": info.get("whash"),
            "width": info.get("width"),
            "height": info.get("height"),
            "created_at": iso_now(),
        }
        row_id = self.db.add_file(row)
        if info["status"] == "UNIQUE" and info.get("phash"):
            self.tree.add(int(info["phash"], 16), {
                "id": row_id,
                "destination": str(final),
                "phash": info["phash"],
                "dhash": info["dhash"],
                "whash": info["whash"],
                "width": info["width"],
                "height": info["height"],
            })
        return final

    def _complete_dry_run(self, source: Path, member: Optional[str], size: int, sha256: str, info: dict) -> None:
        destination = self._planned_path(Path(member).name if member else source.name, info)
        self._record(source, member, destination, f"DRY_RUN_{info['status']}", info["reason"], sha256, size, info.get("canonical"))
        if info["status"] == "UNIQUE":
            self.dry_run_exact[(sha256, size)] = str(destination)
            if info.get("phash"):
                self.tree.add(int(info["phash"], 16), {
                    "id": -1,
                    "destination": str(destination),
                    "phash": info["phash"],
                    "dhash": info["dhash"],
                    "whash": info["whash"],
                    "width": info["width"],
                    "height": info["height"],
                })
        self._increment(info["status"], size, moved=False)

    def _planned_path(self, name: str, info: dict) -> Path:
        base = self.master if info["status"] == "UNIQUE" else self.duplicates
        if info["status"] == "CORRUPTED":
            base = self.corrupted
        return base / info["category"] / info["extension"] / info["year"] / info["group"] / sanitize_filename(name)

    def _record(
        self,
        source: Path,
        member: Optional[str],
        destination: Optional[Path],
        status: str,
        reason: str,
        sha256: Optional[str],
        size: int,
        canonical: Optional[str],
    ) -> None:
        assert self.db is not None
        row = {
            "run_id": self.run_id,
            "source": str(source),
            "archive_member": member,
            "destination": str(destination) if destination else None,
            "status": status,
            "reason": reason,
            "sha256": sha256,
            "size": size,
            "canonical": canonical,
            "created_at": iso_now(),
        }
        self.db.add_outcome(row)
        self.outcomes.append(row)
        self.log.info(
            "%s | source=%s | member=%s | destination=%s | reason=%s",
            status, source, member or "", destination or "", reason,
        )

    def _increment(self, status: str, size: int, moved: bool) -> None:
        with self.state.lock:
            c = self.state.counters
            c.processed_files += 1
            c.processed_bytes += max(0, size)
            if moved:
                c.moved_files += 1
                c.moved_bytes += max(0, size)
            if status == "UNIQUE":
                c.unique_files += 1
            elif status == "EXACT_DUPLICATE":
                c.exact_duplicates += 1
            elif status == "VISUAL_DUPLICATE":
                c.visual_duplicates += 1
            elif status == "CORRUPTED":
                c.corrupted_files += 1
            elif status == "FAILED":
                c.failed_files += 1
            else:
                c.skipped_files += 1

    def _index_existing_master(self) -> None:
        assert self.db is not None
        self.log.info("Indexing existing destination master library")
        print("Indexing existing Destination folder so duplicates can be detected...")
        for path in walk_files(self.master):
            if self.stop_event.is_set():
                raise StopRequested()
            try:
                size = path.stat().st_size
                self.state.begin_item("Indexing destination", str(path), size)
                sha256 = hash_stream(path.open("rb"), self.state, self.stop_event)
                if self.db.find_exact(sha256, size):
                    continue
                ext = path.suffix.lower()
                data = {
                    "phash": None, "dhash": None, "whash": None, "width": None, "height": None
                }
                if ext in IMAGE_EXTS:
                    data.update(image_fingerprints(path))
                row = {
                    "sha256": sha256, "size": size, "destination": str(path), "source": None,
                    "category": category_for(ext), "extension": extension_label(ext),
                    "year": determine_year(path.name, path), "status": "EXISTING", "canonical": None,
                    "created_at": iso_now(), **data,
                }
                row_id = self.db.add_file(row)
                if data.get("phash"):
                    self.tree.add(int(data["phash"], 16), {"id": row_id, "destination": str(path), **data})
            except Exception as exc:
                self.log.warning("Could not index existing file %s: %s", path, exc)
        self.db.conn.commit()

    def _remove_empty_source_dirs(self) -> None:
        if not self.config.move or self.config.dry_run:
            return
        for source in self.config.sources:
            for root, dirs, files in os.walk(source, topdown=False):
                path = Path(root)
                if path == source:
                    continue
                with contextlib.suppress(OSError):
                    path.rmdir()

    def write_reports(self, status: str) -> dict:
        snap = self.state.snapshot()
        elapsed = time.time() - snap["started"]
        summary = {
            "application": APP_NAME,
            "version": APP_VERSION,
            "run_id": self.run_id,
            "status": status,
            "mode": "DRY_RUN" if self.config.dry_run else ("VERIFIED_MOVE" if self.config.move else "VERIFIED_COPY"),
            "sources": [str(p) for p in self.config.sources],
            "destination_root": str(self.root),
            "started_at": dt.datetime.fromtimestamp(snap["started"]).astimezone().isoformat(),
            "ended_at": iso_now(),
            "elapsed_seconds": round(elapsed, 3),
            "average_processed_bytes_per_second": round(snap["counters"]["processed_bytes"] / max(elapsed, 0.001), 2),
            **snap["counters"],
        }
        self.report_dir.mkdir(parents=True, exist_ok=True)
        (self.report_dir / "summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
        columns = [
            "source", "archive_member", "destination", "status", "reason", "sha256", "size", "canonical", "created_at"
        ]
        with (self.report_dir / "files.csv").open("w", newline="", encoding="utf-8-sig") as handle:
            writer = csv.DictWriter(handle, fieldnames=columns, extrasaction="ignore")
            writer.writeheader()
            writer.writerows(self.outcomes)
        report = [
            APP_NAME,
            "=" * len(APP_NAME),
            f"Run ID: {self.run_id}",
            f"Status: {status}",
            f"Mode: {summary['mode']}",
            f"Started: {summary['started_at']}",
            f"Ended: {summary['ended_at']}",
            f"Elapsed: {human_duration(elapsed)}",
            "",
            "Sources:",
            *[f"  - {p}" for p in summary["sources"]],
            f"Destination: {self.root}",
            "",
            f"Discovered: {summary['discovered_files']:,} files / {human_bytes(summary['discovered_bytes'])}",
            f"Processed: {summary['processed_files']:,} files / {human_bytes(summary['processed_bytes'])}",
            f"Moved: {summary['moved_files']:,} files / {human_bytes(summary['moved_bytes'])}",
            f"Unique: {summary['unique_files']:,}",
            f"Exact duplicates: {summary['exact_duplicates']:,}",
            f"Visual duplicates: {summary['visual_duplicates']:,}",
            f"Corrupted: {summary['corrupted_files']:,}",
            f"Failed: {summary['failed_files']:,}",
            f"Skipped: {summary['skipped_files']:,}",
            f"Archives completed: {summary['archives_completed']:,}",
            f"Archives failed: {summary['archives_failed']:,}",
            f"Average processing rate: {human_bytes(summary['average_processed_bytes_per_second'])}/s",
            "",
            "Source deletion policy:",
            "  Regular files are removed only after destination SHA-256 verification.",
            "  ZIP archives are removed only after every member completes successfully.",
            "  Files that fail remain at the source for the next run.",
        ]
        (self.report_dir / "final_report.txt").write_text("\n".join(report) + "\n", encoding="utf-8")
        return summary

    def _print_summary(self, summary: dict) -> None:
        print("\n" + "=" * 72)
        print(f"{APP_NAME} - {summary['status']}")
        print("=" * 72)
        print(f"Mode               : {summary['mode']}")
        print(f"Processed          : {summary['processed_files']:,} files / {human_bytes(summary['processed_bytes'])}")
        print(f"Unique             : {summary['unique_files']:,}")
        print(f"Exact duplicates   : {summary['exact_duplicates']:,}")
        print(f"Visual duplicates  : {summary['visual_duplicates']:,}")
        print(f"Corrupted          : {summary['corrupted_files']:,}")
        print(f"Failed             : {summary['failed_files']:,}")
        print(f"Reports            : {self.report_dir}")
        print("=" * 72)


def image_fingerprints(path: Path) -> dict:
    if path.suffix.lower() in {".heic", ".heif"} and not HEIF_AVAILABLE:
        raise UnsupportedImageFormat(
            "HEIC/HEIF decoder unavailable; exact SHA-256 was still calculated and the file was preserved"
        )
    with Image.open(path) as image:
        image.verify()
    with Image.open(path) as image:
        image = ImageOps.exif_transpose(image)
        width, height = image.size
        normalized = image.convert("RGB")
        if _imagehash is not None:
            phash = str(_imagehash.phash(normalized, hash_size=8))
            dhash = str(_imagehash.dhash(normalized, hash_size=8))
            whash = str(_imagehash.whash(normalized, hash_size=8))
        else:
            # Built-in Pillow-only fallback keeps the toolkit operational when
            # an optional ImageHash install is blocked by a corporate proxy.
            phash = fallback_phash(normalized)
            dhash = fallback_dhash(normalized)
            whash = fallback_whash(normalized)
        return {
            "phash": phash,
            "dhash": dhash,
            "whash": whash,
            "width": int(width),
            "height": int(height),
        }


def bits_to_hex(bits: Iterable[bool]) -> str:
    value = 0
    count = 0
    for bit in bits:
        value = (value << 1) | int(bool(bit))
        count += 1
    return f"{value:0{max(1, (count + 3) // 4)}x}"


def fallback_dhash(image: Image.Image) -> str:
    gray = image.convert("L").resize((9, 8), Image.Resampling.LANCZOS)
    pixels = image_pixels(gray)
    return bits_to_hex(
        pixels[row * 9 + col] > pixels[row * 9 + col + 1]
        for row in range(8)
        for col in range(8)
    )


def fallback_phash(image: Image.Image) -> str:
    """64-bit DCT perceptual hash compatible in purpose with ImageHash pHash."""
    size = 32
    gray = image.convert("L").resize((size, size), Image.Resampling.LANCZOS)
    pixels = [float(value) for value in image_pixels(gray)]
    cosines = [[math.cos(math.pi * (2 * x + 1) * u / (2 * size)) for x in range(size)] for u in range(8)]
    low: list[float] = []
    for v in range(8):
        for u in range(8):
            total = 0.0
            for y in range(size):
                row = y * size
                cy = cosines[v][y]
                total += cy * sum(pixels[row + x] * cosines[u][x] for x in range(size))
            low.append(total)
    median_source = sorted(low[1:])
    median = median_source[len(median_source) // 2]
    return bits_to_hex(value > median for value in low)


def fallback_whash(image: Image.Image) -> str:
    """Small Haar-wavelet hash used when the optional ImageHash package is absent."""
    size = 32
    data = [float(v) for v in image_pixels(image.convert("L").resize((size, size), Image.Resampling.LANCZOS))]
    matrix = [data[row * size:(row + 1) * size] for row in range(size)]
    current = size
    while current > 8:
        for row in range(current):
            values = matrix[row][:current]
            half = current // 2
            matrix[row][:current] = (
                [(values[2 * i] + values[2 * i + 1]) / 2 for i in range(half)]
                + [(values[2 * i] - values[2 * i + 1]) / 2 for i in range(half)]
            )
        for col in range(current):
            values = [matrix[row][col] for row in range(current)]
            half = current // 2
            transformed = (
                [(values[2 * i] + values[2 * i + 1]) / 2 for i in range(half)]
                + [(values[2 * i] - values[2 * i + 1]) / 2 for i in range(half)]
            )
            for row, value in enumerate(transformed):
                matrix[row][col] = value
        current //= 2
    values = [matrix[row][col] for row in range(8) for col in range(8)]
    median = sorted(values)[len(values) // 2]
    return bits_to_hex(value > median for value in values)


def image_pixels(image: Image.Image) -> list[int]:
    getter = getattr(image, "get_flattened_data", None)
    return list(getter() if getter else image.getdata())


def copy_stream_verified_source(source: Path, destination: Path, state: ProgressState, stop_event: threading.Event) -> str:
    try:
        with source.open("rb") as src, destination.open("xb") as dst:
            digest = copy_reader(src, dst, state, stop_event)
            dst.flush()
            os.fsync(dst.fileno())
        return digest
    except Exception:
        with contextlib.suppress(OSError):
            destination.unlink()
        raise


def copy_reader(src: BinaryIO, dst: BinaryIO, state: Optional[ProgressState], stop_event: threading.Event) -> str:
    digest = hashlib.sha256()
    while True:
        if stop_event.is_set():
            raise StopRequested()
        chunk = src.read(CHUNK)
        if not chunk:
            break
        dst.write(chunk)
        digest.update(chunk)
        if state:
            state.add_current(len(chunk))
    return digest.hexdigest()


def hash_stream(src: BinaryIO, state: Optional[ProgressState], stop_event: threading.Event) -> str:
    digest = hashlib.sha256()
    try:
        while True:
            if stop_event.is_set():
                raise StopRequested()
            chunk = src.read(CHUNK)
            if not chunk:
                break
            digest.update(chunk)
            if state:
                state.add_current(len(chunk))
        return digest.hexdigest()
    finally:
        src.close()


def safe_zip_member(info: zipfile.ZipInfo) -> None:
    name = info.filename.replace("\\", "/")
    pure = PurePosixPath(name)
    if not name or name.startswith("/") or pure.is_absolute() or ".." in pure.parts:
        raise UnsafeArchiveError(f"Unsafe ZIP path: {info.filename}")
    if re.match(r"^[A-Za-z]:", name):
        raise UnsafeArchiveError(f"Drive-qualified ZIP path: {info.filename}")
    mode = (info.external_attr >> 16) & 0xFFFF
    if mode and stat.S_ISLNK(mode):
        raise UnsafeArchiveError(f"ZIP symbolic link is not supported: {info.filename}")
    if not pure.name:
        raise UnsafeArchiveError(f"ZIP member has no filename: {info.filename}")


def safe_zip_date(info: zipfile.ZipInfo) -> Optional[dt.datetime]:
    try:
        return dt.datetime(*info.date_time)
    except (ValueError, TypeError):
        return None


def determine_year(name: str, content_path: Optional[Path], metadata: Optional[dict] = None) -> str:
    for pattern in DATE_PATTERNS:
        match = pattern.search(name)
        if match:
            year = int(match.group(1))
            if 1970 <= year <= dt.datetime.now().year + 2:
                return str(year)
    if content_path and content_path.suffix.lower() in IMAGE_EXTS:
        try:
            with Image.open(content_path) as image:
                exif = image.getexif()
                for tag in (36867, 36868, 306):
                    value = exif.get(tag)
                    if value:
                        year = int(str(value)[:4])
                        if 1970 <= year <= dt.datetime.now().year + 2:
                            return str(year)
        except Exception:
            pass
    zip_date = (metadata or {}).get("zip_date")
    if zip_date:
        return str(zip_date.year)
    if content_path:
        try:
            return str(dt.datetime.fromtimestamp(content_path.stat().st_mtime).year)
        except OSError:
            pass
    return "UNKNOWN_YEAR"


def category_for(ext: str) -> str:
    if ext in IMAGE_EXTS:
        return "IMAGES"
    if ext in VIDEO_EXTS:
        return "VIDEOS"
    if ext in DOCUMENT_EXTS:
        return "DOCUMENTS"
    if ext in AUDIO_EXTS:
        return "AUDIO"
    if ext in ARCHIVE_EXTS:
        return "ARCHIVES"
    return "OTHER"


def extension_label(ext: str) -> str:
    return ext[1:].upper() if ext else "NO_EXTENSION"


def naming_group(name: str) -> str:
    stem = Path(name).stem.strip()
    upper = stem.upper()
    if re.match(r"^(IMG|VID)[-_ ]?\d", upper):
        return "IMG_VID"
    if re.match(r"^(DSC|DSCF|DSCN)[-_ ]?\d", upper):
        return "DSC"
    if upper.startswith(("SCREENSHOT", "SCREEN SHOT", "SCREEN_CAPTURE", "SCREEN CAPTURE")):
        return "SCREENSHOTS"
    if stem.isdigit():
        return "NUMERIC"
    if re.match(r"^(PXL|MVIMG)[-_ ]?", upper):
        return "PHONE_CAMERA"
    return "OTHER"


def unique_path(path: Path, sha256: str) -> Path:
    if not path.exists():
        return path
    stem, suffix = path.stem, path.suffix
    candidate = path.with_name(f"{stem}__{sha256[:10]}{suffix}")
    number = 2
    while candidate.exists():
        candidate = path.with_name(f"{stem}__{sha256[:10]}_{number}{suffix}")
        number += 1
    return candidate


def sanitize_filename(name: str) -> str:
    name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", name).strip().rstrip(". ")
    if not name:
        name = "unnamed_file"
    reserved = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}
    if Path(name).stem.upper() in reserved:
        name = "_" + name
    if len(name) > 180:
        suffix = Path(name).suffix[:20]
        name = Path(name).stem[: 180 - len(suffix)] + suffix
    return name


def ensure_free_space(path: Path, needed: int) -> None:
    free = shutil.disk_usage(path).free
    reserve = max(1024 * 1024 * 1024, int(needed * 0.05))
    if free < needed + reserve:
        raise OSError(
            f"Insufficient destination space: need {human_bytes(needed + reserve)}, have {human_bytes(free)}"
        )


def hamming_hex(first: str, second: str) -> int:
    return (int(first, 16) ^ int(second, 16)).bit_count()


def human_bytes(value: float) -> str:
    size = float(max(0, value))
    for unit in ("B", "KB", "MB", "GB", "TB", "PB"):
        if size < 1024 or unit == "PB":
            return f"{size:.2f} {unit}"
        size /= 1024
    return f"{size:.2f} PB"


def human_duration(seconds: Optional[float]) -> str:
    if seconds is None or seconds < 0 or seconds == float("inf"):
        return "calculating"
    seconds = int(seconds)
    hours, remainder = divmod(seconds, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours >= 24:
        days, hours = divmod(hours, 24)
        return f"{days}d {hours:02}:{minutes:02}:{secs:02}"
    return f"{hours:02}:{minutes:02}:{secs:02}"


def iso_now() -> str:
    return dt.datetime.now().astimezone().isoformat()


def safe_size(path: Path) -> int:
    try:
        return path.stat().st_size
    except OSError:
        return 0


def is_relative_to(path: Path, parent: Path) -> bool:
    try:
        path.resolve().relative_to(parent.resolve())
        return True
    except ValueError:
        return False


def is_reparse_point(path: Path) -> bool:
    try:
        return path.is_symlink() or bool(path.stat(follow_symlinks=False).st_file_attributes & stat.FILE_ATTRIBUTE_REPARSE_POINT)
    except (AttributeError, OSError):
        return path.is_symlink()


def walk_files(root: Path) -> Iterable[Path]:
    for current, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if not is_reparse_point(Path(current) / d)]
        for name in files:
            path = Path(current) / name
            if not is_reparse_point(path):
                yield path


def any_file(root: Path) -> bool:
    return next(iter(walk_files(root)), None) is not None


def parse_sources(values: list[str]) -> list[Path]:
    sources: list[Path] = []
    for value in values:
        for item in value.split(";"):
            item = item.strip().strip('"')
            if item:
                sources.append(Path(item).expanduser())
    return sources


def ask_path(prompt: str) -> Path:
    while True:
        value = input(prompt).strip().strip('"')
        if value:
            return Path(value).expanduser()
        print("Please enter a folder path.")


def interactive_config(args: argparse.Namespace) -> Config:
    print("\n" + "=" * 72)
    print(f"{APP_NAME} v{APP_VERSION}")
    print("=" * 72)
    print("Enter one or more source folders. Press Enter on an empty line when done.")
    sources: list[Path] = []
    while True:
        value = input(f"Source {len(sources) + 1}: ").strip().strip('"')
        if not value:
            if sources:
                break
            print("At least one source is required.")
            continue
        sources.append(Path(value).expanduser())
    destination = ask_path("Destination root: ")
    print("\nSelect mode:")
    print("  1 = DRY RUN (recommended first; scans and reports, changes nothing)")
    print("  2 = VERIFIED MOVE (writes, verifies, then removes source)")
    print("  3 = VERIFIED COPY (writes and verifies, keeps source)")
    choice = input("Mode [1]: ").strip() or "1"
    if choice not in {"1", "2", "3"}:
        raise ValueError("Mode must be 1, 2, or 3")
    heartbeat = input("Heartbeat interval in minutes [30]: ").strip() or "30"
    return Config(
        sources=sources,
        destination_root=destination,
        move=choice == "2",
        dry_run=choice == "1",
        heartbeat_minutes=max(1, int(heartbeat)),
        phash_threshold=args.phash_threshold,
        secondary_threshold=args.secondary_threshold,
        zip_ratio_limit=args.zip_ratio_limit,
        zip_member_limit=args.zip_member_limit,
        rebuild_index=args.rebuild_index,
    )


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.ArgumentDefaultsHelpFormatter)
    parser.add_argument("--source", action="append", default=[], help="Source folder; repeat or separate with semicolons")
    parser.add_argument("--destination", help="Destination root")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--move", action="store_true", help="Verified move: delete source only after verification")
    mode.add_argument("--copy", action="store_true", help="Verified copy: preserve source")
    mode.add_argument("--dry-run", action="store_true", help="Scan/report only; no file writes or source deletion")
    parser.add_argument("--heartbeat-minutes", type=int, default=30)
    parser.add_argument("--phash-threshold", type=int, default=6, help="Maximum pHash Hamming distance")
    parser.add_argument("--secondary-threshold", type=int, default=8, help="Maximum dHash/wHash Hamming distance")
    parser.add_argument("--zip-ratio-limit", type=int, default=1000, help="Reject ZIP members above this compression ratio")
    parser.add_argument("--zip-member-limit", type=int, default=1_000_000)
    parser.add_argument("--rebuild-index", action="store_true", help="Index files already in Destination before processing")
    parser.add_argument("--version", action="version", version=f"%(prog)s {APP_VERSION}")
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    try:
        if args.source or args.destination:
            if not args.source or not args.destination:
                parser.error("--source and --destination must be supplied together")
            sources = parse_sources(args.source)
            dry_run = args.dry_run or not (args.move or args.copy)
            config = Config(
                sources=sources,
                destination_root=Path(args.destination).expanduser(),
                move=args.move,
                dry_run=dry_run,
                heartbeat_minutes=max(1, args.heartbeat_minutes),
                phash_threshold=max(0, args.phash_threshold),
                secondary_threshold=max(0, args.secondary_threshold),
                zip_ratio_limit=max(1, args.zip_ratio_limit),
                zip_member_limit=max(1, args.zip_member_limit),
                rebuild_index=args.rebuild_index,
            )
        else:
            config = interactive_config(args)
        toolkit = Toolkit(config)
        toolkit.prepare()
        return toolkit.run()
    except (ValueError, OSError) as exc:
        print(f"\nConfiguration error: {exc}")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
