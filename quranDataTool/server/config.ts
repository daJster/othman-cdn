import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export type Config = {
  port: number
  remoteBase: string
  localRoot: string | null
  workspaceRoot: string
  exportRoot: string
}

type UserConfig = Partial<{
  port: number
  remoteBase: string
  localRoot: string | null
  workspaceRoot: string
  exportRoot: string
}>

export function loadConfig(): Config {
  const file = path.join(ROOT, 'quranDataTool.config.json')
  const user: UserConfig = existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as UserConfig)
    : {}

  const resolveLocal = (p: string) => path.resolve(ROOT, p)

  return {
    port: user.port ?? 8787,
    remoteBase: (user.remoteBase ?? 'https://cdn.kuttab-othman.workers.dev').replace(/\/$/, ''),
    localRoot: user.localRoot ? resolveLocal(user.localRoot) : null,
    workspaceRoot: resolveLocal(user.workspaceRoot ?? 'data/workspace'),
    exportRoot: resolveLocal(user.exportRoot ?? 'exports'),
  }
}
