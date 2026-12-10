import { StaffNotification } from '../../models/StaffNotification.schema'
import { notificationFilter, pruneStaleJournalAlerts } from '../../utils/notifications'
import { buildPanel, kindDef, visibleKinds, presentNotification, type KindCount, type NotificationKind, type PresentedNotification } from '../../../shared/notifications'

// GET /api/notifications/summary  →  the bell: unread counts and the grouped panel rows.
export default defineEventHandler(async (event) => {
    const { user } = await getUserSession(event)
    // Before the queries: "mark all read" must not reach anything stored while they run.
    const asOf = new Date()
    const filter = notificationFilter(user, { status: 'unread' })
    if (!filter) return buildPanel([], [], asOf)
    if (visibleKinds(user).includes('journal.deletion_requested')) await pruneStaleJournalAlerts()

    const counts = await StaffNotification.aggregate<KindCount & { _id: NotificationKind }>([
        { $match: filter },
        {
            $group: {
                _id: '$kind',
                count: { $sum: 1 },
                attention: { $sum: { $cond: [{ $in: ['$severity', ['critical', 'warning']] }, 1, 0] } },
                latestAt: { $max: '$occurredAt' },
            },
        },
    ])
    const kindCounts = counts.map(c => ({ ...c, kind: c._id }))

    // Only kinds shown one by one need their documents; collapsed ones are a single row.
    const expanded = kindCounts.filter(c => c.count <= kindDef(c.kind).collapseAfter)
    const docs = await Promise.all(expanded.map(c =>
        StaffNotification.find({ ...filter, kind: c.kind })
            .sort({ occurredAt: -1 })
            .limit(kindDef(c.kind).collapseAfter)
            .lean(),
    ))
    const items = docs.flat()
        .map(d => presentNotification(d as any, user))
        .filter((n): n is PresentedNotification => !!n)

    return buildPanel(kindCounts, items, asOf)
})
