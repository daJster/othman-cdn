import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Config } from './config.ts'
import { localPath, readLocal } from './sources.ts'
import {
  canonicalFileName,
  canonicalRelPath,
  type BaseInfo,
  type Canonical,
  type PageRules,
} from '../shared/format.ts'

const RULES_FILE = 'page-rules.json'

export type LocalEdition = {
  canonical: Canonical
  rules: PageRules
  base: BaseInfo
}

export async function readLocalEdition(config: Config, edition: string): Promise<LocalEdition | null> {
  const file = await readLocal(config, canonicalRelPath(edition))
  if (!file) return null

  const rulesFile = localPath(config, `${edition}/${RULES_FILE}`)
  const rules = existsSync(rulesFile)
    ? (JSON.parse(await readFile(rulesFile, 'utf8')) as PageRules)
    : {}

  return {
    canonical: JSON.parse(file.bytes.toString('utf8')) as Canonical,
    rules,
    base: { source: 'local', url: file.url, sha256: file.sha256 },
  }
}

export async function writeLocalEdition(
  config: Config,
  edition: string,
  canonical: Canonical,
  rules: PageRules
): Promise<void> {
  const dir = localPath(config, edition)
  await mkdir(dir, { recursive: true })
  await writeAtomic(path.join(dir, canonicalFileName(edition)), JSON.stringify(canonical, null, 2))
  await writeAtomic(path.join(dir, RULES_FILE), JSON.stringify(rules, null, 2))
}

async function writeAtomic(file: string, text: string): Promise<void> {
  const tmp = `${file}.tmp`
  await writeFile(tmp, text, 'utf8')
  await rename(tmp, file)
}
