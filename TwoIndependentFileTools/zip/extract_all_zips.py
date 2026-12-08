#!/usr/bin/env python3
"""Safely extract all ZIP archives in a selected source folder to a selected destination."""
import argparse
import csv
import os
import shutil
import sys
import time
import zipfile
from pathlib import Path, PurePosixPath
from datetime import datetime

CHUNK = 1024 * 1024

def inside(child, parent):
    try:
        child.relative_to(parent)
        return True
    except ValueError:
        return False

def safe_member_name(name):
    name = name.replace('\\', '/')
    p = PurePosixPath(name)
    if p.is_absolute() or '..' in p.parts or not p.parts:
        return None
    if any(':' in part or '\x00' in part for part in p.parts):
        return None
    return Path(*p.parts)

def unique_path(p):
    if not p.exists():
        return p
    i = 1
    while True:
        q = p.with_name(f'{p.stem}__{i}{p.suffix}')
        if not q.exists():
            return q
        i += 1

def extract_one(zpath, output_root, rows):
    print(f'\nZIP: {zpath.name}', flush=True)
    target_root = output_root / zpath.stem
    succeeded = failed = skipped = 0
    try:
        with zipfile.ZipFile(zpath) as zf:
            members = zf.infolist()
            for index, info in enumerate(members, 1):
                if info.is_dir():
                    continue
                rel = safe_member_name(info.filename)
                if rel is None:
                    failed += 1
                    rows.append([zpath.name, info.filename, '', 'FAILED', 'Unsafe ZIP path'])
                    print(f'  [{index}/{len(members)}] FAILED unsafe path: {info.filename}', flush=True)
                    continue
                # Skip symlinks and non-regular Unix entries.
                mode = (info.external_attr >> 16) & 0o170000
                if mode not in (0, 0o100000):
                    skipped += 1
                    rows.append([zpath.name, info.filename, '', 'SKIPPED', 'Non-regular ZIP member'])
                    continue
                out = target_root / rel
                out.parent.mkdir(parents=True, exist_ok=True)
                out = unique_path(out)
                free = shutil.disk_usage(out.parent).free
                if free < info.file_size + 100 * 1024 * 1024:
                    failed += 1
                    rows.append([zpath.name, info.filename, '', 'FAILED', 'Insufficient free disk space'])
                    print('  FAILED: Insufficient disk space', flush=True)
                    continue
                tmp = out.with_name(out.name + '.partial-' + str(os.getpid()))
                try:
                    if tmp.exists():
                        raise FileExistsError(f'Temporary path already exists: {tmp}')
                    with zf.open(info) as src, open(tmp, 'xb') as dst:
                        while True:
                            data = src.read(CHUNK)
                            if not data:
                                break
                            dst.write(data)
                        dst.flush()
                        os.fsync(dst.fileno())
                    if tmp.stat().st_size != info.file_size:
                        raise IOError('Extracted file size mismatch')
                    os.replace(tmp, out)
                    succeeded += 1
                    rows.append([zpath.name, info.filename, str(out), 'SUCCESS', ''])
                    print(f'  [{index}/{len(members)}] OK: {rel}', flush=True)
                except Exception as exc:
                    failed += 1
                    try:
                        tmp.unlink(missing_ok=True)
                    except OSError:
                        pass
                    rows.append([zpath.name, info.filename, '', 'FAILED', str(exc)])
                    print(f'  [{index}/{len(members)}] FAILED: {rel}: {exc}', flush=True)
    except Exception as exc:
        failed += 1
        rows.append([zpath.name, '[ARCHIVE]', '', 'FAILED', str(exc)])
        print(f'  Archive error: {exc}', flush=True)
    return succeeded, failed, skipped

def main():
    parser = argparse.ArgumentParser(description='Extract all ZIP files from a folder.')
    parser.add_argument('--source', help='Folder containing ZIP files (searched recursively)')
    parser.add_argument('--destination', help='Output folder')
    args = parser.parse_args()
    source = Path(args.source.strip().strip('"') if args.source else input('Enter ZIP source folder: ').strip().strip('"')).expanduser().resolve()
    dest = Path(args.destination.strip().strip('"') if args.destination else input('Enter destination folder: ').strip().strip('"')).expanduser().resolve()
    if not source.is_dir():
        print('ERROR: Source folder does not exist.', file=sys.stderr)
        return 2
    if source == dest or inside(dest, source) or inside(source, dest):
        print('ERROR: Source and destination must be separate, non-nested folders.', file=sys.stderr)
        return 2
    dest.mkdir(parents=True, exist_ok=True)
    archives = sorted(source.rglob('*.zip'))
    if not archives:
        print('No ZIP files found.')
        return 1
    print(f'Found {len(archives)} ZIP archives. Existing output files will NOT be overwritten.')
    rows = []
    started = time.monotonic()
    ok = failed = skipped = 0
    for i, z in enumerate(archives, 1):
        print(f'\nArchive {i}/{len(archives)}', flush=True)
        a, b, c = extract_one(z, dest, rows)
        ok += a; failed += b; skipped += c
    reports = dest / '_extraction_reports'
    reports.mkdir(exist_ok=True)
    stamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    report = reports / f'extraction_{stamp}.csv'
    with report.open('w', newline='', encoding='utf-8-sig') as f:
        writer = csv.writer(f)
        writer.writerow(['Archive', 'ZIP entry', 'Output path', 'Status', 'Reason'])
        writer.writerows(rows)
    elapsed = time.monotonic() - started
    print(f'\nCOMPLETED | Archives: {len(archives)} | Extracted: {ok} | Failed: {failed} | Skipped: {skipped} | Time: {elapsed:.1f}s')
    print(f'Output: {dest}\nReport: {report}')
    return 1 if failed else 0

if __name__ == '__main__':
    sys.exit(main())
