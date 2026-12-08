import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Config } from './config.ts'
import { readLocal } from './sources.ts'
import {
  buildReversed,
  canonicalFileName,
  countBoxes,
  validateCanonical,
  type BaseInfo,
  type ExportReport,
} from '../shared/format.ts'
import { readLocalEdition } from './local.ts'

export class ExportError extends Error {
  status: number
  details?: unknown

  constructor(status: number, message: string, details?: unknown) {
    super(message)
    this.status = status
    this.details = details
  }
}

function stamp(date: Date): string {
  const p = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}-${p(date.getMinutes())}-${p(date.getSeconds())}`
}

export async function exportEdition(
  config: Config,
  edition: string
): Promise<{ dir: string; report: ExportReport }> {
  const local = await readLocalEdition(config, edition)
  if (!local) throw new ExportError(404, `No local copy of "${edition}". Create the local copy first.`)

  const editionsFile = await readLocal(config, 'editions.json')
  const quranFile = await readLocal(config, 'quran.json')
  if (!editionsFile || !quranFile) {
    throw new ExportError(409, 'The local copy has no editions.json or quran.json. Create the local copy again.')
  }

  const editions = JSON.parse(editionsFile.bytes.toString('utf8')) as Record<
    string,
    { name: string; first_page: number; last_page: number }
  >
  const meta = Object.values(editions).find((e) => e.name === edition)
  if (!meta) throw new ExportError(404, `Edition "${edition}" is not in editions.json.`)

  const issues = validateCanonical(local.canonical, meta, local.rules)
  const errors = issues.filter((i) => i.level === 'error')
  if (errors.length > 0) {
    throw new ExportError(422, `Export blocked: ${errors.length} validation error(s).`, errors)
  }

  const { reversed, collisions } = buildReversed(local.canonical)
  const createdAt = new Date()
  const dir = path.join(config.exportRoot, stamp(createdAt))
  const files: string[] = []

  const write = async (rel: string, content: string | Buffer) => {
    const full = path.join(dir, rel)
    await mkdir(path.dirname(full), { recursive: true })
    await writeFile(full, content)
    files.push(rel.split(path.sep).join('/'))
  }

  await write('editions.json', editionsFile.bytes)
  await write('quran.json', quranFile.bytes)
  await write(`${edition}/${canonicalFileName(edition)}`, JSON.stringify(local.canonical, null, 2))
  await write(
    `${edition}/${canonicalFileName(edition).replace('_norm.json', '_reversed_norm.json')}`,
    JSON.stringify(reversed, null, 2)
  )

  const base: BaseInfo = local.base
  const report: ExportReport = {
    format: 1,
    edition,
    createdAt: createdAt.toISOString(),
    base,
    counts: { surahs: Object.keys(local.canonical.surahs).length, ...countBoxes(local.canonical) },
    issues: [...issues, ...collisions],
    files,
  }
  await write('export-report.json', JSON.stringify(report, null, 2))

  return { dir: path.relative(config.exportRoot, dir).split(path.sep).join('/'), report }
}

export async function listExports(
  config: Config
): Promise<Array<{ dir: string; report: ExportReport | null }>> {
  let entries: string[] = []
  try {
    entries = await readdir(config.exportRoot)
  } catch {
    return []
  }
  return Promise.all(
    entries.sort().reverse().map(async (dir) => {
      try {
        const report = JSON.parse(
          await readFile(path.join(config.exportRoot, dir, 'export-report.json'), 'utf8')
        ) as ExportReport
        return { dir, report }
      } catch {
        return { dir, report: null }
      }
    })
  )
}
