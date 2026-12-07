export const CDN_BASE_URL = 'https://cdn.kuttab-othman.workers.dev'
export const EDITIONS_URL = `${CDN_BASE_URL}/editions.json`

export type Edition = {
  name: string
  riwaya: string
  base_url: string
  bbox_url: string
  bbox_reversed_url: string
  bbox_norm_url: string
  bbox_reversed_norm_url: string
  first_page: number
  last_page: number
  theme_color: string
}

export type EditionMap = Record<string, Edition>

/** Normalized to the page image: every value is in 0..1. */
export type NormBBox = {
  top: number
  left: number
  bottom: number
  right: number
}

export type PageAyah = {
  absolute_number: number
  bboxes: NormBBox[]
  surah: number
}

export type PageBBoxes = {
  ayat: Record<string, PageAyah>
}

/** Keyed by page number, as in `bbox_reversed_norm_url`. */
export type PageBBoxMap = Record<string, PageBBoxes>

const jsonCache = new Map<string, Promise<unknown>>()

/** Memoized per URL so switching editions back and forth never refetches. */
export function loadJSON<T>(url: string): Promise<T> {
  let request = jsonCache.get(url)
  if (!request) {
    request = fetch(url)
      .then((res) => {
        if (!res.ok) {
          throw new Error(`${res.status} ${res.statusText} while loading ${url}`)
        }
        return res.json() as Promise<T>
      })
      .catch((err: unknown) => {
        jsonCache.delete(url)
        throw err
      })
    jsonCache.set(url, request)
  }
  return request as Promise<T>
}

export function formatPageNumber(page: number): string {
  return String(page).padStart(3, '0')
}

export function pageImageUrl(edition: Edition, page: number): string {
  return `${edition.base_url}/pages/${formatPageNumber(page)}.png`
}

const preloadedImages = new Set<string>()

export function preloadImage(url: string): void {
  if (preloadedImages.has(url)) return
  preloadedImages.add(url)
  const img = new Image()
  img.src = url
}
