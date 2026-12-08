export const MAX_ABSOLUTE_AYAH = 6236
export const SURAH_COUNT = 114
export const HEIGHT_TOLERANCE = 0.001

export type NormBBox = {
  top: number
  left: number
  bottom: number
  right: number
}

export type AyahEntry = {
  absolute_number: number
  page_num: number
  bboxes: NormBBox[]
}

/** Surah-keyed canonical file: book_<Edition>_bbox_norm.json */
export type Canonical = {
  surahs: Record<string, { ayat: Record<string, AyahEntry> }>
}

export type EditionMeta = {
  name: string
  riwaya: string
  first_page: number
  last_page: number
}

export type EditionMap = Record<string, EditionMeta>

export type IssueLevel = 'error' | 'warning' | 'info'

export type Issue = {
  level: IssueLevel
  code: string
  message: string
  absolute?: number
  location?: string
  boxIndex?: number
}

export type Rect = {
  top: number
  left: number
  bottom: number
  right: number
}

/** Per-page editor rule (workspace only, never published). */
export type PageRule = {
  frame: Rect
  minHeight: number
  maxHeight: number
  height: number
}

export type PageRules = Record<string, PageRule>

export type Manifest = {
  format: 1
  edition: string
  base: BaseInfo
  createdAt: string
  updatedAt: string
}

export type SourceId = 'remote' | 'local'

export type BaseInfo = {
  source: SourceId
  url: string
  sha256: string
}

export type ExportReport = {
  format: 1
  edition: string
  createdAt: string
  base: BaseInfo
  counts: { surahs: number; ayat: number; boxes: number }
  issues: Issue[]
  files: string[]
}

export type Located = {
  surah: string
  ayah: string
  entry: AyahEntry
}

export function canonicalFileName(edition: string): string {
  return `book_${edition}_bbox_norm.json`
}

export function canonicalRelPath(edition: string): string {
  return `${edition}/${canonicalFileName(edition)}`
}

export function locate(c: Canonical, absolute: number): Located | null {
  for (const [surah, data] of Object.entries(c.surahs)) {
    for (const [ayah, entry] of Object.entries(data.ayat)) {
      if (entry.absolute_number === absolute) return { surah, ayah, entry }
    }
  }
  return null
}

export function ayahsOnPage(c: Canonical, page: number): Located[] {
  const found: Located[] = []
  for (const [surah, data] of Object.entries(c.surahs)) {
    for (const [ayah, entry] of Object.entries(data.ayat)) {
      if (entry.page_num === page) found.push({ surah, ayah, entry })
    }
  }
  return found
}

const isNumber = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v)

export function validateCanonical(
  c: Canonical,
  meta: Pick<EditionMeta, 'first_page' | 'last_page'>,
  rules: PageRules = {}
): Issue[] {
  const issues: Issue[] = []
  const seen = new Map<number, string>()
  const present = new Set<number>()

  for (const [surah, data] of Object.entries(c.surahs)) {
    const surahNo = Number(surah)
    if (!Number.isInteger(surahNo) || surahNo < 1 || surahNo > SURAH_COUNT) {
      issues.push({
        level: 'error',
        code: 'surah_key',
        message: `Surah key "${surah}" is not in 1..${SURAH_COUNT}.`,
      })
    }

    for (const [ayah, entry] of Object.entries(data.ayat)) {
      const label = `${surah}:${ayah}`
      const abs = entry.absolute_number

      if (!Number.isInteger(abs) || abs < 1 || abs > MAX_ABSOLUTE_AYAH) {
        issues.push({
          level: 'error',
          code: 'absolute_number',
          message: `${label} has absolute_number ${abs}, expected 1..${MAX_ABSOLUTE_AYAH}.`,
        })
      } else {
        const previous = seen.get(abs)
        if (previous) {
          issues.push({
            level: 'error',
            code: 'duplicate_absolute',
            message: `Absolute ayah ${abs} appears twice (${previous} and ${label}).`,
            absolute: abs, location: label,
          })
        } else {
          seen.set(abs, label)
        }
        present.add(abs)
      }

      if (
        !Number.isInteger(entry.page_num) ||
        entry.page_num < meta.first_page ||
        entry.page_num > meta.last_page
      ) {
        issues.push({
          level: 'error',
          code: 'page_range',
          message: `${label} is on page ${entry.page_num}, outside ${meta.first_page}..${meta.last_page}.`,
          absolute: abs, location: label,
        })
      }

      if (!Array.isArray(entry.bboxes)) {
        issues.push({
          level: 'error',
          code: 'bboxes_type',
          message: `${label} has no bboxes array.`,
          absolute: abs, location: label,
        })
        continue
      }

      if (entry.bboxes.length === 0) {
        issues.push({
          level: 'warning',
          code: 'empty_ayah',
          message: `${label} has no boxes.`,
          absolute: abs, location: label,
        })
      }

      const rule = rules[String(entry.page_num)]
      if (rule) {
        entry.bboxes.forEach((box, i) => {
          const f = rule.frame
          if (box.top < f.top || box.bottom > f.bottom || box.left < f.left || box.right > f.right) {
            issues.push({
              level: 'error',
              code: 'outside_frame',
              message: `${label} box ${i + 1} is outside the page frame.`,
              absolute: abs,
              location: label,
              boxIndex: i,
            })
          }
          if (Math.abs(box.bottom - box.top - rule.height) > HEIGHT_TOLERANCE) {
            issues.push({
              level: 'error',
              code: 'height_mismatch',
              message: `${label} box ${i + 1} is not the page height (${rule.height}).`,
              absolute: abs,
              location: label,
              boxIndex: i,
            })
          }
        })
      }

      entry.bboxes.forEach((box, i) => {
        const values = [box.top, box.left, box.bottom, box.right]
        if (!values.every(isNumber) || values.some((v) => v < 0 || v > 1)) {
          issues.push({
            level: 'error',
            code: 'bbox_range',
            boxIndex: i,
            message: `${label} box ${i + 1} has a value outside 0..1.`,
            absolute: abs, location: label,
          })
        } else if (box.top >= box.bottom || box.left >= box.right) {
          issues.push({
            level: 'error',
            code: 'bbox_order',
            boxIndex: i,
            message: `${label} box ${i + 1} has top >= bottom or left >= right.`,
            absolute: abs, location: label,
          })
        }
      })
    }
  }

  const pages = new Set<number>()
  for (const data of Object.values(c.surahs)) {
    for (const entry of Object.values(data.ayat)) pages.add(entry.page_num)
  }
  for (const page of pages) {
    const boxes = pageBoxes(c, page)
    for (const [i, j] of overlapPairs(c, page)) {
      for (const k of [i, j]) {
        const ref = boxes[k]
        const other = boxes[k === i ? j : i]
        issues.push({
          level: 'error',
          code: 'overlap',
          message: `${ref.surah}:${ref.ayah} box ${ref.index + 1} overlaps ${other.surah}:${other.ayah} box ${other.index + 1} on page ${page}.`,
          absolute: ref.absolute,
          location: `${ref.surah}:${ref.ayah}`,
          boxIndex: ref.index,
        })
      }
    }
  }

  const missing: number[] = []
  for (let n = 1; n <= MAX_ABSOLUTE_AYAH; n++) {
    if (!present.has(n)) missing.push(n)
  }
  if (missing.length > 0) {
    issues.push({
      level: 'info',
      code: 'missing_ayat',
      message: `${missing.length} ayat have no entry (first: ${missing.slice(0, 8).join(', ')}).`,
    })
  }

  return issues
}

