import type { Connect, Plugin, ViteDevServer, PreviewServer } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { networkInterfaces } from 'node:os'

/** The phone handoff.
 *
 *  Paper Booth has no backend, but a QR code has to point somewhere a phone can
 *  actually reach — a data URL of a 4 MB strip will never fit in a QR, and a
 *  blob: URL only exists inside the laptop's browser. So the dev server keeps a
 *  small in-memory locker: the page POSTs the finished PNG, gets back a LAN URL,
 *  and draws that into the QR.
 *
 *  Deliberately in-memory and short-lived — nothing about a booth session should
 *  outlive the session. Strips are dropped after STRIP_TTL_MS, and only the last
 *  MAX_STRIPS are kept whatever the clock says. Restart the server and the
 *  locker is empty.
 *
 *  This runs in `vite dev` and `vite preview` only. A statically built copy has
 *  no server, so the QR button reports that instead of pretending. */

const MAX_STRIPS = 24
const STRIP_TTL_MS = 30 * 60 * 1000
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024

interface StoredStrip {
  png: Buffer
  storedAt: number
}

const strips = new Map<string, StoredStrip>()

function sweep() {
  const cutoff = Date.now() - STRIP_TTL_MS
  for (const [id, strip] of strips) {
    if (strip.storedAt < cutoff) strips.delete(id)
  }
  while (strips.size > MAX_STRIPS) {
    const oldest = strips.keys().next()
    if (oldest.done) break
    strips.delete(oldest.value)
  }
}

function newId(): string {
  // short enough to keep the QR sparse, random enough that a strip is not
  // guessable by someone else on the same network
  return Array.from({ length: 12 }, () =>
    'abcdefghijkmnpqrstuvwxyz23456789'.charAt(Math.floor(Math.random() * 32)),
  ).join('')
}

/** The address a phone on the same network can dial. `localhost` is the one
 *  answer that never works from another device, so prefer a real LAN IPv4 and
 *  fall back to the Host header the laptop used. */
function lanHost(req: IncomingMessage, fallbackPort: number): string {
  const host = req.headers.host ?? ''
  const port = host.includes(':') ? host.slice(host.lastIndexOf(':') + 1) : String(fallbackPort)
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family !== 'IPv4' || address.internal) continue
      return `${address.address}:${port}`
    }
  }
  return host || `localhost:${port}`
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_UPLOAD_BYTES) {
        reject(new Error('strip too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const payload = JSON.stringify(body)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  res.end(payload)
}

/** The page the phone lands on: the strip, big, with one save button under it.
 *  Plain inline HTML — it is served by the dev middleware, not by the app. */
function pickupPage(id: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Your Paper Booth strip</title>
<style>
  :root { color-scheme: light; }
  body {
    margin: 0; padding: 24px 16px 48px;
    background: #FDF2DE; color: #1D1D1D;
    font-family: system-ui, sans-serif; text-align: center;
  }
  h1 { font-family: Georgia, serif; font-weight: 600; font-size: 1.35rem; margin: 0 0 4px; }
  p { color: #58453E; font-size: 0.9rem; margin: 0 0 20px; }
  img { max-width: min(420px, 100%); height: auto; box-shadow: 0 18px 40px -22px rgba(88,69,62,0.55); }
  a.save {
    display: inline-flex; align-items: center; justify-content: center;
    min-height: 48px; margin-top: 24px; padding: 0 32px;
    border-radius: 999px; background: #6E2D26; color: #FDF2DE;
    font-weight: 600; letter-spacing: 0.02em; text-decoration: none;
  }
  small { display: block; margin-top: 16px; color: #8F8B88; }
</style>
</head>
<body>
  <h1>Your strip is here</h1>
  <p>Straight off the booth — save it before the darkroom closes.</p>
  <img src="/s/${id}.png" alt="Your photo strip">
  <a class="save" href="/s/${id}.png" download="paper-booth-strip.png">Save the PNG</a>
  <small>On iPhone you can also press and hold the strip, then Save to Photos.</small>
</body>
</html>`
}

const PICKUP = /^\/s\/([a-z2-9]{12})(\.png)?$/

function middleware(port: () => number): Connect.NextHandleFunction {
  return (req, res, next) => {
    const url = (req.url ?? '').split('?')[0]

    if (url === '/api/strip' && req.method === 'POST') {
      readBody(req)
        .then((png) => {
          if (png.length === 0) {
            sendJson(res, 400, { error: 'empty strip' })
            return
          }
          sweep()
          const id = newId()
          strips.set(id, { png, storedAt: Date.now() })
          sendJson(res, 201, {
            id,
            url: `http://${lanHost(req, port())}/s/${id}`,
            expiresInMs: STRIP_TTL_MS,
          })
        })
        .catch(() => sendJson(res, 413, { error: 'strip too large' }))
      return
    }

    const pickup = PICKUP.exec(url)
    if (pickup && (req.method === 'GET' || req.method === 'HEAD')) {
      sweep()
      const strip = strips.get(pickup[1])
      if (!strip) {
        res.statusCode = 404
        res.setHeader('Content-Type', 'text/plain')
        res.end('That strip has already been swept off the counter.')
        return
      }
      if (pickup[2]) {
        res.statusCode = 200
        res.setHeader('Content-Type', 'image/png')
        res.setHeader('Content-Length', String(strip.png.length))
        res.setHeader('Cache-Control', 'no-store')
        res.end(req.method === 'HEAD' ? undefined : strip.png)
        return
      }
      const page = pickupPage(pickup[1])
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      res.setHeader('Cache-Control', 'no-store')
      res.end(req.method === 'HEAD' ? undefined : page)
      return
    }

    next()
  }
}

export function stripHost(): Plugin {
  let resolvedPort = 5173
  const port = () => resolvedPort

  return {
    name: 'paper-booth-strip-host',
    apply: (_config, env) => env.command === 'serve',
    configureServer(server: ViteDevServer) {
      resolvedPort = server.config.server.port ?? resolvedPort
      server.middlewares.use(middleware(port))
    },
    configurePreviewServer(server: PreviewServer) {
      resolvedPort = server.config.preview.port ?? resolvedPort
      server.middlewares.use(middleware(port))
    },
  }
}
