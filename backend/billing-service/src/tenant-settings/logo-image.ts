import { crc32, inflateSync } from 'node:zlib';
import { BadRequestException } from '@nestjs/common';

export const MAX_LOGO_BYTES = 512 * 1024;
const MIN_SIDE = 16;
const MAX_SIDE = 2000;

export type LogoImage = {
  content: Buffer;
  contentType: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
};

type Size = { width: number; height: number };

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
// The others hold texts, dates and places, and are not needed to draw it.
const PNG_CHUNKS = ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'];
/** Values of a pixel, for each color type of a PNG. */
const PNG_CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/**
 * Reads a file that somebody sent, whatever its name and its announced type
 * say, and writes it again with its picture only: a comment, the place of a
 * photo, or another file hidden after it are gone.
 */
export function readLogo(file: Buffer): LogoImage {
  if (file.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return read(file, 'image/png', cleanPng);
  }

  if (file.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) {
    return read(file, 'image/jpeg', cleanJpeg);
  }

  throw new BadRequestException('The logo must be a PNG or JPEG picture');
}

function read(
  file: Buffer,
  contentType: LogoImage['contentType'],
  clean: (file: Buffer) => Size & { content: Buffer },
): LogoImage {
  try {
    return { contentType, ...clean(file) };
  } catch (error) {
    if (error instanceof BadRequestException) {
      throw error;
    }

    throw new BadRequestException('This picture is damaged or incomplete');
  }
}

function assertSize({ width, height }: Size): void {
  if ([width, height].some((side) => side < MIN_SIDE || side > MAX_SIDE)) {
    throw new BadRequestException(
      `Each side of the logo must have between ${MIN_SIDE} and ${MAX_SIDE} pixels`,
    );
  }
}

function assertIs(condition: boolean): asserts condition {
  if (!condition) {
    throw new Error('Unexpected content');
  }
}

function cleanPng(file: Buffer) {
  const kept: Buffer[] = [PNG_SIGNATURE];
  const pixels: Buffer[] = [];
  const names: string[] = [];
  let size: (Size & { bytes: number }) | undefined;

  for (let start = 8; names.at(-1) !== 'IEND';) {
    const length = file.readUInt32BE(start);
    const end = start + 12 + length;
    assertIs(end <= file.length);
    const name = file.toString('latin1', start + 4, start + 8);
    const data = file.subarray(start + 8, end - 4);
    assertIs(
      crc32(file.subarray(start + 4, end - 4)) === file.readUInt32BE(end - 4),
    );
    assertIs((names.length === 0) === (name === 'IHDR'));

    if (name === 'IHDR') {
      size = readPngHeader(data);
    } else if (name === 'IDAT') {
      pixels.push(data);
    }

    if (PNG_CHUNKS.includes(name)) {
      kept.push(file.subarray(start, end));
    }

    names.push(name);
    start = end;
  }

  assertIs(size !== undefined);
  // Refuses a small file that would become a huge one in memory.
  const { length } = inflateSync(Buffer.concat(pixels), {
    maxOutputLength: size.bytes + 1,
  });
  assertIs(length === size.bytes);

  return {
    content: Buffer.concat(kept),
    width: size.width,
    height: size.height,
  };
}

function readPngHeader(header: Buffer): Size & { bytes: number } {
  const width = header.readUInt32BE(0);
  const height = header.readUInt32BE(4);
  const [depth, colorType, , , interlacing] = header.subarray(8, 13);
  assertSize({ width, height });
  const channels = PNG_CHANNELS[colorType];
  assertIs(channels !== undefined);

  // The library that writes the PDF does not draw the others.
  if (interlacing !== 0 || depth !== 8) {
    throw new BadRequestException(
      'Save this PNG with 8 bits per channel and without interlacing, or as a JPEG',
    );
  }

  // Each row starts with one more byte, its filter.
  return { width, height, bytes: height * (1 + width * channels) };
}

function cleanJpeg(file: Buffer) {
  const kept: Buffer[] = [file.subarray(0, 2)];
  let size: Size | undefined;
  let hasPicture = false;
  let start = 2;

  for (;;) {
    assertIs(file[start] === 0xff);
    const marker = file[start + 1];

    if (marker === 0xff) {
      start += 1;
      continue;
    }

    if (marker === 0xd9) {
      break;
    }

    const segment = file.subarray(
      start,
      start + 2 + file.readUInt16BE(start + 2),
    );
    assertIs(segment.length >= 4 && start + segment.length < file.length);
    start += segment.length;

    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    ) {
      assertIs(size === undefined);
      size = readJpegFrame(marker, segment);
    }

    if (marker === 0xe1) {
      assertUpright(segment);
    }

    // Among the data of the applications, only what the colors depend on.
    if (![...range(0xe1, 0xed), 0xef, 0xfe].includes(marker)) {
      kept.push(segment);
    }

    if (marker === 0xda) {
      assertIs(size !== undefined);
      const end = endOfScan(file, start);
      kept.push(file.subarray(start, end));
      hasPicture ||= end - start > 1;
      start = end;
    }
  }

  assertIs(size !== undefined && hasPicture);
  kept.push(Buffer.from([0xff, 0xd9]));

  return { content: Buffer.concat(kept), ...size };
}

function readJpegFrame(marker: number, segment: Buffer): Size {
  const size = {
    height: segment.readUInt16BE(5),
    width: segment.readUInt16BE(7),
  };

  // Usual pictures only: a browser and a PDF reader both draw them.
  if (marker > 0xc2 || segment[4] !== 8 || ![1, 3].includes(segment[9])) {
    throw new BadRequestException(
      'Save this JPEG in RGB or in gray, with 8 bits per channel',
    );
  }

  assertSize(size);

  return size;
}

/** The compressed data, up to the next marker. */
function endOfScan(file: Buffer, start: number): number {
  for (let index = start; index < file.length - 1; index += 1) {
    const next = file[index + 1];

    if (file[index] === 0xff && next !== 0 && !(next >= 0xd0 && next <= 0xd7)) {
      return index;
    }
  }

  throw new Error('Unexpected content');
}

/** A photo can be stored on its side, with a tag that is not kept here. */
function assertUpright(segment: Buffer): void {
  if (segment.toString('latin1', 4, 10) !== 'Exif\0\0') {
    return;
  }

  const tiff = segment.subarray(10);
  const isLittle = tiff.toString('latin1', 0, 2) === 'II';
  const short = (at: number) =>
    isLittle ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at);
  const directory = isLittle ? tiff.readUInt32LE(4) : tiff.readUInt32BE(4);

  for (let entry = 0; entry < short(directory); entry += 1) {
    const at = directory + 2 + entry * 12;

    if (short(at) === 0x0112 && short(at + 8) > 1) {
      throw new BadRequestException(
        'This picture is stored on its side: save it upright, then send it again',
      );
    }
  }
}

function range(from: number, to: number): number[] {
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}
