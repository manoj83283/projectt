# Changelog

## 3.0.0

- Consolidates multiple sources into one destination-aware library.
- Scans existing destination content before planning transfers.
- Adds exact SHA-256 and multi-hash visual duplicate detection.
- Selects the highest-quality image as the authoritative copy.
- Adds recoverable `DUPLICATES`, `DELETED`, `CORRUPTED`, and `REVIEW` workflows.
- Normalizes destination layout by category, format, and year.
- Adds two-step Windows GUI: analyze/preview, then execute.
- Adds verified copy/move with temporary files, disk flush, read-back hashing, and atomic finalization.
- Adds persistent SQLite fingerprint cache and CSV/JSON/text reports.
- Adds safeguards for overlapping source/destination trees, symlinks, collisions, and transitive visual-match chains.
- Adds integration and safety tests.
