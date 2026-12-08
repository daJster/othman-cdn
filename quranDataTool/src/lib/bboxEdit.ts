import {
  boxesOverlap,
  overlapPairs,
  pageBoxes,
  type AyahEntry,
  type Canonical,
  type NormBBox,
  type PageRule,
  type PageRules,
  type Rect,
} from '../../shared/format'

export const MIN_BOX_SIZE = 0.005

export type Selection = {
  surah: string
  ayah: string
  index: number
}

export const round3 = (value: number) => Math.round(value * 1000) / 1000

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value))

export function normalizeBox(box: NormBBox): NormBBox {
  return {
    top: round3(clamp(box.top, 0, 1)),
    left: round3(clamp(box.left, 0, 1)),
    bottom: round3(clamp(box.bottom, 0, 1)),
    right: round3(clamp(box.right, 0, 1)),
  }
}

function withEntry(
  c: Canonical,
  surah: string,
  ayah: string,
  update: (entry: AyahEntry) => AyahEntry | null
): Canonical {
  const data = c.surahs[surah]
  const entry = data?.ayat[ayah]
  if (!data || !entry) return c

  const next = update(entry)
  const ayat = { ...data.ayat }
  if (next) ayat[ayah] = next
  else delete ayat[ayah]

  return { ...c, surahs: { ...c.surahs, [surah]: { ...data, ayat } } }
}

export function setBox(
  c: Canonical,
  sel: Selection,
  box: NormBBox
): Canonical {
  return withEntry(c, sel.surah, sel.ayah, (entry) => ({
    ...entry,
    bboxes: entry.bboxes.map((b, i) => (i === sel.index ? normalizeBox(box) : b)),
  }))
}

export function addBox(
  c: Canonical,
  surah: string,
  ayah: string,
  box: NormBBox
): Canonical {
  return withEntry(c, surah, ayah, (entry) => ({
    ...entry,
    bboxes: [...entry.bboxes, normalizeBox(box)],
  }))
}

export function removeBox(c: Canonical, sel: Selection): Canonical {
  return withEntry(c, sel.surah, sel.ayah, (entry) => ({
    ...entry,
    bboxes: entry.bboxes.filter((_, i) => i !== sel.index),
  }))
}

/** Removes a whole ayah entry, e.g. a phantom ayah that duplicates another. */
export function removeAyah(c: Canonical, surah: string, ayah: string): Canonical {
  return withEntry(c, surah, ayah, () => null)
}

export function isBoxBig(box: NormBBox): boolean {
  return box.bottom - box.top >= MIN_BOX_SIZE && box.right - box.left >= MIN_BOX_SIZE
}

export function parseLocation(location: string): { surah: string; ayah: string } | null {
  const [surah, ayah] = location.split(':')
  return surah && ayah ? { surah, ayah } : null
}

export function setAyahPage(c: Canonical, surah: string, ayah: string, page: number): Canonical {
  return withEntry(c, surah, ayah, (entry) => ({ ...entry, page_num: page }))
}

/** Clamps a box into the page frame and forces the page height. */
export function constrainBox(box: NormBBox, rule: PageRule): NormBBox {
  const f = rule.frame
  const width = clamp(box.right - box.left, MIN_BOX_SIZE, f.right - f.left)
  const left = clamp(box.left, f.left, f.right - width)
  const height = clamp(rule.height, MIN_BOX_SIZE, f.bottom - f.top)
  const top = clamp((box.top + box.bottom) / 2 - height / 2, f.top, f.bottom - height)
  return normalizeBox({
    top: round3(top),
    left,
    bottom: round3(top + height),
    right: left + width,
  })
}

/** Applies a page rule to every box on that page, as one change. */
export function applyPageRule(c: Canonical, page: number, rule: PageRule): Canonical {
  const surahs: Canonical['surahs'] = {}
  for (const [surah, data] of Object.entries(c.surahs)) {
    const ayat: Record<string, AyahEntry> = {}
    for (const [ayah, entry] of Object.entries(data.ayat)) {
      ayat[ayah] =
        entry.page_num === page
          ? { ...entry, bboxes: entry.bboxes.map((b) => constrainBox(b, rule)) }
          : entry
    }
    surahs[surah] = { ayat }
  }
  return { surahs }
}

export const FULL_PAGE: Rect = { top: 0, left: 0, bottom: 1, right: 1 }

/** Starting rule for a page: frame around its existing boxes, height from their median. */
export function defaultPageRule(c: Canonical, page: number): PageRule {
  const boxes: NormBBox[] = []
  for (const data of Object.values(c.surahs)) {
    for (const entry of Object.values(data.ayat)) {
      if (entry.page_num === page) boxes.push(...entry.bboxes)
    }
  }
  if (boxes.length === 0) {
    return { frame: FULL_PAGE, minHeight: 0.01, maxHeight: 0.2, height: 0.05 }
  }

  const heights = boxes.map((b) => b.bottom - b.top).sort((a, b) => a - b)
  const median = round3(heights[Math.floor(heights.length / 2)])
  const margin = 0.02
  const frame: Rect = {
    top: round3(clamp(Math.min(...boxes.map((b) => b.top)) - margin, 0, 1)),
    left: round3(clamp(Math.min(...boxes.map((b) => b.left)) - margin, 0, 1)),
    bottom: round3(clamp(Math.max(...boxes.map((b) => b.bottom)) + margin, 0, 1)),
    right: round3(clamp(Math.max(...boxes.map((b) => b.right)) + margin, 0, 1)),
  }
  return {
    frame,
    minHeight: round3(Math.max(MIN_BOX_SIZE, median * 0.5)),
    maxHeight: round3(Math.min(1, median * 1.5)),
    height: median,
  }
}

