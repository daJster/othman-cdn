import { existsSync } from 'node:fs'
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Config } from './config.ts'
import { fetchRemote, isLocalInitialized, localPath } from './sources.ts'
import { canonicalRelPath, type EditionMap } from '../shared/format.ts'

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

let job: InitJob = {
  running: false,
  stage: 'idle',
  done: 0,
  total: 0,
  message: '',
  error: null,
  startedAt: null,
  finishedAt: null,
}

export class InitError extends Error {}

const PAGES_CONCURRENCY = 8

async function writeLocal(config: Config, rel: string, bytes: Buffer) {
  const file = localPath(config, rel)
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, bytes)
}

export async function localStatus(config: Config) {
  const initialized = isLocalInitialized(config)
  let editions: EditionMap | null = null
  if (initialized) {
    try {
      editions = JSON.parse(await readFile(localPath(config, 'editions.json'), 'utf8')) as EditionMap
    } catch {
      editions = null
    }
  }

  const pages: Record<string, { have: number; total: number }> = {}
  if (editions) {
    for (const meta of Object.values(editions)) {
      const dir = localPath(config, `${meta.name}/pages`)
      const have = existsSync(dir) ? (await readdir(dir)).filter((f) => f.endsWith('.png')).length : 0
      pages[meta.name] = { have, total: meta.last_page - meta.first_page + 1 }
    }
  }

  return { initialized, root: config.localRoot, editions: editions ?? {}, pages, job }
}

export function startInit(
  config: Config,
  options: { pages: boolean; editions?: string[] }
): InitJob {
  if (job.running) throw new InitError('An initialization is already running.')

  job = {
    running: true,
    stage: 'metadata',
    done: 0,
    total: 0,
    message: 'Fetching editions…',
    error: null,
    startedAt: new Date().toISOString(),
    finishedAt: null,
  }

  void runInit(config, options).catch((err: unknown) => {
    job = {
      ...job,
      running: false,
      stage: 'error',
      error: err instanceof Error ? err.message : String(err),
      finishedAt: new Date().toISOString(),
    }
  })

  return job
}

async function runInit(config: Config, options: { pages: boolean; editions?: string[] }) {
  const editionsFile = await fetchRemote(config, 'editions.json')
  const quranFile = await fetchRemote(config, 'quran.json')
  if (!editionsFile || !quranFile) throw new InitError('editions.json or quran.json is missing on the CDN.')
  await writeLocal(config, 'editions.json', editionsFile.bytes)
  await writeLocal(config, 'quran.json', quranFile.bytes)

  const editions = JSON.parse(editionsFile.bytes.toString('utf8')) as EditionMap
  const chosen = Object.values(editions).filter(
    (e) => !options.editions || options.editions.includes(e.name)
  )

  const pageTotal = chosen.reduce((n, e) => n + (e.last_page - e.first_page + 1), 0)
  job = {
    ...job,
    stage: 'bboxes',
    total: chosen.length + (options.pages ? pageTotal : 0),
    message: 'Fetching bbox files…',
  }

  for (const meta of chosen) {
    const file = await fetchRemote(config, canonicalRelPath(meta.name))
    if (!file) throw new InitError(`Missing canonical bbox file for ${meta.name}.`)
    await writeLocal(config, canonicalRelPath(meta.name), file.bytes)
    job = { ...job, done: job.done + 1, message: `Fetched ${meta.name} bboxes` }
  }

  if (options.pages) {
    job = { ...job, stage: 'pages', message: 'Copying page images…' }
    const queue: Array<{ name: string; page: number }> = []
    for (const meta of chosen) {
      for (let p = meta.first_page; p <= meta.last_page; p++) queue.push({ name: meta.name, page: p })
    }

    let cursor = 0
    const worker = async () => {
      while (cursor < queue.length) {
        const item = queue[cursor++]
        const rel = `${item.name}/pages/${String(item.page).padStart(3, '0')}.png`
        if (!existsSync(localPath(config, rel))) {
          const file = await fetchRemote(config, rel)
          if (file) await writeLocal(config, rel, file.bytes)
        }
        job = { ...job, done: job.done + 1 }
      }
    }
    await Promise.all(Array.from({ length: PAGES_CONCURRENCY }, worker))
  }

  job = {
    ...job,
    running: false,
    stage: 'done',
    finishedAt: new Date().toISOString(),
    message: 'Local copy ready.',
  }
}
