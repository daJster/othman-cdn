import type { NormBBox, PageBBoxes } from '@/lib/cdn'

export type Overlay = {
  key: string
  label: string
  box: NormBBox
  fill: string
  stroke: string
}

const GOLDEN_ANGLE = 137.508

/**
 * One hue per box, spread by the golden angle from a random start so that
 * neighbouring boxes never share a colour and every redraw looks different.
 */
export function buildOverlays(page: PageBBoxes | undefined): Overlay[] {
  if (!page) return []

  const entries = Object.entries(page.ayat).flatMap(([ayahKey, ayah]) =>
    ayah.bboxes.map((box, index) => ({
      key: `${ayah.surah}:${ayahKey}:${index}`,
      label: `${ayah.surah}:${ayahKey} · #${ayah.absolute_number}`,
      box,
    }))
  )

  const start = Math.random() * 360
  return entries.map((entry, i) => {
    const hue = Math.round((start + i * GOLDEN_ANGLE) % 360)
    const saturation = 65 + Math.round(Math.random() * 25)
    const lightness = 40 + Math.round(Math.random() * 15)
    return {
      ...entry,
      fill: `hsl(${hue} ${saturation}% ${lightness}% / 0.22)`,
      stroke: `hsl(${hue} ${saturation}% ${lightness}%)`,
    }
  })
}
