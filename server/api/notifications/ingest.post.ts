import { timingSafeEqual } from 'node:crypto'
import { storeNotification } from '../../utils/notifications'
import { isKind, kindDef } from '../../../shared/notifications'

const MAX_EVENTS = 100
// 100 events of whitelisted fields fit in a few dozen KB; refuse anything far bigger before reading it.
const MAX_BYTES = 512 * 1024
const DEDUPE_RE = /^[\w.:-]{1,200}$/
// stc-billing drops events older than a week; anything far in the future is a clock bug.
// An older event would also expire on arrival and come back as new on every redelivery.
const MAX_FUTURE_MS = 5 * 60 * 1000
const MAX_AGE_MS = 8 * 24 * 60 * 60 * 1000
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/

function keyMatches(given: unknown, expected: string) {
    if (typeof given !== 'string') return false
    const a = Buffer.from(given)
    const b = Buffer.from(expected)
    return a.length === b.length && timingSafeEqual(a, b)
}

// POST /api/notifications/ingest  (no session: stc-billing's staff_events outbox)
//   header x-api-key: NUXT_NOTIFICATIONS_INGEST_KEY
//   { events: [{ dedupeKey, kind, occurredAt, payload }] }
// Always answers 200 for a well-formed batch and lists per-event rejections,
// so one bad event never makes the sender retry the whole batch forever.
export default defineEventHandler(async (event) => {
    const expected = String(useRuntimeConfig().notificationsIngestKey || '')
    if (!expected) throw createError({ statusCode: 503, statusMessage: 'Ingest not configured' })
    if (!keyMatches(getHeader(event, 'x-api-key'), expected)) {
        throw createError({ statusCode: 401, statusMessage: 'Invalid API key' })
    }

    // readBody buffers the whole request, so the size is checked first. stc-billing
    // sends JSON with a Content-Length; a body without one (chunked) is refused.
    const length = Number(getHeader(event, 'content-length'))
    if (!Number.isFinite(length) || getHeader(event, 'content-length') === undefined) {
        throw createError({ statusCode: 411, statusMessage: 'Content-Length required' })
    }
    if (length > MAX_BYTES) throw createError({ statusCode: 413, statusMessage: `Body larger than ${MAX_BYTES} bytes` })

    const body = await readBody(event)
    const events = body?.events
    if (!Array.isArray(events) || events.length === 0 || events.length > MAX_EVENTS) {
        throw createError({ statusCode: 400, statusMessage: `events must be an array of 1 to ${MAX_EVENTS} items` })
    }

    let accepted = 0
    let duplicates = 0
    const rejected: { dedupeKey: string | null; reason: string }[] = []
    const now = Date.now()

    for (const e of events) {
        const dedupeKey = typeof e?.dedupeKey === 'string' && DEDUPE_RE.test(e.dedupeKey) ? e.dedupeKey : null
        const reject = (reason: string) => rejected.push({ dedupeKey, reason })
        if (!dedupeKey) { reject('invalid dedupeKey'); continue }
        if (!isKind(e.kind) || kindDef(e.kind).source !== 'billing') { reject('unknown kind'); continue }
        // Type and format first: new Date() on an arbitrary JSON object can throw.
        if (typeof e.occurredAt !== 'string' || !ISO_RE.test(e.occurredAt)) { reject('invalid occurredAt'); continue }
        const occurredAt = new Date(e.occurredAt)
        if (Number.isNaN(occurredAt.getTime()) || occurredAt.getTime() > now + MAX_FUTURE_MS || occurredAt.getTime() < now - MAX_AGE_MS) {
            reject('invalid occurredAt'); continue
        }

        // Keys are namespaced by kind so two kinds can never collide on the same id.
        const r = await storeNotification({ kind: e.kind, dedupeKey: `${e.kind}:${dedupeKey}`, payload: e.payload, occurredAt })
        if (r === 'created') accepted++
        else if (r === 'duplicate') duplicates++
        else reject(r.rejected)
    }

    return { accepted, duplicates, rejected }
})