export type ReversedAyah = {
  absolute_number: number
  bboxes: NormBBox[]
  surah: number
}

export type Reversed = Record<string, { ayat: Record<string, ReversedAyah> }>

/**
 * Page-keyed file, built the same way as othman-cdn utils.reverse_quran_map.
 * That format keys ayat by in-surah ayah number, so two surahs with the same
 * ayah number on one page collide; the later surah wins and the loss is
 * reported in `collisions`.
 */
export function buildReversed(c: Canonical): {
  reversed: Reversed
  collisions: Issue[]
} {
  const reversed: Reversed = {}
  const collisions: Issue[] = []

  for (const [surah, data] of Object.entries(c.surahs)) {
    for (const [ayah, entry] of Object.entries(data.ayat)) {
      const page = String(entry.page_num)
      const pageData = (reversed[page] ??= { ayat: {} })
      const previous = pageData.ayat[ayah]
      if (previous) {
        collisions.push({
          level: 'warning',
          code: 'page_collision',
          message: `Page ${page}: ayah ${ayah} of surah ${previous.surah} is overwritten by surah ${surah} (absolute ${previous.absolute_number} lost from the published page file).`,
          absolute: previous.absolute_number,
        })
      }
      pageData.ayat[ayah] = {
        absolute_number: entry.absolute_number,
        bboxes: entry.bboxes,
        surah: Number(surah),
      }
    }
  }

  return { reversed, collisions }
}

export function countBoxes(c: Canonical): { ayat: number; boxes: number } {
  let ayat = 0
  let boxes = 0
  for (const data of Object.values(c.surahs)) {
    for (const entry of Object.values(data.ayat)) {
      ayat++
      boxes += entry.bboxes.length
    }
  }
  return { ayat, boxes }
}

/** Boxes that touch or overlap by less than this on either axis are adjacent lines, not overlaps. */
const OVERLAP_TOLERANCE = 0.006

export type BoxRef = {
  surah: string
  ayah: string
  absolute: number
  index: number
  box: NormBBox
}

export function boxesOverlap(a: NormBBox, b: NormBBox): boolean {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left)
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
  return w > OVERLAP_TOLERANCE && h > OVERLAP_TOLERANCE
}

export function pageBoxes(c: Canonical, page: number): BoxRef[] {
  const out: BoxRef[] = []
  for (const { surah, ayah, entry } of ayahsOnPage(c, page)) {
    entry.bboxes.forEach((box, index) =>
      out.push({ surah, ayah, absolute: entry.absolute_number, index, box })
    )
  }
  return out
}

/** Pairs of overlapping boxes on a page, by their position in the page list. */
export function overlapPairs(c: Canonical, page: number): Array<[number, number]> {
  const boxes = pageBoxes(c, page)
  const pairs: Array<[number, number]> = []
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxesOverlap(boxes[i].box, boxes[j].box)) pairs.push([i, j])
    }
  }
  return pairs
}
