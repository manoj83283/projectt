# Smart Media Transfer Toolkit v3.0.0

A preview-first application for consolidating files from **multiple source folders** into an existing destination while comparing the source data with the destination data.

## What it does

- Scans every selected source and the existing destination before transfer.
- Detects byte-identical files with a quick fingerprint followed by SHA-256 confirmation.
- Detects conservative visual duplicates even when image filenames or formats differ, using pHash, dHash, and wHash together.
- Chooses one authoritative image using resolution, bit depth, sharpness, format preference, file size, and destination presence.
- Moves lower-quality destination images to `DELETED/REPLACED_BY_BETTER` rather than permanently deleting them.
- Places exact and visual duplicates under `DUPLICATES`.
- Places unreadable/invalid images, PDFs, ZIPs, and modern Office files under `CORRUPTED`.
- Organizes authoritative files under `MASTER/<category>/<format>/<year>`.
- Places uncertain visual matches in `review_needed.csv` without automatically treating them as duplicates.
- Copies through a temporary `.part` file, flushes it to disk, verifies SHA-256 by reading the destination back, atomically finalizes it, and only then removes a source in Verified move mode.
- Reuses cached fingerprints in `destination/.SMT/index.sqlite3` for faster later runs.
- Never performs permanent deletion. All redundant destination content goes to a recoverable quarantine folder.

## Destination structure

```text
Destination/
├── MASTER/
│   ├── IMAGES/JPG/2026/
│   ├── IMAGES/PNG/2025/
│   ├── VIDEOS/MP4/2026/
│   ├── DOCUMENTS/PDF/2026/
│   ├── DOCUMENTS/WORD/2026/
│   ├── DOCUMENTS/EXCEL/2026/
│   ├── DOCUMENTS/POWERPOINT/2026/
│   ├── ARCHIVES/ZIP/2026/
│   └── OTHER/...
├── DUPLICATES/
│   ├── EXACT/<run>/<source>/...
│   └── VISUAL/<run>/<source>/...
├── DELETED/
│   └── REPLACED_BY_BETTER/<run>/DESTINATION/...
├── CORRUPTED/<run>/<source>/...
├── REVIEW/
├── REPORTS/run_<date-time>/
└── .SMT/index.sqlite3
```

`DELETED` is a recovery area, not permanent deletion.

## Recommended first run

1. Extract the toolkit ZIP completely.
2. Double-click **`setup_and_run_media_transfer.bat`** on Windows.
3. Add all source folders.
4. Select the existing destination.
5. Leave **Dry run** selected.
6. Click **Analyze and save preview**.
7. Open the report folder and inspect `plan.csv` and `review_needed.csv`.
8. Select **Verified copy**, analyze again, and execute on a small representative test set.
9. Only after validating the result, select **Verified move**, analyze again, and execute.

## Modes

| Mode | Unique source files | Duplicate/corrupt source files | Existing destination cleanup |
|---|---|---|---|
| Dry run | Preview only | Preview only | Preview only |
| Verified copy | Copied into `MASTER` | Copied into quarantine | Existing duplicates/misaligned files are moved when reconciliation is enabled |
| Verified move | Verified in destination, then source removed | Verified in quarantine, then source removed | Existing duplicates/misaligned files are moved when reconciliation is enabled |

**Important:** Verified copy preserves source files, but it can still reorganize existing destination content after explicit preview/confirmation. Clear the “Reconcile” option if you do not want that.

## Image comparison policy

Automatic visual-duplicate handling is deliberately conservative:

- The aspect ratios must be within 2%.
- pHash, dHash, and wHash must each be at or below the selected distance threshold (default: 8).
- A wider threshold (default: 12) is used only to populate `review_needed.csv`.

Perceptual hashes are useful for resized and recompressed copies, but no image similarity algorithm is infallible. Crops, collages, screenshots, watermarks, and visually repetitive images may need manual review. Do not raise the automatic threshold unless you have tested it on your data.

The “best image” decision is a heuristic—not a guarantee of artistic quality. It favors useful resolution, bit depth, sharpness, lossless/high-quality formats, and file size. Review replacements before clearing quarantine.

## Command-line usage

Dry run with two sources:

```bat
python smart_media_transfer.py --source "D:\Photos" --source "E:\Old Backup" --destination "F:\Media Library" --mode dry-run
```

Verified copy (still asks for `EXECUTE`):

```bat
python smart_media_transfer.py --source "D:\Photos" --destination "F:\Media Library" --mode copy
```

Verified move without the CLI confirmation prompt (use only in controlled automation):

```bat
python smart_media_transfer.py --source "D:\Photos" --destination "F:\Media Library" --mode move --yes
```

Useful options:

```text
--visual-threshold 8
--review-threshold 12
--no-reconcile-destination
--include-hidden
--report-dir "D:\Transfer Reports"
```

## Reports

Every analysis creates a unique folder containing:

- `summary.txt` and `summary.json`
- `plan.csv` and `plan.json`
- `all_files.csv`
- `review_needed.csv`
- `execution.log` (after execution)
- `execution_result.json` and `execution_summary.json` (after execution)

The report records each source, target, action, reason, winner, confidence, hash, status, and error.

## Performance for terabytes

- Use locally attached SSD/NVMe storage where possible.
- Avoid running multiple scans against the same spinning disk at once.
- Keep the destination and its `.SMT` cache intact between runs.
- The first run must read sample data from every file and decode every image. Exact-candidate files and transferred files receive full SHA-256 reads.
- Transfer speed cannot exceed the slowest source, destination, USB/SATA link, network connection, antivirus scan, or filesystem.
- Test with a representative folder before scanning terabytes.

## Safety and limitations

- Back up irreplaceable data before any large consolidation.
- Never put a source inside the destination or the destination inside a source; the program blocks that configuration.
- Symbolic links are skipped.
- Existing `DUPLICATES`, `DELETED`, `CORRUPTED`, `REVIEW`, `REPORTS`, and `.SMT` folders are excluded from destination rescans.
- PDF deep validation uses PyMuPDF when installed. Modern Office/ZIP files receive CRC checks. Legacy binary `.doc`, `.xls`, `.ppt`, RAR, and 7z deep validation is outside the current scope.
- Visual deduplication applies to images, not visually similar videos or document pages.
- The program is restart-safe at the file level, but no software can protect against failing drives, bad RAM, abrupt device removal, or undetected filesystem/hardware corruption.
- Quarantine must be reviewed and backed up before manual deletion.

## Requirements

- Windows 10/11, Linux, or macOS
- Python 3.10+
- Packages in `requirements.txt`

The Windows launcher can install Python through `winget` when available, creates a local virtual environment, installs dependencies, and opens the GUI.
