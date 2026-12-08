import type { NormBBox, Rect } from '../../shared/format'

export type SegmentOptions = {
  /** 0..1 luminance below which a pixel counts as ink. */
  darkness: number
  /** Column gap (fraction of page width) that separates two words. */
  wordGap: number
  /** Runs narrower than this (fraction of page width) are noise. */
  minWordWidth: number
  /** Bands closer than this fraction of the median line height are merged. */
  lineGap: number
}

export const DEFAULT_SEGMENT: SegmentOptions = {
  darkness: 0.6,
  wordGap: 0.0025,
  minWordWidth: 0.003,
  lineGap: 0.2,
}

export type SegmentedWord = {
  id: number
  box: NormBBox
  line: number
}

export type Ornament = { box: NormBBox; line: number; centerX: number }

export type SegmentedPage = {
  words: SegmentedWord[]
  lines: NormBBox[]
  ornaments: Ornament[]
  /** Ayat found by cutting the word stream at each ornament. */
  groups: NormBBox[][]
}

const MAX_WIDTH = 1600

type Band = { top: number; bottom: number }

export async function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = src
  await img.decode()
  return img
}

/** Ink projection + ornament-ring detection over the page image, limited to `frame`. */
export function segmentPage(
  img: HTMLImageElement,
  frame: Rect,
  options: SegmentOptions = DEFAULT_SEGMENT
): SegmentedPage {
  const scale = Math.min(1, MAX_WIDTH / img.naturalWidth)
  const w = Math.max(1, Math.round(img.naturalWidth * scale))
  const h = Math.max(1, Math.round(img.naturalHeight * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('Canvas is not available.')
  ctx.drawImage(img, 0, 0, w, h)
  const { data } = ctx.getImageData(0, 0, w, h)

  const x0 = Math.max(0, Math.floor(frame.left * w))
  const x1 = Math.min(w, Math.ceil(frame.right * w))
  const y0 = Math.max(0, Math.floor(frame.top * h))
  const y1 = Math.min(h, Math.ceil(frame.bottom * h))
  const frameW = Math.max(1, x1 - x0)

  const pixels = (x: number, y: number) => {
    const i = (y * w + x) * 4
    const r = data[i] / 255
    const g = data[i + 1] / 255
    const b = data[i + 2] / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
    return { lum, sat: max === 0 ? 0 : (max - min) / max, v: max }
  }

  const dark = (x: number, y: number) => pixels(x, y).lum < options.darkness

  // Drop continuous borders so only text strokes and medallions remain.
  const colDark = new Uint32Array(x1 - x0)
  const rowDark = new Uint32Array(y1 - y0)
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (!dark(x, y)) continue
      colDark[x - x0]++
      rowDark[y - y0]++
    }
  }
  const borderCol = new Uint8Array(x1 - x0)
  const borderRow = new Uint8Array(y1 - y0)
  for (let i = 0; i < colDark.length; i++) if (colDark[i] > (y1 - y0) * 0.6) borderCol[i] = 1
  for (let i = 0; i < rowDark.length; i++) if (rowDark[i] > frameW * 0.6) borderRow[i] = 1
  const ink = (x: number, y: number) => dark(x, y) && !borderCol[x - x0] && !borderRow[y - y0]

  const rowCounts = new Float32Array(y1 - y0)
  for (let y = y0; y < y1; y++) {
    let n = 0
    for (let x = x0; x < x1; x++) if (ink(x, y)) n++
    rowCounts[y - y0] = n
  }

  const bands: Band[] = []
  const bandMinInk = Math.max(2, Math.round(frameW * 0.008))
  let start = -1
  for (let y = y0; y <= y1; y++) {
    const has = y < y1 && rowCounts[y - y0] >= bandMinInk
    if (has && start < 0) start = y
    if (!has && start >= 0) {
      bands.push({ top: start, bottom: y - 1 })
      start = -1
    }
  }
  if (bands.length === 0) return { words: [], lines: [], ornaments: [], groups: [] }

  const heights = bands.map((b) => b.bottom - b.top + 1).sort((a, b) => a - b)
  const median = heights[Math.floor(heights.length / 2)]
  const mergeGap = Math.max(2, median * options.lineGap)
  const merged: Band[] = []
  for (const band of bands) {
    const last = merged[merged.length - 1]
    if (last && band.top - last.bottom <= mergeGap) last.bottom = band.bottom
    else merged.push({ ...band })
  }
  const minBand = Math.max(3, median * 0.45)
  const lines = merged.filter((b) => b.bottom - b.top + 1 >= minBand)

  const gapPx = Math.max(1, frameW * options.wordGap)
  const minRun = Math.max(2, frameW * options.minWordWidth)

  const words: SegmentedWord[] = []
  for (const [lineIndex, band] of lines.entries()) {
    const cols = new Uint16Array(x1 - x0)
    for (let x = x0; x < x1; x++) {
      let n = 0
      for (let y = band.top; y <= band.bottom; y++) if (ink(x, y)) n++
      cols[x - x0] = n
    }

    const runs: Array<{ left: number; right: number }> = []
    let runStart = -1
    let gap = 0
    for (let x = x0; x <= x1; x++) {
      const has = x < x1 && cols[x - x0] >= 1
      if (has) {
        if (runStart < 0) runStart = x
        gap = 0
      } else if (runStart >= 0) {
        gap++
        if (gap > gapPx || x === x1) {
          const end = x - gap
          if (end - runStart + 1 >= minRun) runs.push({ left: runStart, right: end })
          runStart = -1
          gap = 0
        }
      }
    }

    const lineWords: SegmentedWord[] = []
    for (const run of runs) {
      let top = band.bottom
      let bottom = band.top
      for (let y = band.top; y <= band.bottom; y++) {
        let n = 0
        for (let x = run.left; x <= run.right; x++) if (ink(x, y)) n++
        if (n > 0) {
          if (y < top) top = y
          if (y > bottom) bottom = y
        }
      }
      lineWords.push({
        id: -1,
        box: {
          top: top / h,
          left: run.left / w,
          bottom: (bottom + 1) / h,
          right: (run.right + 1) / w,
        },
        line: lineIndex,
      })
    }

    // Arabic reads right to left.
    lineWords.sort((a, b) => b.box.left - a.box.left)
    words.push(...lineWords)
  }

  words.forEach((word, i) => {
    word.id = i
  })

  const ornaments = detectOrnaments(data, w, h, { x0, x1, y0, y1 }, lines, median)

  const groups: NormBBox[][] = []
  for (let i = 0; i <= ornaments.length; i++) groups.push([])
  for (const word of words) {
    const cx = (word.box.left + word.box.right) / 2
    let index = 0
    for (const ornament of ornaments) {
      const before =
        ornament.line < word.line ||
        (ornament.line === word.line && ornament.centerX > cx)
      if (before) index++
    }
    groups[index].push(word.box)
  }

  return {
    words,
    lines: lines.map((b) => ({
      top: b.top / h,
      left: frame.left,
      bottom: (b.bottom + 1) / h,
      right: frame.right,
    })),
    ornaments,
    groups: groups.filter((g) => g.length > 0),
  }
}

