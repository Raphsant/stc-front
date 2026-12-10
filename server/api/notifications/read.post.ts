import { StaffNotification } from '../../models/StaffNotification.schema'
import { notificationFilter, parseObjectIds } from '../../utils/notifications'

// POST /api/notifications/read
//   { ids: string[], read?: boolean }            mark these read (or unread with read: false)
//   { all: true, before: ISO date, kind?: string, severity?: string }
//       mark every unread one matching the filter, stored up to `before` (the
//       time of the list the person was looking at), as read
// Read state is per staff member; only kinds the role may see are touched.
export default defineEventHandler(async (event) => {
    const { user } = await getUserSession(event)
    const userId = String((user as any)?.id ?? '')
    if (!userId) throw createError({ statusCode: 401, statusMessage: 'Sesión no válida' })

    const body = await readBody(event)
    if (!body || typeof body !== 'object') throw createError({ statusCode: 400, statusMessage: 'Cuerpo inválido' })

    if (body.all === true) {
        // A filter of the wrong type must not widen to "everything".
        for (const k of ['kind', 'severity'] as const) {
            if (body[k] !== undefined && typeof body[k] !== 'string') {
                throw createError({ statusCode: 400, statusMessage: `${k} debe ser texto` })
            }
        }
        const before = typeof body.before === 'string' ? new Date(body.before) : null
        if (!before || Number.isNaN(before.getTime())) {
            throw createError({ statusCode: 400, statusMessage: 'before debe ser una fecha' })
        }
        const filter = notificationFilter(user, { kind: body.kind, severity: body.severity, status: 'unread', before })
        if (!filter) return { updated: 0 }
        const res = await StaffNotification.updateMany(filter, { $addToSet: { readBy: userId } })
        return { updated: res.modifiedCount }
    }

    const ids = parseObjectIds(body.ids, 100)
    if (!ids) throw createError({ statusCode: 400, statusMessage: 'ids debe ser una lista de 1 a 100 ids válidos' })
    if (body.read !== undefined && typeof body.read !== 'boolean') {
        throw createError({ statusCode: 400, statusMessage: 'read debe ser true o false' })
    }

    const filter = notificationFilter(user)
    if (!filter) return { updated: 0 }
    const res = await StaffNotification.updateMany(
        { ...filter, _id: { $in: ids } },
        body.read === false ? { $pull: { readBy: userId } } : { $addToSet: { readBy: userId } },
    )
    return { updated: res.modifiedCount }
})
