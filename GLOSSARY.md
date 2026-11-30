# RBTC Audio Converter

Turns raw lesson recordings into consistently named and tagged MP3 files for the RBTC teaching archive.

## Language

**Recording**:
A WAV file of one lesson, usually exported from Zoom, possibly with junk bytes before its WAV header.
_Avoid_: Source file, input, WAV

**Batch**:
One or more Recordings converted together, sharing the same teacher, city and subject.
_Avoid_: Job, queue

**Lesson**:
The sequence number of a Recording within a subject; becomes the MP3 track number.
_Avoid_: Episode, part

**Title**:
The `YYMMDD SUBJECT LESSON CITY TEACHER` name given to each converted MP3, derived from the Recording's creation date.
_Avoid_: File name, label

**Conversion**:
The core flow of the app: a Batch of Recordings becomes correctly titled, tagged MP3s with the RBTC cover, saved to Downloads.
_Avoid_: Export, encoding