/** Ayah-number medallions: saturated rings with a light centre. */
function detectOrnaments(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  area: { x0: number; x1: number; y0: number; y1: number },
  lines: Band[],
  medianLine: number
): Ornament[] {
  const { x0, x1, y0, y1 } = area
  const saturated = (x: number, y: number) => {
    const i = (y * w + x) * 4
    const r = data[i] / 255
    const g = data[i + 1] / 255
    const b = data[i + 2] / 255
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const sat = max === 0 ? 0 : (max - min) / max
    return sat >= 0.35 && max >= 0.3
  }

  const seen = new Uint8Array(w * h)
  const found: Ornament[] = []
  const minSize = Math.max(24, medianLine * 0.15)
  const maxSize = Math.max(minSize + 1, medianLine * 1.6)

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (seen[y * w + x] || !saturated(x, y)) continue
      const stack: Array<[number, number]> = [[x, y]]
      seen[y * w + x] = 1
      let minX = x
      let maxX = x
      let minY = y
      let maxY = y
      let count = 0
      while (stack.length > 0) {
        const [cx, cy] = stack.pop() as [number, number]
        count++
        if (cx < minX) minX = cx
        if (cx > maxX) maxX = cx
        if (cy < minY) minY = cy
        if (cy > maxY) maxY = cy
        for (const [nx, ny] of [
          [cx + 1, cy],
          [cx - 1, cy],
          [cx, cy + 1],
          [cx, cy - 1],
        ] as Array<[number, number]>) {
          if (nx < x0 || nx >= x1 || ny < y0 || ny >= y1) continue
          const key = ny * w + nx
          if (seen[key] || !saturated(nx, ny)) continue
          seen[key] = 1
          stack.push([nx, ny])
        }
      }

      const bw = maxX - minX + 1
      const bh = maxY - minY + 1
      const ratio = bw / bh
      if (bw < minSize || bh < minSize || bw > maxSize || bh > maxSize) continue
      if (ratio < 0.65 || ratio > 1.55) continue
      if (count < bw * bh * 0.12) continue

      // Medallions are rings: the centre is light, not saturated.
      const ccx = Math.round((minX + maxX) / 2)
      const ccy = Math.round((minY + maxY) / 2)
      if (saturated(ccx, ccy)) continue

      let line = lines.findIndex((b) => ccy >= b.top && ccy <= b.bottom)
      if (line < 0) line = lines.findIndex((b) => Math.abs((b.top + b.bottom) / 2 - ccy) <= medianLine)

      found.push({
        box: { top: minY / h, left: minX / w, bottom: (maxY + 1) / h, right: (maxX + 1) / w },
        line: Math.max(0, line),
        centerX: ccx / w,
      })
    }
  }

  return found
}

/** Words whose centre falls inside `box`. */
export function wordsInBox(words: SegmentedWord[], box: NormBBox): NormBBox[] {
  const cx = (b: NormBBox) => (b.left + b.right) / 2
  const cy = (b: NormBBox) => (b.top + b.bottom) / 2
  return words
    .filter((w) => cx(w.box) >= box.left && cx(w.box) <= box.right && cy(w.box) >= box.top && cy(w.box) <= box.bottom)
    .map((w) => w.box)
}

/** Ids of the words whose centre falls inside `box`. */
export function wordIdsInBox(words: SegmentedWord[], box: NormBBox): number[] {
  const cx = (b: NormBBox) => (b.left + b.right) / 2
  const cy = (b: NormBBox) => (b.top + b.bottom) / 2
  return words
    .filter((w) => cx(w.box) >= box.left && cx(w.box) <= box.right && cy(w.box) >= box.top && cy(w.box) <= box.bottom)
    .map((w) => w.id)
}
