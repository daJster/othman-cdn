import type {
  BaseInfo,
  Canonical,
  EditionMap,
  ExportReport,
  PageRules,
  SourceId,
} from '../../shared/format'

export type SourceInfo = {
  id: SourceId
  label: string
  available: boolean
  detail: string
}

export type LocalPageProgress = { have: number; total: number }

export type LocalStatus = {
  initialized: boolean
  root: string
  editions: EditionMap
  pages: Record<string, LocalPageProgress>
  job: InitJob
}

export type InitStage = 'idle' | 'metadata' | 'bboxes' | 'pages' | 'done' | 'error'

export type InitJob = {
  running: boolean
  stage: InitStage
  done: number
  total: number
  message: string
  error: string | null
  startedAt: string | null
  finishedAt: string | null
}

export type EditionData = {
  canonical: Canonical
  rules: PageRules
  base: BaseInfo
}

export class ApiError extends Error {
  status: number
  details?: unknown

  constructor(status: number, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.details = details
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init)
  const body = (await res.json().catch(() => null)) as
    | { error?: string; details?: unknown }
    | T
    | null
  if (!res.ok) {
    const error = body as { error?: string; details?: unknown } | null
    throw new ApiError(
      res.status,
      error?.error ?? `${res.status} ${res.statusText}`,
      error?.details
    )
  }
  return body as T
}

const json = (body: unknown): RequestInit => ({
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

export const api = {
  async sources(): Promise<SourceInfo[]> {
    return (await request<{ sources: SourceInfo[] }>('/sources')).sources
  },

  localStatus(): Promise<LocalStatus> {
    return request<LocalStatus>('/local/status')
  },

  initLocal(options: { pages: boolean; editions?: string[] }): Promise<InitJob> {
    return request<InitJob>('/local/init', { method: 'POST', ...json(options) })
  },

  editions(source: SourceId): Promise<EditionMap> {
    return request<EditionMap>(`/${source}/editions`)
  },

  bboxes(source: SourceId, edition: string): Promise<EditionData> {
    return request<EditionData>(`/${source}/${edition}/bboxes`)
  },

  saveLocal(
    edition: string,
    canonical: Canonical,
    rules: PageRules
  ): Promise<{ saved: string }> {
    return request(`/local/${edition}`, {
      method: 'PUT',
      ...json({ canonical, rules }),
    })
  },

  exportEdition(edition: string): Promise<{ dir: string; report: ExportReport }> {
    return request('/export', { method: 'POST', ...json({ edition }) })
  },

  pageUrl(source: SourceId, edition: string, page: number): string {
    return `/api/${source}/${edition}/pages/${page}.png`
  },
}
