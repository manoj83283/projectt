# Smart Media Transfer Toolkit

A Windows-focused Python toolkit for consolidating multiple large source folders into one organized destination with verified moves, streamed ZIP processing, exact duplicate detection, conservative visual-image duplicate detection, live throughput/ETA, restart-safe behavior, and reports.

## Quick start

1. Extract this toolkit ZIP to a normal local folder. Do not run it from inside the ZIP preview.
2. Double-click **`setup_and_run_media_transfer.bat`**.
3. The BAT file:
   - detects Python 3.10+;
   - uses `winget` to install Python 3.12 if Python is missing;
   - creates an isolated `.venv` folder;
   - installs Pillow, then attempts optional ImageHash acceleration and HEIC/HEIF support;
   - starts the Python script with unbuffered console output.
4. Enter each source folder, one per line. Press **Enter** on an empty line after the last source.
5. Enter a destination root.
6. Choose **1 = DRY RUN** for the first execution.
7. Check the generated report before choosing **2 = VERIFIED MOVE**.

## Processing modes

- **DRY RUN**: reads and hashes files, predicts destinations, and creates no finalized payload files. It does not move or delete source data. A ZIP image may briefly use the managed destination-side `.part` area so it can be decoded, after which the temporary file is removed.
- **VERIFIED MOVE**: writes each file to a destination-side `.part` file, flushes it, verifies SHA-256 by reading it back, atomically finalizes it, then removes the source. ZIP archives are removed only if every member succeeds.
- **VERIFIED COPY**: performs the same destination verification but keeps source files.

A move between drives cannot be a single filesystem rename. This tool therefore implements a safe move as **copy → flush → read-back SHA-256 verification → atomic finalization → source deletion**.

## Destination structure

```text
DestinationRoot\
├── Destination\               # verified unique files
│   └── CATEGORY\FORMAT\YEAR\NAMING_GROUP\
├── Duplicates\                # exact and strong perceptual duplicates
├── Corrupted\                 # unreadable image files
├── REVIEW_NEEDED\             # reserved for future/manual review workflows
├── Reports\RUN_ID\
│   ├── final_report.txt
│   ├── summary.json
│   ├── files.csv
│   └── transfer.log
└── .media_transfer\
    ├── metadata\media_index.sqlite3
    └── work\                   # temporary destination-side .part files
```

Categories include IMAGES, VIDEOS, DOCUMENTS, AUDIO, ARCHIVES, and OTHER. Files are then grouped by extension, year, and filename pattern such as IMG_VID, DSC, SCREENSHOTS, PHONE_CAMERA, NUMERIC, or OTHER.

## ZIP handling

- ZIP files found anywhere under a source are opened directly.
- Each member is streamed to a destination-side `.part` file; no permanent extraction tree is created.
- CRC failures raised by the ZIP reader are treated as failures.
- Absolute paths, `..` traversal, drive-qualified paths, symbolic links, encrypted members, excessive member counts, and extreme compression ratios are rejected.
- The original ZIP remains in the source if any member fails or processing is interrupted.
- Nested ZIP members are stored as archive files; nested archives are not recursively opened.

Because successful members may already have been finalized when a later member fails, rerunning a failed archive can create duplicate copies under `Duplicates`. This is deliberate: the archive is preserved when incomplete, and no successfully recovered data is discarded.

## Duplicate detection

### Exact duplicates

Files with the same size and SHA-256 are classified as `EXACT_DUPLICATE`, regardless of filename.

### Visual duplicates

Images are decoded locally and compared with three 64-bit perceptual hashes:

- pHash
- dHash
- wHash

A file is classified as `VISUAL_DUPLICATE` only when all three distances are below conservative thresholds and the aspect ratios are compatible. A BK-tree keeps pHash lookups practical as the indexed library grows.

Perceptual hashes can detect many resized or recompressed copies, but they do **not reliably prove** that a crop, screenshot, watermark, or photograph of the same subject is the same image. The toolkit does not automatically delete such ambiguous images. Review `files.csv` before deleting anything from `Duplicates`.

## Progress, heartbeat, and stopping

The console updates approximately every two seconds with:

- current stage and item;
- files and bytes processed;
- average rate;
- estimated remaining time.

A detailed heartbeat is printed and logged every 30 minutes by default. Select another interval when prompted or use `--heartbeat-minutes 60`.

Press **Ctrl+C once** to request a safe stop. An in-progress `.part` file is not finalized and the source is not deleted. Run the BAT again to process the remaining source files. Files already moved are no longer in the source; the SQLite index prevents them from being treated as new canonical files.

## Command-line use

```bat
.venv\Scripts\python.exe -u smart_media_transfer.py ^
  --source "D:\Phone_Backup;E:\Camera_Backup;F:\Old_Laptop" ^
  --destination "G:\Master_Media" ^
  --dry-run ^
  --heartbeat-minutes 30
```

After checking the dry-run report, change `--dry-run` to `--move`.

Useful options:

```text
--source PATH                  Repeat or separate paths with semicolons
--destination PATH             Destination root
--dry-run                      No data movement
--move                         Verified move
--copy                         Verified copy
--heartbeat-minutes 30         Heartbeat frequency
--rebuild-index                Index existing files under Destination
--phash-threshold 6            pHash Hamming threshold
--secondary-threshold 8        dHash and wHash threshold
--zip-ratio-limit 1000         ZIP-bomb defense
--zip-member-limit 1000000     Maximum members in one ZIP
```

`run_command_line_example.bat` is included as an editable example.

## Safety rules and operational guidance

1. Use DRY RUN on a representative sample first.
2. Keep a separate backup until the final report and destination have been reviewed.
3. Do not select a destination inside a source or a source inside the destination. The script blocks this configuration.
4. Do not select overlapping source folders. The script blocks them to prevent double processing.
5. Keep the destination online and ensure it has sufficient free space. The tool reserves at least 1 GB beyond the current file.
6. Disable sleep/hibernation for a multi-terabyte unattended run.
7. Antivirus, USB speed, network latency, failing drives, and thermal throttling can limit transfer speed. No script can guarantee zero interruption, but this toolkit prevents source deletion until verification succeeds and supports safe restart.
8. Review failed items in `files.csv` and details in `transfer.log`.
9. The source ZIP is removed only when all its members succeed.
10. Visual similarity is not proof of duplication; review before permanently deleting duplicate-folder contents.

## Supported image formats

Pillow provides JPG/JPEG, PNG, GIF, BMP, TIFF, and WEBP support. `pillow-heif` adds HEIC/HEIF support where the installed platform build supports it. Other file types are still moved and exact-hashed even when content decoding is unavailable.

If the optional ImageHash package cannot be installed, the script uses its bundled Pillow-only pHash, dHash, and Haar-wavelet hash fallback. If the optional HEIC decoder cannot be installed, HEIC/HEIF files are still exact-hashed, organized, verified, and moved; only their visual comparison is skipped. Missing optional decoding is never treated as proof of corruption.

## Troubleshooting

- **Python installation fails:** install Python 3.10+ manually from python.org, select “Add Python to PATH,” and rerun the BAT.
- **Package installation fails:** confirm internet/proxy access to PyPI. Rerunning the BAT reuses successful work.
- **Access denied:** close applications using the file and run with an account that has read/write/delete access to source and destination. Administrator access is usually unnecessary.
- **A ZIP remains in the source:** inspect its member-level failures in `files.csv` or `transfer.log`.
- **A run looks slow:** the script performs a second destination read for verification. This intentionally trades peak speed for data-integrity assurance.
- **Existing master library is not detected:** rerun with `--rebuild-index` to index files already under the `Destination` folder.
