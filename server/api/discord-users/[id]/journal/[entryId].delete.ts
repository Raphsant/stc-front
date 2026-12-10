import mongoose from 'mongoose'
import { DashBoardLog } from '../../../../models/dashboardLog.schema'
import { dismissNotification } from '../../../../utils/notifications'

export default defineEventHandler(async (event) => {
    const entryId = getRouterParam(event, 'entryId')
    const admin = await requireSuperAdmin(event)
    if (!mongoose.isObjectIdOrHexString(entryId)) throw createError({ statusCode: 400, statusMessage: 'Id de entrada inválido' })

    const entry = await Bitacora.findById(entryId)
    if (!entry) throw createError({ statusCode: 404, statusMessage: 'Entry not found' })

    await DashBoardLog.create({
        userId: (entry as any).discordUserId,
        adminUsername: (admin as any).username,
        logType: ['journal-delete'],
        occurredAt: new Date(),
    })

    await entry.deleteOne()
    await dismissNotification(`journal.deletion_requested:${String(entry._id)}`)
    return { success: true }
})
