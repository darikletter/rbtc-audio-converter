export const config = {
  ALBUM_ARTISTS: "RHEMA Bibel Training College",
  MINIMUM_PARALLEL_WORKERS: 2,
  MAX_FILE_COUNT: 15,
  RECORDING_EXTENSIONS: [".wav", ".mp3"],
  UNSUPPORTED_RECORDING_ERROR: "Only .wav and .mp3 files are allowed.",
};

/**
 * Checks whether a file name has one of the supported Recording extensions.
 *
 * @param {string} fileName - File name or path of the Recording.
 * @returns {boolean} True when the extension is supported (case-insensitive).
 */
export const isSupportedRecording = (fileName) => {
  const lowerName = String(fileName || "").toLowerCase();
  return config.RECORDING_EXTENSIONS.some((extension) =>
    lowerName.endsWith(extension),
  );
};
