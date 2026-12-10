import mongoose from 'mongoose'
import { dismissNotification, emitNotification } from '../../../../utils/notifications'

// One notification per mark, keyed by its time, so a late write from an old mark
// can be told apart from a newer one.
const deletionKey = (id: string, markedAt: Date) => `journal.deletion_requested:${id}:${markedAt.getTime()}`

// PATCH /api/discord-users/:id/journal/:entryId  →  toggles the entry's deletion mark.
export default defineEventHandler(async (event) => {
    const entryId = getRouterParam(event, 'entryId')
    const { user } = await getUserSession(event)
    if (!mongoose.isObjectIdOrHexString(entryId)) throw createError({ statusCode: 400, statusMessage: 'Id de entrada inválido' })

    const entry = await Bitacora.findById(entryId)
    if (!entry) throw createError({ statusCode: 404, statusMessage: 'Entry not found' })
    // From the stored id, not the URL: the same ObjectId can be written in any letter case.
    const id = String(entry._id)

    // Each transition only applies if the entry is still in the state read above,
    // so two requests at once cannot both mark it or undo a newer mark.
    const changed = () => createError({ statusCode: 409, statusMessage: 'La entrada cambió mientras tanto; recarga la página' })

    if ((entry as any).markedForDeletion) {
        // Superadmins can unmark anything; regular admins only their own marks
        const canUnmark =
            isSuperAdmin(user) ||
            (entry as any).markedForDeletionBy === (user as any).username

        if (!canUnmark) throw createError({ statusCode: 403, statusMessage: 'No puedes desmarcar esta entrada' })

        const previousMark: Date = (entry as any).markedForDeletionAt
        const updated = await Bitacora.findOneAndUpdate(
            { _id: entry._id, markedForDeletion: true, markedForDeletionAt: previousMark },
            { $set: { markedForDeletion: false, markedForDeletionAt: null, markedForDeletionBy: null } },
            { returnDocument: 'after' },
        )
        if (!updated) throw changed()

        // Withdraw only this mark's request; a newer mark keeps its own.
        if (previousMark) await dismissNotification(deletionKey(id, previousMark))
        return updated.toObject()
    }

    const markedAt = new Date()
    const updated = await Bitacora.findOneAndUpdate(
        { _id: entry._id, markedForDeletion: { $ne: true } },
        { $set: { markedForDeletion: true, markedForDeletionAt: markedAt, markedForDeletionBy: (user as any).username } },
        { returnDocument: 'after' },
    )
    if (!updated) throw changed()

    const dedupeKey = deletionKey(id, markedAt)
    // Only for the notification text; a failed lookup must not fail the mark.
    const discordUser = await DiscordUser.findById((entry as any).discordUserId).select('username').lean().catch(() => null)
    await emitNotification({
        kind: 'journal.deletion_requested',
        dedupeKey,
        payload: {
            entryId: id,
            discordUserId: (entry as any).discordUserId,
            discordUsername: (discordUser as any)?.username,
            markedBy: (user as any).username,
        },
        actorId: (user as any).id,
    })
    // An unmark or delete may have finished while this was being written; its
    // withdrawal then found nothing. If this mark is no longer current, withdraw
    // it here. (Unmark/delete change the entry first and withdraw after, so one
    // of the two always sees the other.)
    const stillMarked = await Bitacora.exists({ _id: entry._id, markedForDeletion: true, markedForDeletionAt: markedAt })
        .catch(() => true)
    if (!stillMarked) await dismissNotification(dedupeKey)

    return updated.toObject()
})
