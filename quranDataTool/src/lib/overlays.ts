import { ayahsOnPage, type Canonical, type Issue, type NormBBox } from '../../shared/format'

export type Overlay = {
  key: string
  surah: string
  ayah: string
  index: number
  absolute: number
  box: NormBBox
  label: string
  fill: string
  stroke: string
  issue: Issue | null
}

const GOLDEN_ANGLE = 137.508

const SHORT_LABEL: Record<string, string> = {
  overlap: 'overlapping box',
  bbox_order: 'inverted box',
  bbox_range: 'value outside 0..1',
  duplicate_absolute: 'duplicate ayah',
  page_range: 'page out of range',
  absolute_number: 'bad ayah number',
  empty_ayah: 'no boxes',
  surah_key: 'bad surah key',
  bboxes_type: 'missing boxes',
}

export function shortIssueLabel(issue: Issue): string {
  return SHORT_LABEL[issue.code] ?? issue.code
}

const SEVERITY: Record<string, number> = { error: 2, warning: 1, info: 0 }

/** Most severe issue that applies to one box: box-level first, then ayah-level. */
function issueFor(issues: Issue[], surah: string, ayah: string, index: number): Issue | null {
  const location = `${surah}:${ayah}`
  let found: Issue | null = null
  for (const issue of issues) {
    if (issue.location !== location) continue
    if (issue.boxIndex !== undefined && issue.boxIndex !== index) continue
    if (!found || SEVERITY[issue.level] > SEVERITY[found.level]) found = issue
  }
  return found
}

/**
 * Colours depend on the ayah number and the shuffle seed: they stay put while
 * a box is dragged, and "Shuffle colors" re-rolls them.
 */
export function buildPageOverlays(
  c: Canonical,
  page: number,
  seed: number,
  issues: Issue[] = []
): Overlay[] {
  const overlays: Overlay[] = []

  for (const { surah, ayah, entry } of ayahsOnPage(c, page)) {
    entry.bboxes.forEach((box, index) => {
      const hue = (((entry.absolute_number * GOLDEN_ANGLE + seed * 53.7) % 360) + 360) % 360
      const saturation = 62 + ((entry.absolute_number * 7) % 26)
      const lightness = 40 + ((entry.absolute_number * 11) % 16)
      overlays.push({
        key: `${surah}:${ayah}:${index}`,
        surah,
        ayah,
        index,
        absolute: entry.absolute_number,
        box,
        label: `${surah}:${ayah} · #${entry.absolute_number}`,
        fill: `hsl(${Math.round(hue)} ${saturation}% ${lightness}% / 0.22)`,
        stroke: `hsl(${Math.round(hue)} ${saturation}% ${lightness}%)`,
        issue: issueFor(issues, surah, ayah, index),
      })
    })
  }

  return overlays
}
