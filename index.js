/**
 * dsh-custom-look — Host half（宿主进程半边）
 *
 * 职责：
 *  - 把「壁纸 + 开机动画」的偏好持久化到 $DSH_HOME/storages/dsh-custom-look/state.json
 *  - 保存用户上传的壁纸图片到同目录 wallpapers/
 *  - 通过 loopback HTTP 路由，向浏览器半边提供 state 读写与壁纸字节（含 HTTP Range）
 *
 * 界面渲染（壁纸图层 / 毛玻璃 / 开机动画遮罩）完全在 Client 半边通过
 * ctx.theme.overrideTokens() 与 DOM 完成，这里不碰任何页面标记。
 */
import { createReadStream, createWriteStream, promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = '@dsh-local/dsh-custom-look'

/** 浏览器 HTTP carrier 拥有本插件声明的这些路由。 */
export const inject = ['webServer']

const BASE = '/dsh-custom-look'
const STORE_ID = 'dsh-custom-look'
const MAX_UPLOAD_BYTES = 32 * 1024 * 1024 // 32 MiB
const MAX_JSON_BYTES = 32 * 1024
const IMAGE_EXT = ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp']
const MIME = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
}

const DEFAULT_STATE = {
  wallpaper: {
    enabled: false,
    source: 'preset', // 'preset' | 'upload'
    presetId: 'aurora',
    file: '', // 上传文件名
    fit: 'cover', // 'cover' | 'contain'
    opacity: 70, // 表面不透明度（毛玻璃），25..98
    blur: 20, // 壁纸模糊，0..60
    dim: 10, // 暗化遮罩，-50..70
    history: [],
  },
  boot: {
    enabled: true,
    duration: 3, // 秒，1..10
    showSkip: true,
  },
}

function dshHome() {
  const configured =
    typeof process.env.DSH_HOME === 'string' ? process.env.DSH_HOME.trim() : ''
  if (configured !== '') return path.resolve(configured)
  return path.join(os.homedir(), '.dsh')
}

function storeRoot() {
  return path.join(dshHome(), 'storages', STORE_ID)
}
function statePath() {
  return path.join(storeRoot(), 'state.json')
}
function wallpaperDir() {
  return path.join(storeRoot(), 'wallpapers')
}

function clampInt(value, min, max, fallback) {
  const numeric = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(numeric)) return fallback
  return Math.min(max, Math.max(min, Math.round(numeric)))
}

const HISTORY_LIMIT = 12
function normalizeHistory(raw) {
  if (!Array.isArray(raw)) return []
  const entries = []
  const seen = new Set()
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const key = typeof item.key === 'string' ? item.key.slice(0, 400) : ''
    if (key === '' || seen.has(key)) continue
    seen.add(key)
    entries.push({
      key,
      label: typeof item.label === 'string' ? item.label.slice(0, 120) : key,
      source: item.source === 'upload' ? 'upload' : 'preset',
      file: typeof item.file === 'string' ? path.basename(item.file) : '',
      presetId: typeof item.presetId === 'string' ? item.presetId : '',
      at: Number.isFinite(item.at) ? item.at : 0,
    })
    if (entries.length >= HISTORY_LIMIT) break
  }
  return entries
}

function normalizeState(raw, previous) {
  const base = previous && typeof previous === 'object' ? previous : DEFAULT_STATE
  const merged = {
    ...base,
    ...(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}),
  }
  const wp = merged.wallpaper && typeof merged.wallpaper === 'object' ? merged.wallpaper : {}
  const bt = merged.boot && typeof merged.boot === 'object' ? merged.boot : {}
  return {
    wallpaper: {
      enabled: wp.enabled === true,
      source: wp.source === 'upload' ? 'upload' : 'preset',
      presetId: typeof wp.presetId === 'string' ? wp.presetId : 'aurora',
      file: typeof wp.file === 'string' ? path.basename(wp.file) : '',
      fit: wp.fit === 'contain' ? 'contain' : 'cover',
      opacity: clampInt(wp.opacity, 25, 98, DEFAULT_STATE.wallpaper.opacity),
      blur: clampInt(wp.blur, 0, 60, DEFAULT_STATE.wallpaper.blur),
      dim: clampInt(wp.dim, -50, 70, DEFAULT_STATE.wallpaper.dim),
      history: normalizeHistory(wp.history),
    },
    boot: {
      enabled: bt.enabled !== false,
      duration: clampInt(bt.duration, 1, 10, DEFAULT_STATE.boot.duration),
      showSkip: bt.showSkip !== false,
    },
  }
}

