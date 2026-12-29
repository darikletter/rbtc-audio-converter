# RBTC Audio Converter

Turns raw lesson recordings into consistently named and tagged MP3 files for the RBTC teaching archive.

## Language

**Recording**:
An audio file (WAV or MP3) of one lesson. WAV Recordings usually come from Zoom and may have junk bytes before their WAV header; MP3 Recordings come from campuses that only work in MP3 or from substitute recordings.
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

**Batch Folder**:
The folder in Downloads that holds one Batch's converted MP3s, named `YYMMDD SUBJECT CITY TEACHER` after the Batch's earliest Recording. Converting the same Batch again adds to the same Batch Folder.
_Avoid_: Subfolder, session folder, export folder

**Conversion**:
The core flow of the app: a Batch of Recordings becomes correctly titled, tagged MP3s with the RBTC cover, saved to the Batch's Batch Folder.
_Avoid_: Export, encoding

**Metadata Fix**:
Correcting the teacher, city, subject, Lesson or date of finished MP3s without a Conversion. Each selected MP3 is replaced in its own folder by a version with new tags, RBTC cover and Title; its audio is not re-encoded.
_Avoid_: Retagging, metadata conversion, edit
