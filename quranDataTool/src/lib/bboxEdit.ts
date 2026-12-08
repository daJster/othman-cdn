import type { AyahEntry, Canonical, NormBBox } from '../../shared/format'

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
