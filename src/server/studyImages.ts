import type { UnifiedChatMessage } from './aiProviders';

export const MAX_STUDY_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_STUDY_IMAGE_TOTAL_BYTES = 20 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let crc = n;
  for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  return crc >>> 0;
});
function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255];
  return (crc ^ 0xffffffff) >>> 0;
}
function validDimensions(width: number, height: number): boolean {
  return width > 0 && height > 0 && width * height <= MAX_PIXELS;
}

/** Accept only inline raster images. No URL fetching or SVG processing. */
export function validateStudyImage(url: unknown): { bytes: number; error?: string } {
  if (typeof url !== 'string') return { bytes: 0, error: 'Image data is required.' };
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(url);
  if (!match || match[2].length > Math.ceil(MAX_STUDY_IMAGE_BYTES / 3) * 4) return { bytes: 0, error: 'Use a PNG, JPEG or WEBP image under 10 MB.' };
  const data = Buffer.from(match[2], 'base64');
  if (!data.length || data.length > MAX_STUDY_IMAGE_BYTES || data.toString('base64') !== match[2]) return { bytes: 0, error: 'Image encoding is invalid or exceeds 10 MB.' };
  let valid = false;
  if (match[1] === 'image/png' && data.length >= 33 && data.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && data.toString('ascii', 12, 16) === 'IHDR' && data.readUInt32BE(8) === 13 && validDimensions(data.readUInt32BE(16), data.readUInt32BE(20))) {
    let offset = 8;
    let hasData = false;
    while (offset + 12 <= data.length) {
      const size = data.readUInt32BE(offset);
      if (size > data.length - offset - 12) break;
      const type = data.toString('ascii', offset + 4, offset + 8);
      if (crc32(data.subarray(offset + 4, offset + 8 + size)) !== data.readUInt32BE(offset + 8 + size)) break;
      if (type === 'IDAT') hasData = true;
      offset += size + 12;
      if (type === 'IEND') { valid = hasData && size === 0 && offset === data.length; break; }
    }
  } else if (match[1] === 'image/jpeg' && data.length >= 4 && data[0] === 0xff && data[1] === 0xd8 && data[data.length - 2] === 0xff && data[data.length - 1] === 0xd9) {
    let offset = 2;
    while (offset + 4 <= data.length && data[offset] === 0xff) {
      const marker = data[offset + 1];
      const size = data.readUInt16BE(offset + 2);
      if (size < 2 || offset + 2 + size > data.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3].includes(marker) && size >= 8) {
        valid = validDimensions(data.readUInt16BE(offset + 7), data.readUInt16BE(offset + 5));
        break;
      }
      if (marker === 0xda) break;
      offset += size + 2;
    }
  } else if (match[1] === 'image/webp') {
    valid = data.length >= 20 && data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP' && data.readUInt32LE(4) + 8 === data.length && ['VP8 ', 'VP8L', 'VP8X'].includes(data.toString('ascii', 12, 16));
    if (valid) {
      const kind = data.toString('ascii', 12, 16);
      if (kind === 'VP8X' && data.length >= 30) valid = validDimensions(1 + data.readUIntLE(24, 3), 1 + data.readUIntLE(27, 3));
      else if (kind === 'VP8L' && data.length >= 25 && data[20] === 0x2f) {
        const bits = data.readUInt32LE(21);
        valid = validDimensions(1 + (bits & 0x3fff), 1 + ((bits >>> 14) & 0x3fff));
      } else if (kind === 'VP8 ' && data.length >= 30 && data.subarray(23, 26).equals(Buffer.from([0x9d, 0x01, 0x2a]))) {
        valid = validDimensions(data.readUInt16LE(26) & 0x3fff, data.readUInt16LE(28) & 0x3fff);
      } else valid = false;
    }
  }
  return valid ? { bytes: data.length } : { bytes: 0, error: 'Image is corrupted or its contents do not match its type. Export it again and retry.' };
}

export function validateChatImages(messages: UnifiedChatMessage[]): string | null {
  let count = 0;
  let bytes = 0;
  for (const message of messages) {
    if (!message || !['system', 'user', 'assistant'].includes(message.role) || (typeof message.content !== 'string' && !Array.isArray(message.content))) return 'Invalid chat message.';
    if (!Array.isArray(message.content)) continue;
    for (const part of message.content) {
      if (!part || !['text', 'image_url', 'file'].includes(part.type)) return 'Invalid chat content.';
      if (part.type === 'file') return 'Use the document attachment workflow for files.';
      if (part.type !== 'image_url') continue;
      if (message.role !== 'user') return 'Images must be attached to a user message.';
      const result = validateStudyImage(part.image_url?.url);
      if (result.error) return result.error;
      count++;
      bytes += result.bytes;
    }
  }
  return count > 5 || bytes > MAX_STUDY_IMAGE_TOTAL_BYTES ? 'Attach up to 5 images totaling 20 MB per request.' : null;
}
