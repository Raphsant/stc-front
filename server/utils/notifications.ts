import mongoose from 'mongoose'
import { StaffNotification } from '../models/StaffNotification.schema'
import {
    isKind, kindDef, parsePayload, RETENTION_DAYS, SEVERITIES, severityOf, visibleKinds,
    type NotificationKind, type Severity,
} from '../../shared/notifications'

const DAY_MS = 24 * 60 * 60 * 1000

export interface NotificationInput {
    kind: NotificationKind
    dedupeKey: string
    payload: unknown
    occurredAt?: Date
    /** Staff user id that caused it; it starts read for them. */
    actorId?: string
}

export type StoreResult = 'created' | 'duplicate' | { rejected: string }

// Dedupe relies on the unique index on dedupeKey. Mongoose builds it in the
// background on first deploy; writing before it exists could store duplicates
// that then stop the index from being created, so the first write waits for it.
// Mongoose caches a failed init() for good, so a retry builds the indexes itself.
let indexesReady: Promise<unknown> | null = null
function ensureIndexes() {
    indexesReady ??= StaffNotification.init()
        .catch(() => StaffNotification.createIndexes())
        .catch((e: unknown) => {
            indexesReady = null
            throw e
        })
    return indexesReady
}

/** Validates and stores one notification; the same dedupeKey is stored once. */
export async function storeNotification(input: NotificationInput): Promise<StoreResult> {
    if (!isKind(input.kind)) return { rejected: 'unknown kind' }
    const parsed = parsePayload(input.kind, input.payload)
    if (!parsed.ok) return { rejected: parsed.error }

    const occurredAt = input.occurredAt ?? new Date()
    const severity = severityOf(input.kind, parsed.payload)
    await ensureIndexes()
    let res
    try {
        res = await StaffNotification.updateOne(
            { dedupeKey: input.dedupeKey },
            {
                $setOnInsert: {
                    kind: input.kind,
                    severity,
                    source: kindDef(input.kind).source,
                    dedupeKey: input.dedupeKey,
                    payload: parsed.payload,
                    occurredAt,
                    readBy: input.actorId ? [input.actorId] : [],
                    expiresAt: new Date(occurredAt.getTime() + RETENTION_DAYS[severity] * DAY_MS),
                },
            },
            { upsert: true },
        )
    } catch (e: any) {
        // Two deliveries of the same event racing: the loser hits the unique index.
        if (e?.code === 11000) return 'duplicate'
        throw e
    }
    return res.upsertedCount ? 'created' : 'duplicate'
}

/**
 * For events raised inside stc-front: a failing notification must never fail
 * the action that raised it, so errors are logged (without the payload) and swallowed.
 */
export async function emitNotification(input: NotificationInput): Promise<void> {
    try {
        const r = await storeNotification(input)
        if (typeof r === 'object') console.error(`[notifications] ${input.kind} rejected: ${r.rejected}`)
    } catch (e: any) {
        console.error(`[notifications] ${input.kind} not stored: ${e?.message ?? e}`)
    }
}

/** Removes a notification that no longer applies, by its key. */
export async function dismissNotification(dedupeKey: string): Promise<void> {
    try {
        await StaffNotification.deleteOne({ dedupeKey })
    } catch (e: any) {
        console.error(`[notifications] dismiss failed: ${e?.message ?? e}`)
    }
}

/** Removes every deletion-request notification of a bitácora entry (unmarked or deleted). */
export async function dismissJournalDeletion(entryId: string): Promise<void> {
    try {
        await StaffNotification.deleteMany({ kind: 'journal.deletion_requested', 'payload.entryId': entryId })
    } catch (e: any) {
        console.error(`[notifications] dismiss failed: ${e?.message ?? e}`)
    }
}

const csv = (v: unknown): string[] =>
    (Array.isArray(v) ? v : [v]).flatMap(x => (typeof x === 'string' ? x.split(',') : [])).map(s => s.trim()).filter(Boolean)

/**
 * The Mongo filter for what `user` may see, narrowed by the list filters.
 * Unknown or hidden kinds and severities in the query are ignored, never trusted.
 * Returns null when nothing can match (no visible kinds, or a filter that excludes them all).
 */
export function notificationFilter(user: any, query: { kind?: unknown; severity?: unknown; status?: unknown; before?: Date } = {}) {
    const visible = visibleKinds(user)
    const askedKinds = csv(query.kind)
    const kinds = askedKinds.length ? visible.filter(k => askedKinds.includes(k)) : visible
    if (!kinds.length) return null

    const filter: Record<string, unknown> = { kind: { $in: kinds } }

    const askedSev = csv(query.severity)
    if (askedSev.length) {
        const sev = SEVERITIES.filter(s => askedSev.includes(s)) as Severity[]
        if (!sev.length) return null
        filter.severity = { $in: sev }
    }

    // Only what existed when the person looked; stored time, since billing events arrive late.
    if (query.before) filter.createdAt = { $lte: query.before }

    const userId = String(user?.id ?? '')
    if (query.status === 'unread') filter.readBy = { $ne: userId }
    else if (query.status === 'read') filter.readBy = userId
    return filter
}

export function parseObjectIds(v: unknown, max: number): string[] | null {
    if (!Array.isArray(v) || v.length === 0 || v.length > max) return null
    if (!v.every(id => typeof id === 'string' && mongoose.isValidObjectId(id) && /^[a-f\d]{24}$/i.test(id))) return null
    return [...new Set(v as string[])]
}
