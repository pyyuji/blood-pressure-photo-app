import type { LabeledCandidate, PhotoAnalysisResult } from '../types/record';
import { assignReadingsFromCandidates, isValidReadingCandidate } from './photoAnalyzer';

export interface RawImageData {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

interface ComponentBox {
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
}

// 7セグメント標準パターン (bit: a=6, b=5, c=4, d=3, e=2, f=1, g=0)
const DIGIT_MASKS: Array<{ digit: number; mask: number }> = [
  { digit: 0, mask: 0b1111110 },
  { digit: 1, mask: 0b0110000 },
  { digit: 2, mask: 0b1101101 },
  { digit: 3, mask: 0b1111001 },
  { digit: 4, mask: 0b0110011 },
  { digit: 5, mask: 0b1011011 },
  { digit: 6, mask: 0b1011111 },
  { digit: 7, mask: 0b1110000 },
  { digit: 7, mask: 0b1110010 },
  { digit: 8, mask: 0b1111111 },
  { digit: 9, mask: 0b1111011 },
  { digit: 9, mask: 0b1110011 },
];

function popcount(n: number): number {
  let c = 0;
  let v = n;
  while (v > 0) {
    c += v & 1;
    v >>= 1;
  }
  return c;
}

/**
 * 積分画像を使った局所適応二値化（影や照明ムラ対策）
 */
function binarizeAdaptive(
  gray: Float32Array,
  width: number,
  height: number,
  radius: number,
  offset: number,
): Uint8Array {
  const w1 = width + 1;
  const integral = new Float64Array(w1 * (height + 1));

  for (let y = 0; y < height; y++) {
    let rowSum = 0;
    const rowOff = y * width;
    const intRow = (y + 1) * w1;
    const intPrev = y * w1;
    for (let x = 0; x < width; x++) {
      rowSum += gray[rowOff + x];
      integral[intRow + x + 1] = integral[intPrev + x + 1] + rowSum;
    }
  }

  const binary = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - radius);
    const y1 = Math.min(height - 1, y + radius);
    const r0 = y0 * w1;
    const r1 = (y1 + 1) * w1;
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - radius);
      const x1 = Math.min(width - 1, x + radius);
      const area = (x1 - x0 + 1) * (y1 - y0 + 1);
      const sum =
        integral[r1 + x1 + 1] -
        integral[r0 + x1 + 1] -
        integral[r1 + x0] +
        integral[r0 + x0];
      const mean = sum / area;
      if (gray[y * width + x] < mean - offset) {
        binary[y * width + x] = 1;
      }
    }
  }
  return binary;
}

/**
 * 8連結成分を抽出し、バウンディングボックスを返す
 */
function findComponents(
  binary: Uint8Array,
  width: number,
  height: number,
): ComponentBox[] {
  const visited = new Uint8Array(width * height);
  const boxes: ComponentBox[] = [];
  const queue = new Int32Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const start = y * width + x;
      if (binary[start] === 0 || visited[start] === 1) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let area = 0;

      while (head < tail) {
        const idx = queue[head++];
        const cy = Math.floor(idx / width);
        const cx = idx - cy * width;
        area++;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = ny * width + nx;
            if (binary[nIdx] === 1 && visited[nIdx] === 0) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
        }
      }

      boxes.push({
        x: minX,
        y: minY,
        w: maxX - minX + 1,
        h: maxY - minY + 1,
        area,
      });
    }
  }
  return boxes;
}

/**
 * 同じ行内のセグメント部品をX区間の重なり・近接で1桁のボックスへ統合する
 */
function groupRowIntoDigits(
  rowBoxes: ComponentBox[],
  maxDigitWidth: number,
): ComponentBox[] {
  const sorted = [...rowBoxes].sort((a, b) => a.x - b.x);
  const digits: ComponentBox[] = [];

  for (const b of sorted) {
    const last = digits[digits.length - 1];
    if (last) {
      const gap = b.x - (last.x + last.w);
      const mergedX = Math.min(last.x, b.x);
      const mergedX2 = Math.max(last.x + last.w, b.x + b.w);
      if (gap <= 2 && mergedX2 - mergedX <= maxDigitWidth) {
        const mergedY = Math.min(last.y, b.y);
        const mergedY2 = Math.max(last.y + last.h, b.y + b.h);
        last.x = mergedX;
        last.y = mergedY;
        last.w = mergedX2 - mergedX;
        last.h = mergedY2 - mergedY;
        last.area += b.area;
        continue;
      }
    }
    digits.push({ ...b });
  }
  return digits;
}

function regionDensity(
  binary: Uint8Array,
  imgWidth: number,
  box: ComponentBox,
  rx0: number,
  ry0: number,
  rx1: number,
  ry1: number,
): number {
  const x0 = box.x + Math.floor(box.w * rx0);
  const x1 = box.x + Math.ceil(box.w * rx1);
  const y0 = box.y + Math.floor(box.h * ry0);
  const y1 = box.y + Math.ceil(box.h * ry1);

  let count = 0;
  let total = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      total++;
      if (binary[y * imgWidth + x] === 1) count++;
    }
  }
  return total > 0 ? count / total : 0;
}

