import mongoose from 'mongoose'
import { dismissNotification, emitNotification } from '../../../../utils/notifications'

export default defineEventHandler(async (event) => {
    const entryId = getRouterParam(event, 'entryId')
    const { user } = await getUserSession(event)
    if (!mongoose.isObjectIdOrHexString(entryId)) throw createError({ statusCode: 400, statusMessage: 'Id de entrada inválido' })

    const entry = await Bitacora.findById(entryId)
    if (!entry) throw createError({ statusCode: 404, statusMessage: 'Entry not found' })

    if ((entry as any).markedForDeletion) {
        // Superadmins can unmark anything; regular admins only their own marks
        const canUnmark =
            isSuperAdmin(user) ||
            (entry as any).markedForDeletionBy === (user as any).username

        if (!canUnmark) throw createError({ statusCode: 403, statusMessage: 'No puedes desmarcar esta entrada' })

        ;(entry as any).markedForDeletion = false
        ;(entry as any).markedForDeletionAt = null
        ;(entry as any).markedForDeletionBy = null
    } else {
        ;(entry as any).markedForDeletion = true
        ;(entry as any).markedForDeletionAt = new Date()
        ;(entry as any).markedForDeletionBy = (user as any).username
    }

    await entry.save()

    // From the stored id, not the URL: the same ObjectId can be written in any letter case.
    const dedupeKey = `journal.deletion_requested:${String(entry._id)}`
    if ((entry as any).markedForDeletion) {
        // Only for the notification text; a failed lookup must not fail the mark.
        const discordUser = await DiscordUser.findById((entry as any).discordUserId).select('username').lean().catch(() => null)
        await emitNotification({
            kind: 'journal.deletion_requested',
            dedupeKey,
            payload: {
                entryId: String(entry._id),
                discordUserId: (entry as any).discordUserId,
                discordUsername: (discordUser as any)?.username,
                markedBy: (user as any).username,
            },
            actorId: (user as any).id,
        })
    } else {
        // Withdrawn: the request no longer needs anyone's attention, and marking it again notifies again.
        await dismissNotification(dedupeKey)
    }

    return entry.toObject()
})
