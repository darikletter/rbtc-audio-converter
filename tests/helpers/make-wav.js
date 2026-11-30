/**
 * Builds a mono 16-bit PCM sine-wave WAV, optionally preceded by junk bytes
 * like the ones Zoom writes in front of the RIFF header.
 *
 * @param {{seconds?: number, prefixBytes?: number}} [options]
 * @returns {Uint8Array}
 */
export const makeWav = ({ seconds = 1, prefixBytes = 0 } = {}) => {
  const sampleRate = 8000;
  const samples = sampleRate * seconds;
  const wav = new ArrayBuffer(44 + samples * 2);
  const view = new DataView(wav);
  const text = (offset, value) =>
    [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));

  text(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i += 1) {
    view.setInt16(44 + i * 2, Math.sin(i / 5) * 8000, true);
  }

  const bytes = new Uint8Array(prefixBytes + wav.byteLength);
  bytes.fill(0xff, 0, prefixBytes);
  bytes.set(new Uint8Array(wav), prefixBytes);
  return bytes;
};
