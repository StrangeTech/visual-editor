import path from 'node:path'
import { fileURLToPath } from 'node:url'

/** The repo root, which holds `.fixtures/website`. */
export const repoDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
