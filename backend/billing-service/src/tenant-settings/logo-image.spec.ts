import { crc32, deflateSync } from 'node:zlib';
import { isReadableOnWhite } from './document-look';
import { readLogo } from './logo-image';

const NOTHING: Buffer = Buffer.alloc(0);
const SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');

function chunk(name: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(name, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(body));

  return Buffer.concat([length, body, sum]);
}

function png({
  width = 32,
  height = 32,
  depth = 8,
  interlacing = 0,
  pixels = Buffer.alloc(height * (1 + width * 3)),
  extra = NOTHING,
} = {}): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([depth, 2, 0, 0, interlacing], 8);

  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', header),
    extra,
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const segment = (marker: number, data: Buffer): Buffer => {
  const head = Buffer.from([0xff, marker, 0, 0]);
  head.writeUInt16BE(data.length + 2, 2);
  return Buffer.concat([head, data]);
};

function jpeg({ components = 3, side = 32, extra = NOTHING } = {}) {
  const frame = Buffer.alloc(6 + components * 3);
  frame[0] = 8;
  frame.writeUInt16BE(side, 1);
  frame.writeUInt16BE(side, 3);
  frame[5] = components;

  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    extra,
    segment(0xc0, frame),
    segment(0xda, Buffer.alloc(10)),
    Buffer.from([1, 2, 0xff, 0, 3]),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function exif(orientation: number): Buffer {
  const tiff = Buffer.alloc(26);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8);
  tiff.writeUInt16BE(0x0112, 10);
  tiff.writeUInt16BE(3, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(orientation, 18);

  return segment(
    0xe1,
    Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]),
  );
}

describe('readLogo', () => {
  it('reads the size of a picture', () => {
    expect(readLogo(png({ width: 40, height: 20 }))).toMatchObject({
      contentType: 'image/png',
      width: 40,
      height: 20,
    });
    expect(readLogo(jpeg({ side: 48 }))).toMatchObject({
      contentType: 'image/jpeg',
      width: 48,
      height: 48,
    });
  });

  it('keeps the picture only', () => {
    const note = Buffer.from('Comment\0<script>secret</script>');
    const hidden = Buffer.from('PK<script>secret</script>');

    for (const file of [
      Buffer.concat([png({ extra: chunk('tEXt', note) }), hidden]),
      Buffer.concat([jpeg({ extra: segment(0xfe, note) }), hidden]),
    ]) {
      expect(readLogo(file).content.toString('latin1')).not.toContain('secret');
    }

    expect(readLogo(jpeg({ extra: exif(1) })).content).toEqual(jpeg());
    expect(readLogo(png()).content).toEqual(png());
  });

  it.each([
    ['an SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')],
    ['a GIF', Buffer.from('GIF89a')],
    ['an empty file', Buffer.alloc(0)],
  ])('refuses %s', (_, file) => {
    expect(() => readLogo(file)).toThrow('must be a PNG or JPEG');
  });

  it.each([
    ['only the start of a PNG', png().subarray(0, 60)],
    ['a changed PNG', Buffer.from(png().map((v, i) => (i === 45 ? v ^ 1 : v)))],
    ['fewer pixels than announced', png({ pixels: Buffer.alloc(10) })],
    ['a PNG that grows', png({ pixels: Buffer.alloc(50_000_000) })],
    ['only the start of a JPEG', jpeg().subarray(0, 40)],
    ['a JPEG without picture', Buffer.from('ffd8ffd9', 'hex')],
  ])('refuses %s', (_, file) => {
    expect(() => readLogo(file)).toThrow('damaged or incomplete');
  });

  it('refuses what a PDF would not show well', () => {
    expect(() => readLogo(png({ width: 2001 }))).toThrow('between 16 and 2000');
    expect(() => readLogo(jpeg({ side: 8 }))).toThrow('between 16 and 2000');
    expect(() => readLogo(png({ interlacing: 1 }))).toThrow('interlacing');
    expect(() => readLogo(png({ depth: 16 }))).toThrow('8 bits');
    expect(() => readLogo(jpeg({ components: 4 }))).toThrow('RGB');
    expect(() => readLogo(jpeg({ extra: exif(6) }))).toThrow('on its side');
  });
});

describe('isReadableOnWhite', () => {
  it('refuses the light colors', () => {
    expect(isReadableOnWhite('#000000')).toBe(true);
    expect(isReadableOnWhite('#1d4ed8')).toBe(true);
    expect(isReadableOnWhite('#767676')).toBe(true);
    expect(isReadableOnWhite('#777777')).toBe(false);
    expect(isReadableOnWhite('#facc15')).toBe(false);
  });
});
