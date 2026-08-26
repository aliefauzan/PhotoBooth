/** The counter wall.
 *
 *  Every sealed strip leaves a small copy of itself behind so the front door can
 *  show what the booth has been printing. Deliberately local: the wall lives in
 *  this browser's localStorage and never leaves the device — no account, no
 *  upload, and one button on the landing page wipes it.
 *
 *  Only thumbnails are kept. A full strip is megabytes; localStorage gives us a
 *  handful, so entries are small JPEGs and the oldest fall off the end. */

const KEY = 'paper-booth.wall.v1'
const MAX_ENTRIES = 8

export interface WallEntry {
  id: string
  /** small JPEG data URL of the whole strip */
  thumb: string
  /** what the walker wrote on the strip; may be empty */
  caption: string
  /** the layout it was arranged in, e.g. "Contact Sheet" */
  layoutLabel: string
  plates: number
  /** epoch ms */
  takenAt: number
}

function isEntry(value: unknown): value is WallEntry {
  if (typeof value !== 'object' || value === null) return false
  const e = value as Record<string, unknown>
  return (
    typeof e.id === 'string' &&
    typeof e.thumb === 'string' &&
    e.thumb.startsWith('data:image/') &&
    typeof e.caption === 'string' &&
    typeof e.layoutLabel === 'string' &&
    typeof e.plates === 'number' &&
    typeof e.takenAt === 'number'
  )
}

/** Newest first. Anything unreadable is treated as an empty wall rather than an
 *  error — a corrupt entry should never keep the landing page from rendering. */
export function loadWall(): WallEntry[] {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isEntry).slice(0, MAX_ENTRIES)
  } catch {
    return []
  }
}

/** Pin a strip to the wall and return the new wall. Storage is finite: if the
 *  write is refused, the oldest entries are dropped until it fits, and if even
 *  one entry will not fit the wall is left as it was. */
export function rememberStrip(entry: WallEntry): WallEntry[] {
  let wall = [entry, ...loadWall().filter((e) => e.id !== entry.id)].slice(0, MAX_ENTRIES)
  while (wall.length > 0) {
    try {
      window.localStorage.setItem(KEY, JSON.stringify(wall))
      return wall
    } catch {
      wall = wall.slice(0, -1)
    }
  }
  return loadWall()
}

export function forgetWall(): void {
  try {
    window.localStorage.removeItem(KEY)
  } catch {
    // a browser that refuses to forget is not worth an error screen
  }
}

/** "just now" / "14 minutes ago" / "3 days ago" — good enough for a wall, and
 *  no dependency to keep in step. */
export function sinceLabel(takenAt: number, now: number): string {
  const seconds = Math.max(0, Math.round((now - takenAt) / 1000))
  if (seconds < 90) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} minutes ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return hours === 1 ? 'an hour ago' : `${hours} hours ago`
  const days = Math.round(hours / 24)
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`
  const weeks = Math.round(days / 7)
  if (weeks < 5) return weeks === 1 ? 'last week' : `${weeks} weeks ago`
  return 'a while back'
}
