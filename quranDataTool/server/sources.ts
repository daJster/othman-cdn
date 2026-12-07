import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Config } from './config.ts'
import type { EditionMap, SourceId } from '../shared/format.ts'

export type SourceInfo = {
  id: SourceId
  label: string
  available: boolean
  detail: string
}

export type Fetched = {
  bytes: Buffer
  sha256: string
  url: string
}

export class SourceError extends Error {}

export function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function listSources(config: Config): SourceInfo[] {
  return [
    {
      id: 'remote',
      label: 'Remote CDN',
      available: true,
      detail: config.remoteBase,
    },
    {
      id: 'local',
      label: 'Local tree',
      available: !!config.localRoot && existsSync(config.localRoot),
      detail: config.localRoot ?? 'localRoot is not configured',
    },
  ]
}

function urlFor(config: Config, source: SourceId, rel: string): string {
  return source === 'remote' ? `${config.remoteBase}/${rel}` : path.join(config.localRoot ?? '', rel)
}

/** Returns null when the file does not exist at the source. */
export async function readSource(
  config: Config,
  source: SourceId,
  rel: string
): Promise<Fetched | null> {
  if (source === 'remote') {
    const url = urlFor(config, source, rel)
    const res = await fetch(url)
    if (res.status === 404) return null
    if (!res.ok) throw new SourceError(`${res.status} ${res.statusText} while fetching ${url}`)
    const bytes = Buffer.from(await res.arrayBuffer())
    return { bytes, sha256: sha256(bytes), url }
  }

  if (!config.localRoot || !existsSync(config.localRoot)) {
    throw new SourceError('The local tree is not configured or does not exist.')
  }
  const file = path.join(config.localRoot, rel)
  if (!existsSync(file)) return null
  const bytes = await readFile(file)
  return { bytes, sha256: sha256(bytes), url: file }
}

export async function readEditions(config: Config, source: SourceId): Promise<EditionMap> {
  const file = await readSource(config, source, 'editions.json')
  if (!file) throw new SourceError(`editions.json not found in ${source}.`)
  return JSON.parse(file.bytes.toString('utf8')) as EditionMap
}
