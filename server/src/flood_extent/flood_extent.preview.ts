import { writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const FONT: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  '_': ['00000', '00000', '00000', '00000', '00000', '00000', '11111'],
};

export function savePreview(
  idx: Float32Array,
  mask: Uint8Array,
  width: number,
  height: number,
  index: string,
  file: string,
): void {
  const step = Math.max(1, Math.ceil(Math.max(width, height) / 1500));
  const panelWidth = Math.max(180, Math.ceil(width / step));
  const panelHeight = Math.max(140, Math.ceil(height / step));
  const header = 14;
  const image = new PNG({ width: panelWidth, height: panelHeight + header, colorType: 6 });
  image.data.fill(255);
  const setPixel = (x: number, y: number, r: number, g: number, b: number) => {
    const offset = (y * image.width + x) * 4;
    image.data[offset] = r;
    image.data[offset + 1] = g;
    image.data[offset + 2] = b;
    image.data[offset + 3] = 255;
  };
  const label = (text: string, startX: number) => {
    for (let i = 0; i < text.length; i++) {
      const glyph = FONT[text[i]];
      if (!glyph) continue;
      glyph.forEach((row, y) => {
        for (let x = 0; x < row.length; x++) {
          if (row[x] === '1') setPixel(startX + i * 6 + x, y + 3, 0, 0, 0);
        }
      });
    }
  };
  label(index, 4);

  const scale = Math.min(panelWidth / width, panelHeight / height);
  const drawWidth = Math.max(1, Math.floor(width * scale));
  const drawHeight = Math.max(1, Math.floor(height * scale));
  const offsetX = Math.floor((panelWidth - drawWidth) / 2);
  const offsetY = Math.floor((panelHeight - drawHeight) / 2);
  for (let y = 0; y < drawHeight; y++) {
    for (let x = 0; x < drawWidth; x++) {
      const position = Math.floor(y * height / drawHeight) * width + Math.floor(x * width / drawWidth);
      const value = idx[position];
      if (Number.isFinite(value)) {
        const t = Math.max(0, Math.min(1, (value + 1) / 2));
        const r = Math.round(t < 0.5 ? 165 + 180 * t : 255 - 436 * (t - 0.5));
        const g = Math.round(t < 0.5 ? 500 * t : 250 - 268 * (t - 0.5));
        const b = Math.round(t < 0.5 ? 38 + 358 * t : 217 - 126 * (t - 0.5));
        if (mask[position]) {
          setPixel(offsetX + x, header + offsetY + y, 8, 81, 156);
        } else {
          setPixel(offsetX + x, header + offsetY + y, r, g, b);
        }
      }
    }
  }

  writeFileSync(file, PNG.sync.write(image));
}
