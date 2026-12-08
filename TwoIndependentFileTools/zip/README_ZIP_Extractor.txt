ZIP Extractor (Windows)
1. Keep extract_all_zips.py and run_zip_extractor.bat in the same folder.
2. Double-click run_zip_extractor.bat.
3. Enter the source folder containing ZIP archives.
4. Enter the destination folder where files should be extracted.
5. All ZIPs are discovered recursively. Each archive gets a subfolder named after the ZIP filename.
6. Existing files are not overwritten: collisions receive __1, __2, etc.
7. Reports are saved in destination/_extraction_reports/.
8. Original ZIPs are not deleted.
No external Python libraries are required.
