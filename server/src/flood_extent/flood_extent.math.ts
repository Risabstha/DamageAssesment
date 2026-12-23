import { BadRequestException } from '@nestjs/common';

export function otsuThreshold(values: Float32Array, valid: Uint8Array): number {
  let min = Infinity;
  let max = -Infinity;
  let count = 0;
  for (let i = 0; i < values.length; i++) {
    if (!valid[i]) continue;
    if (count++ % 7 !== 0) continue;
    min = Math.min(min, values[i]);
    max = Math.max(max, values[i]);
  }
  if (!count) throw new BadRequestException('No valid pixels are available for automatic thresholding');
  if (min === max) return min;

  const bins = 256;
  const hist = new Float64Array(bins);
  let sampled = 0;
  for (let i = 0; i < values.length; i++) {
    if (!valid[i]) continue;
    if (sampled++ % 7 !== 0) continue;
    const bin = Math.min(bins - 1, Math.floor((values[i] - min) * bins / (max - min)));
    hist[bin]++;
  }
  const sampleCount = Math.ceil(count / 7);
  let sum = 0;
  for (let i = 0; i < bins; i++) sum += i * hist[i];
  let backgroundCount = 0;
  let backgroundSum = 0;
  let best = -1;
  let thresholdBin = 0;
  for (let i = 0; i < bins - 1; i++) {
    backgroundCount += hist[i];
    backgroundSum += i * hist[i];
    const foregroundCount = sampleCount - backgroundCount;
    if (!backgroundCount || !foregroundCount) continue;
    const difference = backgroundSum / backgroundCount - (sum - backgroundSum) / foregroundCount;
    const variance = backgroundCount * foregroundCount * difference * difference;
    if (variance > best) {
      best = variance;
      thresholdBin = i;
    }
  }
  return min + (thresholdBin + 0.5) * (max - min) / bins;
}

export function removeSmallFloodPatches(mask: Uint8Array, width: number, minPixels: number): void {
  if (minPixels <= 1) return;
  const queue = new Uint32Array(mask.length);
  for (let start = 0; start < mask.length; start++) {
    if (mask[start] !== 1) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    mask[start] = 2;
    const visit = (neighbor: number) => {
      if (mask[neighbor] === 1) {
        mask[neighbor] = 2;
        queue[tail++] = neighbor;
      }
    };
    while (head < tail) {
      const position = queue[head++];
      if (position % width !== 0) visit(position - 1);
      if (position % width !== width - 1) visit(position + 1);
      if (position >= width) visit(position - width);
      if (position + width < mask.length) visit(position + width);
    }
    // Keep retained pixels marked until every component has been visited.
    if (tail < minPixels) {
      for (let i = 0; i < tail; i++) mask[queue[i]] = 0;
    }
  }
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] === 2) mask[i] = 1;
  }
}
