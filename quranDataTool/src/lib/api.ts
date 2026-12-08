import type {
  BaseInfo,
  Canonical,
  EditionMap,
  ExportReport,
  Manifest,
  PageRules,
  SourceId,
} from '../../shared/format'

export type SourceInfo = {
  id: SourceId
  label: string
  available: boolean
  detail: string
}

export type SourceChoice = SourceId | 'workspace'

export type WorkspaceDoc = {
  manifest: Manifest
  canonical: Canonical
  rules: PageRules
  baseChanged: boolean | null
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

  editions(source: SourceId): Promise<EditionMap> {
    return request<EditionMap>(`/${source}/editions`)
  },

  bboxes(
    source: SourceId,
    edition: string
  ): Promise<{ canonical: Canonical; base: BaseInfo }> {
    return request(`/${source}/${edition}/bboxes`)
  },

  async workspace(edition: string): Promise<WorkspaceDoc | null> {
    try {
      return await request<WorkspaceDoc>(`/workspace/${edition}`)
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) return null
      throw err
    }
  },

  saveWorkspace(
    edition: string,
    canonical: Canonical,
    rules: PageRules,
    base: BaseInfo
  ): Promise<{ manifest: Manifest }> {
    return request(`/workspace/${edition}`, {
      method: 'PUT',
      ...json({ canonical, rules, base }),
    })
  },

  discardWorkspace(edition: string): Promise<unknown> {
    return request(`/workspace/${edition}`, { method: 'DELETE' })
  },

  exportEdition(
    edition: string
  ): Promise<{ dir: string; report: ExportReport }> {
    return request('/export', { method: 'POST', ...json({ edition }) })
  },

  pageUrl(source: SourceId, edition: string, page: number): string {
    return `/api/${source}/${edition}/pages/${page}.png`
  },
}
