import http from 'node:http'
import { loadConfig, type Config } from './config.ts'
import { ExportError, exportEdition, listExports } from './export.ts'
import { listSources, readEditions, readSource, SourceError } from './sources.ts'
import { discardWorkspace, readWorkspace, writeWorkspace } from './workspace.ts'
import {
  canonicalRelPath,
  validateCanonical,
  type BaseInfo,
  type Canonical,
  type PageRules,
  type SourceId,
} from '../shared/format.ts'

const MAX_BODY_BYTES = 50 * 1024 * 1024
const EDITION_RE = /^[A-Za-z0-9_-]{1,64}$/
const PAGE_RE = /^\d{1,4}$/

class HttpError extends Error {
  status: number
  details?: unknown

  constructor(status: number, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.details = details
  }
}

const config = loadConfig()

const server = http.createServer(async (req, res) => {
  try {
    await route(config, req, res)
  } catch (err) {
    if (err instanceof HttpError || err instanceof ExportError) {
      sendJson(res, err.status, { error: err.message, details: err.details })
    } else if (err instanceof SourceError) {
      sendJson(res, 502, { error: err.message })
    } else {
      console.error(err)
      sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal error' })
    }
  }
})

server.listen(config.port, () => {
  console.log(`[quran-data-tool] API listening on http://localhost:${config.port}`)
  console.log(`[quran-data-tool] remote=${config.remoteBase}`)
  console.log(`[quran-data-tool] local=${config.localRoot ?? '(not configured)'}`)
  console.log(`[quran-data-tool] workspace=${config.workspaceRoot}`)
  console.log(`[quran-data-tool] exports=${config.exportRoot}`)
})

async function route(config: Config, req: http.IncomingMessage, res: http.ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const parts = url.pathname.split('/').filter(Boolean).map((p) => decodeURIComponent(p))
  if (parts[0] !== 'api') throw new HttpError(404, 'Not found')
  const [, a, b, c, d] = parts
  const method = req.method ?? 'GET'

  if (method === 'GET' && a === 'sources' && !b) {
    return sendJson(res, 200, { sources: listSources(config) })
  }

  if (method === 'GET' && a === 'exports' && !b) {
    return sendJson(res, 200, { exports: await listExports(config) })
  }

  if (a === 'export' && method === 'POST') {
    const body = await readJson(req)
    const edition = assertEdition(body.edition)
    const result = await exportEdition(config, edition)
    return sendJson(res, 201, result)
  }

  if (a === 'workspace' && b) {
    const edition = assertEdition(b)
    if (method === 'GET') return getWorkspace(config, edition, res)
    if (method === 'PUT') return putWorkspace(config, edition, req, res)
    if (method === 'DELETE') {
      await discardWorkspace(config, edition)
      return sendJson(res, 200, { discarded: edition })
    }
  }

  if (isSource(a) && b === 'editions' && method === 'GET') {
    return sendJson(res, 200, await readEditions(config, a))
  }

  if (isSource(a) && b && c === 'bboxes' && method === 'GET') {
    const edition = assertEdition(b)
    const file = await readSource(config, a, canonicalRelPath(edition))
    if (!file) throw new HttpError(404, `No canonical file for "${edition}" in ${a}.`)
    return sendJson(res, 200, {
      canonical: JSON.parse(file.bytes.toString('utf8')) as Canonical,
      base: { source: a, url: file.url, sha256: file.sha256 } satisfies BaseInfo,
    })
  }

  if (isSource(a) && b && c === 'pages' && d && method === 'GET') {
    const edition = assertEdition(b)
    const page = d.replace(/\.png$/, '')
    if (!PAGE_RE.test(page)) throw new HttpError(400, 'Invalid page number.')
    const file = await readSource(config, a, `${edition}/pages/${page.padStart(3, '0')}.png`)
    if (!file) throw new HttpError(404, `Page ${page} not found in ${a}.`)
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' })
    return res.end(file.bytes)
  }

  throw new HttpError(404, `No route for ${method} ${url.pathname}`)
}

async function getWorkspace(config: Config, edition: string, res: http.ServerResponse) {
  const ws = await readWorkspace(config, edition)
  if (!ws) throw new HttpError(404, `No workspace copy for "${edition}".`)

  const current = await readSource(config, ws.manifest.base.source, canonicalRelPath(edition)).catch(
    () => null
  )
  const baseChanged = current ? current.sha256 !== ws.manifest.base.sha256 : null
  return sendJson(res, 200, { ...ws, baseChanged })
}

async function putWorkspace(config: Config, edition: string, req: http.IncomingMessage, res: http.ServerResponse) {
  const body = await readJson(req)
  const canonical = body.canonical as Canonical | undefined
  const base = body.base as BaseInfo | undefined
  if (!canonical || !canonical.surahs || !base || !isSource(base.source)) {
    throw new HttpError(400, 'Body must contain canonical and base.')
  }

  const editions = await readEditions(config, base.source)
  const meta = Object.values(editions).find((e) => e.name === edition)
  if (!meta) throw new HttpError(404, `Edition "${edition}" is not in editions.json.`)

  const rules = (body.rules as PageRules | undefined) ?? {}
  const issues = validateCanonical(canonical, meta, rules)
  const errors = issues.filter((i) => i.level === 'error')
  if (errors.length > 0) {
    throw new HttpError(422, `Save blocked: ${errors.length} validation error(s).`, errors)
  }

  const existing = await readWorkspace(config, edition)
  const manifest = await writeWorkspace(
    config,
    edition,
    canonical,
    rules,
    base,
    existing?.manifest.createdAt ?? new Date().toISOString()
  )
  return sendJson(res, 200, { manifest, issues })
}

function isSource(value: string | undefined): value is SourceId {
  return value === 'remote' || value === 'local'
}

function assertEdition(value: unknown): string {
  if (typeof value !== 'string' || !EDITION_RE.test(value)) {
    throw new HttpError(400, 'Invalid edition name.')
  }
  return value
}

async function readJson(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Body too large.')
    chunks.push(chunk as Buffer)
  }
  if (chunks.length === 0) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>
  } catch {
    throw new HttpError(400, 'Body is not valid JSON.')
  }
}

function sendJson(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(body))
}
