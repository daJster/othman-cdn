import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Config } from './config.ts'
import {
  canonicalFileName,
  type BaseInfo,
  type Canonical,
  type Manifest,
  type PageRules,
} from '../shared/format.ts'

export type WorkspaceDoc = {
  manifest: Manifest
  canonical: Canonical
  rules: PageRules
}

const RULES_FILE = 'page-rules.json'

function editionDir(config: Config, edition: string): string {
  return path.join(config.workspaceRoot, edition)
}

export async function readWorkspace(config: Config, edition: string): Promise<WorkspaceDoc | null> {
  const dir = editionDir(config, edition)
  const manifestFile = path.join(dir, 'manifest.json')
  const canonicalFile = path.join(dir, canonicalFileName(edition))
  if (!existsSync(manifestFile) || !existsSync(canonicalFile)) return null

  const manifest = JSON.parse(await readFile(manifestFile, 'utf8')) as Manifest
  const canonical = JSON.parse(await readFile(canonicalFile, 'utf8')) as Canonical
  const rulesFile = path.join(dir, RULES_FILE)
  const rules = existsSync(rulesFile)
    ? (JSON.parse(await readFile(rulesFile, 'utf8')) as PageRules)
    : {}
  return { manifest, canonical, rules }
}

export async function writeWorkspace(
  config: Config,
  edition: string,
  canonical: Canonical,
  rules: PageRules,
  base: BaseInfo,
  createdAt: string
): Promise<Manifest> {
  const dir = editionDir(config, edition)
  await mkdir(dir, { recursive: true })

  const manifest: Manifest = {
    format: 1,
    edition,
    base,
    createdAt,
    updatedAt: new Date().toISOString(),
  }

  await writeAtomic(path.join(dir, canonicalFileName(edition)), JSON.stringify(canonical, null, 2))
  await writeAtomic(path.join(dir, RULES_FILE), JSON.stringify(rules, null, 2))
  await writeAtomic(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  return manifest
}

export async function discardWorkspace(config: Config, edition: string): Promise<void> {
  await rm(editionDir(config, edition), { recursive: true, force: true })
}

async function writeAtomic(file: string, text: string): Promise<void> {
  const tmp = `${file}.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, file)
}
