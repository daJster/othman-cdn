import http from 'node:http'
import { loadConfig, type Config } from './config.ts'
import { ExportError, exportEdition, listExports } from './export.ts'
import { InitError, localStatus, startInit } from './init.ts'
import { readLocalEdition, writeLocalEdition } from './local.ts'
import { listSources, readEditions, readPage, readSource, SourceError } from './sources.ts'
import {
  canonicalRelPath,
  validateCanonical,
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
    if (err instanceof HttpError || err instanceof ExportError || err instanceof InitError) {
      sendJson(res, 'status' in err ? err.status : 409, { error: err.message, details: (err as HttpError).details })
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
  console.log(`[quran-data-tool] local=${config.localRoot}`)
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

  if (a === 'local' && b === 'status' && method === 'GET') {
    return sendJson(res, 200, await localStatus(config))
  }

  if (a === 'local' && b === 'init' && method === 'POST') {
    const body = await readJson(req)
    const editions = Array.isArray(body.editions)
      ? (body.editions as unknown[]).filter((x): x is string => typeof x === 'string')
      : undefined
    return sendJson(res, 202, startInit(config, { pages: body.pages !== false, editions }))
  }

  if (a === 'export' && method === 'POST') {
    const body = await readJson(req)
    const edition = assertEdition(body.edition)
    return sendJson(res, 201, await exportEdition(config, edition))
  }

  if (a === 'local' && b && method === 'PUT') {
    return putLocal(config, assertEdition(b), req, res)
  }

  if (isSource(a) && b === 'editions' && method === 'GET') {
    return sendJson(res, 200, await readEditions(config, a))
  }

  if (isSource(a) && b && c === 'bboxes' && method === 'GET') {
    const edition = assertEdition(b)
    if (a === 'local') {
      const local = await readLocalEdition(config, edition)
      if (!local) throw new HttpError(404, `No local copy of "${edition}" yet. Create the local copy first.`)
      return sendJson(res, 200, { canonical: local.canonical, rules: local.rules, base: local.base })
    }
    const file = await readSource(config, a, canonicalRelPath(edition))
    if (!file) throw new HttpError(404, `No canonical file for "${edition}" in ${a}.`)
    return sendJson(res, 200, {
      canonical: JSON.parse(file.bytes.toString('utf8')) as Canonical,
      rules: {},
      base: { source: a, url: file.url, sha256: file.sha256 },
    })
  }

  if (isSource(a) && b && c === 'pages' && d && method === 'GET') {
    const edition = assertEdition(b)
    const page = d.replace(/\.png$/, '')
    if (!PAGE_RE.test(page)) throw new HttpError(400, 'Invalid page number.')
    const file = await readPage(config, a, `${edition}/pages/${page.padStart(3, '0')}.png`)
    if (!file) throw new HttpError(404, `Page ${page} not found in ${a}.`)
    res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' })
    return res.end(file.bytes)
  }

  throw new HttpError(404, `No route for ${method} ${url.pathname}`)
}

async function putLocal(
  config: Config,
  edition: string,
  req: http.IncomingMessage,
  res: http.ServerResponse
) {
  const body = await readJson(req)
  const canonical = body.canonical as Canonical | undefined
  if (!canonical || !canonical.surahs) throw new HttpError(400, 'Body must contain canonical.')
  const rules = (body.rules as PageRules | undefined) ?? {}

  const editions = await readEditions(config, 'local')
  const meta = Object.values(editions).find((e) => e.name === edition)
  if (!meta) throw new HttpError(404, `Edition "${edition}" is not in the local editions.json.`)

  const issues = validateCanonical(canonical, meta, rules)
  const errors = issues.filter((i) => i.level === 'error')
  if (errors.length > 0) {
    throw new HttpError(422, `Save blocked: ${errors.length} validation error(s).`, errors)
  }

  await writeLocalEdition(config, edition, canonical, rules)
  return sendJson(res, 200, { saved: edition, issues })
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
