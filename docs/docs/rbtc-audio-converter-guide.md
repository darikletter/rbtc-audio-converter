---
slug: /
---

# RBTC Audio Converter Guide

## What it does

The RBTC Audio Converter turns WAV and MP3 recordings into consistently named MP3 files and adds the RBTC metadata and cover image automatically. You can select up to 15 files at once, choose the lesson number for each file, and convert them in one batch, with the option to process between 1 and 10 files in parallel (defaults to 2).

## Download the app

1. Open the GitHub repository.
2. Go to **[Releases](https://github.com/darikletter/rbtc-audio-converter/releases/latest)** on the right side of the repository page.
3. Open the latest release.
4. Scroll to **Assets**.
5. Download the file that matches your operating system.

If you do not see the assets list, the release has not been published yet.

## Important note

The app is not code-signed yet. That means your computer may show a security warning the first time you open it.

### Installation on macOs

To run the app, please follow these steps:

1. Download the app and drag it to your **Applications** folder.
2. Open your **Terminal** (press `Cmd + Space`, type "Terminal", and hit Enter).
3. Paste the following command and hit Enter:

```bash
xattr -cr /Applications/RBTC\ Audio\ Converter.app
```

### Installation on Windows

On Windows, you may need to choose **More info** and then **Run anyway**.

## How to use it

1. Open the app.
2. Select your recordings (WAV or MP3). You can mix both formats in one batch.
3. Set the lesson number for each file.
4. Enter the shared metadata abbreviations and full names once: teacher, city, and subject.
5. Optionally adjust the maximum number of parallel conversions (1-10).
6. Click **Convert files**.
7. Wait for the progress screen to finish. Upon successful conversion, an **Open Folder** button will appear that opens the folder with your new MP3 files.

## Output

The app saves the converted MP3 files of each batch in their own folder inside your Downloads folder. The folder is named after the date of the earliest recording, the subject, the city and the teacher, for example `260307 FIQH BER MK`. Converting the same batch again puts the new files in the same folder and never overwrites existing ones.

Each file name uses the recording's original creation date, the subject abbreviation, lesson number, city abbreviation, and teacher abbreviation (e.g., `240625 CH 01 MN MM.mp3`), so the files stay organized. The full names are added as audio metadata.

## Fix the metadata of finished MP3s

If a finished MP3 has a wrong teacher, city, subject, lesson or date, you can correct it without converting the original recording again.

1. At the top of the app, choose **Fix metadata**.
2. Select the finished MP3 files. The app fills in the details it finds in them.
3. Correct what is wrong and fill in any empty fields. A field stays empty if the selected files have different values or the app can't read it. The teacher, city and subject you enter apply to all selected files, so only select files that share them.
4. Click **Update metadata**.

The app **replaces the selected files** and renames them if their details change. The audio is not re-encoded. The folder that contains the files keeps its name. If a file can't be updated, its original is kept and the app shows which file failed.

## Notes

- WAV and MP3 recordings are supported. (Malformed WAV files, such as those from Zoom with invalid headers, are automatically repaired).
- MP3 recordings are not re-encoded: their audio stays exactly as it is, only the name, metadata and cover image are replaced.
- You can upload up to 15 files at a time.
- Lesson numbers must be positive whole numbers and are automatically prepopulated sequentially starting from 1.
- Lesson numbers must be unique across all files in a single batch.
- If two output files would have the same name, the app adds a suffix so nothing gets overwritten.
