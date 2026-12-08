import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Config } from './config.ts'
import { readEditions, readSource } from './sources.ts'
import {
  buildReversed,
  canonicalFileName,
  countBoxes,
  validateCanonical,
  type ExportReport,
} from '../shared/format.ts'
import { readWorkspace } from './workspace.ts'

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

export async function exportEdition(config: Config, edition: string): Promise<{ dir: string; report: ExportReport }> {
  const ws = await readWorkspace(config, edition)
  if (!ws) throw new ExportError(404, `No workspace copy for "${edition}". Save a workspace first.`)

  const editions = await readEditions(config, ws.manifest.base.source)
  const meta = Object.values(editions).find((e) => e.name === edition)
  if (!meta) throw new ExportError(404, `Edition "${edition}" is not in editions.json.`)

  const issues = validateCanonical(ws.canonical, meta, ws.rules)
  const errors = issues.filter((i) => i.level === 'error')
  if (errors.length > 0) {
    throw new ExportError(422, `Export blocked: ${errors.length} validation error(s).`, errors)
  }

  const editionsFile = await readSource(config, ws.manifest.base.source, 'editions.json')
  const questFile = await readSource(config, ws.manifest.base.source, 'quran.json')
  if (!editionsFile || !questFile) {
    throw new ExportError(502, 'editions.json or quran.json could not be read from the base source.')
  }

  const { reversed, collisions } = buildReversed(ws.canonical)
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
  await write('quran.json', questFile.bytes)
  await write(`${edition}/${canonicalFileName(edition)}`, JSON.stringify(ws.canonical, null, 2))
  await write(
    `${edition}/${canonicalFileName(edition).replace('_norm.json', '_reversed_norm.json')}`,
    JSON.stringify(reversed, null, 2)
  )

  const report: ExportReport = {
    format: 1,
    edition,
    createdAt: createdAt.toISOString(),
    base: ws.manifest.base,
    counts: { surahs: Object.keys(ws.canonical.surahs).length, ...countBoxes(ws.canonical) },
    issues: [...issues, ...collisions],
    files,
  }
  await write('export-report.json', JSON.stringify(report, null, 2))

  return { dir: path.relative(config.exportRoot, dir).split(path.sep).join('/'), report }
}

export async function listExports(config: Config): Promise<Array<{ dir: string; report: ExportReport | null }>> {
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
