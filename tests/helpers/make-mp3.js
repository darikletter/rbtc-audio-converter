import {
  Input,
  Output,
  BufferTarget,
  Conversion,
  BlobSource,
  Mp3OutputFormat,
  ALL_FORMATS,
} from "mediabunny";
import { registerMp3Encoder } from "@mediabunny/mp3-encoder";
import { makeWav } from "./make-wav.js";

/**
 * Builds an MP3 like the ones campuses send: a sine-wave Recording that
 * already carries its own (foreign) ID3 tags.
 *
 * @param {{seconds?: number}} [options]
 * @returns {Promise<Uint8Array>}
 */
export const makeMp3 = async ({ seconds = 1 } = {}) => {
  registerMp3Encoder();

  const output = new Output({
    format: new Mp3OutputFormat(),
    target: new BufferTarget(),
  });
  const conversion = await Conversion.init({
    input: new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(new Blob([makeWav({ seconds })])),
    }),
    output,
    tags: {
      title: "Campus Upload",
      artist: "Campus Recorder",
      comment: "recorded on campus",
    },
  });
  await conversion.execute();

  return new Uint8Array(output.target.buffer);
};
