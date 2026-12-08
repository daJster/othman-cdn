import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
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

export function localPath(config: Config, rel: string): string {
  return path.join(config.localRoot, rel)
}

export function isLocalInitialized(config: Config): boolean {
  return existsSync(localPath(config, 'editions.json'))
}

export function listSources(config: Config): SourceInfo[] {
  const initialized = isLocalInitialized(config)
  return [
    { id: 'remote', label: 'Remote CDN', available: true, detail: config.remoteBase },
    {
      id: 'local',
      label: 'Local',
      available: initialized,
      detail: initialized ? config.localRoot : `${config.localRoot} (not created yet)`,
    },
  ]
}

export async function fetchRemote(config: Config, rel: string): Promise<Fetched | null> {
  const url = `${config.remoteBase}/${rel}`
  const res = await fetch(url)
  if (res.status === 404) return null
  if (!res.ok) throw new SourceError(`${res.status} ${res.statusText} while fetching ${url}`)
  const bytes = Buffer.from(await res.arrayBuffer())
  return { bytes, sha256: sha256(bytes), url }
}

export async function readLocal(config: Config, rel: string): Promise<Fetched | null> {
  const file = localPath(config, rel)
  if (!existsSync(file)) return null
  const bytes = await readFile(file)
  return { bytes, sha256: sha256(bytes), url: file }
}

/** Remote reads the CDN; local reads the editable copy and never falls back. */
export async function readSource(
  config: Config,
  source: SourceId,
  rel: string
): Promise<Fetched | null> {
  return source === 'remote' ? fetchRemote(config, rel) : readLocal(config, rel)
}

/** Page images are proxied from the CDN when the local copy does not have them. */
export async function readPage(config: Config, source: SourceId, rel: string): Promise<Fetched | null> {
  if (source === 'remote') return fetchRemote(config, rel)
  const local = await readLocal(config, rel)
  if (local) return local
  const remote = await fetchRemote(config, rel)
  if (remote) {
    const file = localPath(config, rel)
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, remote.bytes)
  }
  return remote
}

export async function readEditions(config: Config, source: SourceId): Promise<EditionMap> {
  const file = await readSource(config, source, 'editions.json')
  if (!file) throw new SourceError(`editions.json not found in ${source}.`)
  return JSON.parse(file.bytes.toString('utf8')) as EditionMap
}
