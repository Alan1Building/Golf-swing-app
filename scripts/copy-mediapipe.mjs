// Copies MediaPipe's WebAssembly runtime into public/ so the app serves it
// itself (no third-party CDN at runtime). Runs before `dev` and `build`.
import { cpSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const from = resolve(root, 'node_modules/@mediapipe/tasks-vision/wasm')
const to = resolve(root, 'public/mediapipe/wasm')

mkdirSync(to, { recursive: true })
cpSync(from, to, { recursive: true })
console.log('Copied MediaPipe wasm to public/mediapipe/wasm')

// ONNX Runtime Web's WebAssembly files, for club detection (src/lib/club.ts).
const ortFrom = resolve(root, 'node_modules/onnxruntime-web/dist')
const ortTo = resolve(root, 'public/ort')
mkdirSync(ortTo, { recursive: true })
// The default onnxruntime-web bundle (WebGPU + WebAssembly) only needs this binary.
cpSync(resolve(ortFrom, 'ort-wasm-simd-threaded.jsep.wasm'), resolve(ortTo, 'ort-wasm-simd-threaded.jsep.wasm'))
console.log('Copied ONNX Runtime wasm to public/ort')