function safeUploadName(raw) {
  const name = typeof raw === 'string' ? raw : ''
  const ext = path.extname(name).toLowerCase()
  if (!IMAGE_EXT.includes(ext)) return null
  const stem = path
    .basename(name, path.extname(name))
    .replace(/[^\w\u4e00-\u9fa5.-]+/g, '_')
    .replace(/^[._]+/, '')
    .slice(0, 48)
  const stamp = Date.now().toString(36)
  return `${stamp}-${stem || 'wallpaper'}${ext}`
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

function sendText(res, status, text) {
  const body = String(text)
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

/** 拒绝跨站写入（CSRF 防护）。无 sec-fetch-site/Origin 头视为本地工具。 */
function isForeignRequest(req) {
  const site = req.headers['sec-fetch-site']
  if (typeof site === 'string' && site === 'cross-site') return true
  const origin = req.headers.origin
  if (typeof origin === 'string' && origin !== '') {
    try {
      const host = new URL(origin).hostname
      if (
        host !== '127.0.0.1' &&
        host !== 'localhost' &&
        host !== '[::1]' &&
        host !== '::1'
      )
        return true
    } catch {
      return true
    }
  }
  return false
}

function readJsonBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        reject(new Error('body-too-large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error)
      }
    })
    req.on('error', reject)
  })
}

function writeBodyToFile(req, target, limit) {
  return new Promise((resolve, reject) => {
    const out = createWriteStream(target)
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      out.destroy()
      req.destroy()
      reject(error)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > limit) {
        fail(new Error('body-too-large'))
        return
      }
      if (!out.write(chunk)) {
        req.pause()
        out.once('drain', () => req.resume())
      }
    })
    req.on('end', () => {
      if (settled) return
      out.end(() => {
        if (settled) return
        settled = true
        resolve(size)
      })
    })
    req.on('error', fail)
    out.on('error', fail)
  })
}

