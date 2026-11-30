// Downloads the body tracking models the repository doesn't carry into
// public/models/, so the app serves them itself. Runs before `dev` and
// `build`, and skips files that are already there and match.
//
// Each model is MediaPipe's (Apache 2.0). They are mirrored as assets of this
// repository's `models-v1` GitHub release, with Google's own copy as the
// fallback. The checksums make sure both give the same file.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dir = resolve(root, 'public/models')
const RELEASE = 'https://github.com/Alan1Building/Golf-swing-app/releases/download/models-v1'
const GOOGLE = 'https://storage.googleapis.com/mediapipe-models'

const MODELS = [
  {
    file: 'pose_landmarker_heavy.task',
    sha256: '64437af838a65d18e5ba7a0d39b465540069bc8aae8308de3e318aad31fcbc7b',
    urls: [`${RELEASE}/pose_landmarker_heavy.task`, `${GOOGLE}/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task`],
  },
]

const sha = (buf) => createHash('sha256').update(buf).digest('hex')

mkdirSync(dir, { recursive: true })
let failed = false
for (const m of MODELS) {
  const path = resolve(dir, m.file)
  if (existsSync(path) && sha(readFileSync(path)) === m.sha256) continue
  let ok = false
  for (const url of m.urls) {
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const buf = Buffer.from(await res.arrayBuffer())
      if (sha(buf) !== m.sha256) throw new Error('checksum mismatch')
      writeFileSync(path, buf)
      console.log(`Downloaded ${m.file} from ${new URL(url).host}`)
      ok = true
      break
    } catch (err) {
      console.warn(`Could not get ${m.file} from ${url}: ${err.message}`)
    }
  }
  if (!ok) failed = true
}
if (failed) {
  console.error('The heavy pose model is missing, so the app will fall back to the full pose model.')
  // A deploy must not ship without it; a local dev server can carry on.
  if (process.env.CI) process.exitCode = 1
}
