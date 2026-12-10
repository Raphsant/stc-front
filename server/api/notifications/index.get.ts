import { StaffNotification } from '../../models/StaffNotification.schema'
import { notificationFilter, pruneStaleJournalAlerts } from '../../utils/notifications'
import { kindDef, presentNotification, visibleKinds, type PresentedNotification } from '../../../shared/notifications'

const MAX_LIMIT = 100

function intParam(v: unknown, fallback: number, min: number, max: number) {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback
}

// GET /api/notifications?kind=a,b&severity=critical,warning&status=all|unread|read&limit=&offset=
// The full list for /notifications. Only kinds the session's role may see.
export default defineEventHandler(async (event) => {
    const { user } = await getUserSession(event)
    const q = getQuery(event)
    const limit = intParam(q.limit, 25, 1, MAX_LIMIT)
    const offset = intParam(q.offset, 0, 0, 100_000)
    // Echoed back so "mark all read" sends exactly the filters of the list on screen.
    const applied = {
        kind: typeof q.kind === 'string' && q.kind ? q.kind : undefined,
        severity: typeof q.severity === 'string' && q.severity ? q.severity : undefined,
    }
    const kinds = visibleKinds(user).map(k => ({ kind: k, label: kindDef(k).label, icon: kindDef(k).icon }))

    const filter = notificationFilter(user, { kind: q.kind, severity: q.severity, status: q.status })
    const asOf = new Date().toISOString()
    if (!filter) return { items: [], total: 0, kinds, asOf, applied }
    if (kinds.some(k => k.kind === 'journal.deletion_requested')) await pruneStaleJournalAlerts()

    const [docs, total] = await Promise.all([
        StaffNotification.find(filter).sort({ occurredAt: -1, _id: -1 }).skip(offset).limit(limit).lean(),
        StaffNotification.countDocuments(filter),
    ])
    const items = docs.map(d => presentNotification(d as any, user)).filter((n): n is PresentedNotification => !!n)
    return { items, total, kinds, asOf, applied }
})