export function apply(ctx) {
  // 能力守卫：Client 半边需要 ctx.theme.overrideTokens；旧版可能只有主题注册表而无覆盖层。
  if (typeof ctx.get === 'function') {
    const theme = ctx.get('theme')
    if (theme !== undefined && typeof theme.overrideTokens !== 'function') {
      ctx.logger?.warn?.(
        '[dsh-custom-look] theme.overrideTokens 缺失：毛玻璃关闭，壁纸仍可用。',
      )
    }
  }

  const stateFile = statePath()
  const uploadDir = wallpaperDir()
  const assetDir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets')
  let state = { ...DEFAULT_STATE }
  let readyPromise = null
  let writeChain = Promise.resolve()

  function ensureReady() {
    if (!readyPromise) {
      readyPromise = (async () => {
        try {
          const text = await fsp.readFile(stateFile, 'utf8')
          state = normalizeState(JSON.parse(text), state)
        } catch (error) {
          if (!error || error.code !== 'ENOENT') {
            ctx.logger?.warn?.(
              `[dsh-custom-look] state 不可读，使用默认值：${error && error.message}`,
            )
          }
        }
        return state
      })()
    }
    return readyPromise
  }

  function persist() {
    const snapshot = `${JSON.stringify(state, null, 2)}\n`
    const run = writeChain.then(async () => {
      await fsp.mkdir(storeRoot(), { recursive: true })
      const temp = `${stateFile}.tmp`
      await fsp.writeFile(temp, snapshot, 'utf8')
      await fsp.rename(temp, stateFile)
    })
    writeChain = run.then(
      () => undefined,
      (error) => {
        ctx.logger?.warn?.(`[dsh-custom-look] state 写入失败：${error && error.message}`)
      },
    )
    return run
  }

  async function resolveWallpaperFile() {
    if (state.wallpaper.source === 'upload' && state.wallpaper.file !== '') {
      const candidate = path.join(uploadDir, path.basename(state.wallpaper.file))
      try {
        const info = await fsp.stat(candidate)
        return info.isFile() ? candidate : null
      } catch {
        return null
      }
    }
    return null
  }

  async function handleState(req, res) {
    await ensureReady()
    if (req.method === 'GET' || req.method === 'HEAD') {
      sendJson(res, 200, state)
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method-not-allowed' })
      return
    }
    if (isForeignRequest(req)) {
      sendJson(res, 403, { error: 'cross-site-write' })
      return
    }
    let patch
    try {
      patch = await readJsonBody(req, MAX_JSON_BYTES)
    } catch {
      sendJson(res, 400, { error: 'bad-json' })
      return
    }
    state = normalizeState(patch, state)
    try {
      await persist()
      sendJson(res, 200, state)
    } catch (error) {
      sendJson(res, 500, { error: String(error && error.message) })
    }
  }

  async function handleUpload(req, res) {
    await ensureReady()
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method-not-allowed' })
      return
    }
    if (isForeignRequest(req)) {
      sendJson(res, 403, { error: 'cross-site-write' })
      return
    }
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const rawName = url.searchParams.get('name') || ''
    const safe = safeUploadName(rawName)
    if (safe === null) {
      sendJson(res, 400, { error: 'unsupported-file-type' })
      return
    }
    try {
      await fsp.mkdir(uploadDir, { recursive: true })
      const target = path.join(uploadDir, safe)
      await writeBodyToFile(req, target, MAX_UPLOAD_BYTES)
      const next = normalizeState(
        {
          wallpaper: {
            enabled: true,
            source: 'upload',
            file: safe,
          },
        },
        state,
      )
      // 追加历史（按 key 去重）
      const entry = {
        key: `upload:${safe}`,
        label: safe,
        source: 'upload',
        file: safe,
        at: Date.now(),
      }
      next.wallpaper.history = [entry].concat(
        next.wallpaper.history.filter((h) => h.key !== entry.key),
      ).slice(0, HISTORY_LIMIT)
      state = next
      await persist()
      sendJson(res, 200, { ok: true, state })
    } catch (error) {
      sendJson(res, 500, { error: String(error && error.message) })
    }
  }

  async function handleWallpaper(req, res) {
    await ensureReady()
    const file = await resolveWallpaperFile()
    if (file === null) {
      sendText(res, 404, 'not-found')
      return
    }
    let info
    try {
      info = await fsp.stat(file)
    } catch {
      sendText(res, 404, 'not-found')
      return
    }
    const ext = path.extname(file).toLowerCase()
    const type = MIME[ext] || 'application/octet-stream'
    const total = info.size
    const range = req.headers.range
    const baseHeaders = {
      'content-type': type,
      'cache-control': 'private, max-age=31536000, immutable',
      'accept-ranges': 'bytes',
    }
    if (range && typeof range === 'string') {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range)
      if (m) {
        let start = m[1] === '' ? 0 : parseInt(m[1], 10)
        let end = m[2] === '' ? total - 1 : parseInt(m[2], 10)
        if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < total) {
          end = Math.min(end, total - 1)
          res.writeHead(206, {
            ...baseHeaders,
            'content-range': `bytes ${start}-${end}/${total}`,
            'content-length': end - start + 1,
          })
          if (req.method === 'HEAD') {
            res.end()
            return
          }
          const stream = createReadStream(file, { start, end })
          stream.on('error', () => res.destroy())
          stream.pipe(res)
          return
        }
      }
    }
    res.writeHead(200, { ...baseHeaders, 'content-length': total })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const stream = createReadStream(file)
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  }

  // 服务插件内置静态资源（如开机动画立绘 assets/boot-hero.png）
  async function handleAsset(req, res) {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const raw = url.searchParams.get('f') || ''
    const name = path.basename(raw)
    if (name === '' || name !== raw) {
      sendText(res, 400, 'bad-request')
      return
    }
    const file = path.join(assetDir, name)
    let info
    try {
      info = await fsp.stat(file)
      if (!info.isFile()) throw new Error('not-file')
    } catch {
      sendText(res, 404, 'not-found')
      return
    }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream'
    res.writeHead(200, {
      'content-type': type,
      'cache-control': 'private, max-age=31536000, immutable',
      'content-length': info.size,
    })
    if (req.method === 'HEAD') {
      res.end()
      return
    }
    const stream = createReadStream(file)
    stream.on('error', () => res.destroy())
    stream.pipe(res)
  }

  ctx.effect(() => {
    const disposers = [
      ctx.webServer.register({ kind: 'exact', path: `${BASE}/state`, handler: handleState }),
      ctx.webServer.register({ kind: 'exact', path: `${BASE}/upload`, handler: handleUpload }),
      ctx.webServer.register({
        kind: 'exact',
        path: `${BASE}/wallpaper`,
        handler: handleWallpaper,
      }),
      ctx.webServer.register({ kind: 'exact', path: `${BASE}/asset`, handler: handleAsset }),
    ]
    return () => {
      for (const dispose of disposers) dispose()
    }
  })
}