export type FrameEdge = 'top' | 'left' | 'bottom' | 'right'

/** Moves one frame edge, keeping the opposite one fixed. */
export function moveFrameEdge(frame: Rect, edge: FrameEdge, value: number): Rect {
  const min = MIN_BOX_SIZE * 4
  const v = round3(clamp(value, 0, 1))
  switch (edge) {
    case 'top':
      return { ...frame, top: clamp(v, 0, frame.bottom - min) }
    case 'bottom':
      return { ...frame, bottom: clamp(v, frame.top + min, 1) }
    case 'left':
      return { ...frame, left: clamp(v, 0, frame.right - min) }
    case 'right':
      return { ...frame, right: clamp(v, frame.left + min, 1) }
  }
}

/**
 * Resolves box overlaps on one page by trimming the horizontal edges of each
 * pair at the middle of their overlap. Tops and bottoms are never changed, so
 * boxes stay on their text line. Pairs that cannot be split (too narrow) are
 * returned so the user can fix them by hand.
 */
export function fixOverlaps(
  c: Canonical,
  page: number,
  allowVertical = true
): { canonical: Canonical; fixed: number; remaining: string[] } {
  const remaining = new Set<string>()
  let doc = c
  let fixed = 0

  for (let pass = 0; pass < 200; pass++) {
    const boxes = pageBoxes(doc, page)
    let pair: [number, number] | null = null
    for (let i = 0; i < boxes.length && !pair; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        if (boxesOverlap(boxes[i].box, boxes[j].box)) {
          pair = [i, j]
          break
        }
      }
    }
    if (!pair) return { canonical: doc, fixed, remaining: [...remaining] }

    const [i, j] = pair
    let a = boxes[i]
    let b = boxes[j]
    if (a.box.left > b.box.left) [a, b] = [b, a]

    const overlapLeft = Math.max(a.box.left, b.box.left)
    const overlapRight = Math.min(a.box.right, b.box.right)
    const width = overlapRight - overlapLeft
    if (width < MIN_BOX_SIZE * 2) {
      if (allowVertical) {
        const upper = a.box.top <= b.box.top ? a : b
        const lower = upper === a ? b : a
        const overlapTop = Math.max(upper.box.top, lower.box.top)
        const overlapBottom = Math.min(upper.box.bottom, lower.box.bottom)
        if (overlapBottom - overlapTop >= MIN_BOX_SIZE * 2) {
          const vcut = overlapTop + (overlapBottom - overlapTop) / 2
          doc = setBox(doc, { surah: upper.surah, ayah: upper.ayah, index: upper.index }, { ...upper.box, bottom: vcut })
          doc = setBox(doc, { surah: lower.surah, ayah: lower.ayah, index: lower.index }, { ...lower.box, top: vcut })
          fixed++
          continue
        }
      }
      remaining.add(`${a.surah}:${a.ayah} box ${a.index + 1} and ${b.surah}:${b.ayah} box ${b.index + 1}`)
      return { canonical: doc, fixed, remaining: [...remaining] }
    }

    const cut = overlapLeft + width / 2
    doc = setBox(doc, { surah: a.surah, ayah: a.ayah, index: a.index }, { ...a.box, right: cut })
    doc = setBox(doc, { surah: b.surah, ayah: b.ayah, index: b.index }, { ...b.box, left: cut })
    fixed++
  }

  return { canonical: doc, fixed, remaining: [...remaining] }
}

/** Fixes overlaps on every page of the edition, as one change. */
export function fixAllOverlaps(
  c: Canonical,
  rules: PageRules = {}
): { canonical: Canonical; fixed: number; remaining: string[] } {
  const pages = new Set<number>()
  for (const data of Object.values(c.surahs)) {
    for (const entry of Object.values(data.ayat)) pages.add(entry.page_num)
  }

  let doc = c
  let fixed = 0
  const remaining: string[] = []
  for (const page of [...pages].sort((a, b) => a - b)) {
    if (overlapPairs(doc, page).length === 0) continue
    const result = fixOverlaps(doc, page, !rules[String(page)])
    doc = result.canonical
    fixed += result.fixed
    remaining.push(...result.remaining)
  }
  return { canonical: doc, fixed, remaining }
}

export function unionBoxes(boxes: NormBBox[]): NormBBox | null {
  if (boxes.length === 0) return null
  return boxes.reduce((acc, b) => ({
    top: Math.min(acc.top, b.top),
    left: Math.min(acc.left, b.left),
    bottom: Math.max(acc.bottom, b.bottom),
    right: Math.max(acc.right, b.right),
  }))
}

/** Replaces the boxes of several ayat on a page in one change. */
export function setPageBoxes(
  c: Canonical,
  targets: Array<{ surah: string; ayah: string }>,
  boxes: NormBBox[][],
  rule: PageRule | null
): Canonical {
  const surahs: Canonical['surahs'] = {}
  const byEntry = new Map<string, NormBBox[]>()
  targets.forEach((t, i) => byEntry.set(`${t.surah}:${t.ayah}`, boxes[i] ?? []))

  for (const [surah, data] of Object.entries(c.surahs)) {
    const ayat: Record<string, AyahEntry> = {}
    for (const [ayah, entry] of Object.entries(data.ayat)) {
      const next = byEntry.get(`${surah}:${ayah}`)
      if (!next) {
        ayat[ayah] = entry
        continue
      }
      ayat[ayah] = {
        ...entry,
        bboxes: next.map((b) => (rule ? constrainBox(b, rule) : normalizeBox(b))),
      }
    }
    surahs[surah] = { ayat }
  }
  return { surahs }
}
