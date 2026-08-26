import QRCode from 'qrcode'
import { PALETTE } from './geometry'

/** Handing the strip to a phone.
 *
 *  The QR cannot carry the picture — a strip PNG is megabytes and a QR holds a
 *  couple of kilobytes — so it carries a LAN URL instead. The booth machine's
 *  dev server keeps the PNG in memory for half an hour and serves a pickup page
 *  at that URL (see vite-plugins/strip-host.ts). Scan, save, done.
 *
 *  Everything here fails loudly rather than silently: a statically built copy
 *  has no locker to POST to, and the result screen says so instead of drawing a
 *  QR that leads nowhere. */

export interface Handoff {
  /** the pickup page a phone can open */
  url: string
  /** QR of that URL, as a PNG data URL, drawn in the booth's own ink */
  qr: string
  expiresInMs: number
}

export class HandoffUnavailable extends Error {}

interface LockerReply {
  url?: unknown
  expiresInMs?: unknown
}

/** Put the PNG in the booth machine's locker and get its pickup URL back. */
async function stash(png: Blob): Promise<{ url: string; expiresInMs: number }> {
  let response: Response
  try {
    response = await fetch('/api/strip', {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: png,
    })
  } catch {
    throw new HandoffUnavailable('the booth machine is not answering')
  }

  // A static build has no locker: the request falls through to the SPA and
  // comes back as HTML with a cheerful 200. Treat anything but JSON as absent.
  const type = response.headers.get('Content-Type') ?? ''
  if (!response.ok || !type.includes('application/json')) {
    throw new HandoffUnavailable('this copy of the booth has no pickup counter')
  }

  const reply = (await response.json()) as LockerReply
  if (typeof reply.url !== 'string') {
    throw new HandoffUnavailable('the pickup counter answered with nothing')
  }
  return {
    url: reply.url,
    expiresInMs: typeof reply.expiresInMs === 'number' ? reply.expiresInMs : 0,
  }
}

/** Stash the strip and draw the QR that points at it. */
export async function publishStrip(png: Blob): Promise<Handoff> {
  const { url, expiresInMs } = await stash(png)
  const qr = await QRCode.toDataURL(url, {
    margin: 1,
    width: 480,
    errorCorrectionLevel: 'M',
    color: { dark: PALETTE.seal, light: PALETTE.paper },
  })
  return { url, qr, expiresInMs }
}