function classifySevenSegmentBox(
  binary: Uint8Array,
  imgWidth: number,
  box: ComponentBox,
): number | null {
  const aspect = box.w / box.h;
  if (aspect >= 0.12 && aspect < 0.36) {
    return 1;
  }
  if (aspect < 0.12 || aspect > 0.9) {
    return null;
  }

  const segs = [
    regionDensity(binary, imgWidth, box, 0.25, 0.0, 0.78, 0.18), // a
    regionDensity(binary, imgWidth, box, 0.65, 0.12, 1.0, 0.46), // b
    regionDensity(binary, imgWidth, box, 0.60, 0.54, 1.0, 0.88), // c (斜体考慮)
    regionDensity(binary, imgWidth, box, 0.22, 0.82, 0.75, 1.0), // d
    regionDensity(binary, imgWidth, box, 0.0, 0.54, 0.28, 0.88), // e
    regionDensity(binary, imgWidth, box, 0.05, 0.12, 0.35, 0.46), // f (斜体考慮)
    regionDensity(binary, imgWidth, box, 0.25, 0.42, 0.75, 0.58), // g
  ];

  const threshold = 0.25;
  let mask = 0;
  for (let i = 0; i < 7; i++) {
    if (segs[i] >= threshold) {
      mask |= 1 << (6 - i);
    }
  }

  let bestDigit: number | null = null;
  let bestDist = 99;
  for (const entry of DIGIT_MASKS) {
    const dist = popcount(mask ^ entry.mask);
    if (dist < bestDist) {
      bestDist = dist;
      bestDigit = entry.digit;
    }
  }

  return bestDist <= 1 ? bestDigit : null;
}

export function recognizeSevenSegmentFromImageData(
  imageData: RawImageData,
): PhotoAnalysisResult {
  const { width, height, data } = imageData;
  if (width < 40 || height < 40) {
    return {
      method: 'seven-segment',
      note: '画像サイズが小さいため読み取れませんでした。手入力してください。',
    };
  }

  const gray = new Float32Array(width * height);
  for (let i = 0; i < width * height; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
  }

  const radius = Math.max(10, Math.round(Math.min(width, height) * 0.04));
  const binary = binarizeAdaptive(gray, width, height, radius, 9);
  const rawBoxes = findComponents(binary, width, height);

  // 中央液晶領域内の7セグ部品（横棒・縦棒・結合済み数字）を抽出
  const parts = rawBoxes.filter((b) => {
    const cx = (b.x + b.w / 2) / width;
    const cy = (b.y + b.h / 2) / height;
    return (
      cx >= 0.34 &&
      cx <= 0.7 &&
      cy >= 0.16 &&
      cy <= 0.74 &&
      b.area >= 20 &&
      b.w <= width * 0.2 &&
      b.h <= height * 0.2
    );
  });

  if (parts.length === 0) {
    return {
      method: 'seven-segment',
      note: '7セグ表示を検出できませんでした。写真を見ながら手入力してください。',
    };
  }

  // Y区間の近接で行に分割
  const sortedByY = [...parts].sort((a, b) => a.y - b.y);
  const rows: ComponentBox[][] = [];
  let rowMaxY = -1;
  const maxRowGap = Math.max(6, Math.round(height * 0.015));

  for (const box of sortedByY) {
    if (rows.length > 0 && box.y <= rowMaxY + maxRowGap) {
      rows[rows.length - 1].push(box);
      rowMaxY = Math.max(rowMaxY, box.y + box.h);
    } else {
      rows.push([box]);
      rowMaxY = box.y + box.h;
    }
  }

  const validRows = rows.filter((row) => {
    const minY = Math.min(...row.map((b) => b.y));
    const maxY = Math.max(...row.map((b) => b.y + b.h));
    return maxY - minY >= height * 0.06;
  });

  const labeledCandidates: LabeledCandidate[] = [];
  const maxDigitWidth = Math.round(width * 0.13);

  validRows.forEach((row, rowIndex) => {
    const minY = Math.min(...row.map((b) => b.y));
    const maxY = Math.max(...row.map((b) => b.y + b.h));
    const digitBoxes = groupRowIntoDigits(row, maxDigitWidth).filter(
      (d) => d.h >= (maxY - minY) * 0.45 && d.w >= 6,
    );

    if (digitBoxes.length < 2 || digitBoxes.length > 3) return;

    const digits: number[] = [];
    for (const box of digitBoxes) {
      // 行の上下端に揃えて一部欠けを補う
      const alignedBox: ComponentBox = {
        ...box,
        y: minY,
        h: maxY - minY,
      };
      const d = classifySevenSegmentBox(binary, width, alignedBox);
      if (d === null) return;
      digits.push(d);
    }

    const value = Number(digits.join(''));
    if (isValidReadingCandidate(value)) {
      labeledCandidates.push({ value, rowIndex });
    }
  });

  const assigned = assignReadingsFromCandidates(labeledCandidates);
  const foundCount = [
    assigned.systolic,
    assigned.diastolic,
    assigned.pulse,
  ].filter((v) => v !== undefined).length;

  if (foundCount === 0) {
    return {
      method: 'seven-segment',
      note: '7セグ表示を正確に読み取れませんでした。写真を見ながら手入力してください。',
    };
  }

  return {
    ...assigned,
    method: 'seven-segment',
    confidence: foundCount / 3,
    note:
      foundCount === 3
        ? 'ローカル7セグ判定で候補を読み取りました。写真と見比べて確認・修正してください。'
        : `ローカル7セグ判定で一部（${foundCount}/3項目）を読み取りました。残りを手入力し、全体を確認してください。`,
  };
}
