import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import mongoose from 'mongoose'

// Marking a bitácora entry for deletion notifies the owner; unmarking or deleting it withdraws the notification.

let patch: (e: any) => Promise<any>
let del: (e: any) => Promise<any>
let Bitacora: any
let DiscordUser: any
let StaffNotification: any
const getUserSession = vi.fn()

const staff = { id: 'staff1', username: 'maria', role: 'admin' }
const owner = { id: 'owner1', username: 'raph', role: 'superadmin' }

beforeAll(async () => {
    await mongoose.connect(process.env.MONGODB_URI!)
    ;({ Bitacora } = await import('#server/models/Bitacora.schema'))
    ;({ DiscordUser } = await import('#server/models/DiscordUser.schema'))
    ;({ StaffNotification } = await import('#server/models/StaffNotification.schema'))
    await StaffNotification.init()
    vi.stubGlobal('Bitacora', Bitacora)
    vi.stubGlobal('DiscordUser', DiscordUser)
    vi.stubGlobal('getUserSession', getUserSession)
    const roles = await import('#server/utils/roles')
    vi.stubGlobal('isSuperAdmin', roles.isSuperAdmin)
    vi.stubGlobal('requireSuperAdmin', async () => owner)
    patch = (await import('#server/api/discord-users/[id]/journal/[entryId].patch')).default as any
    del = (await import('#server/api/discord-users/[id]/journal/[entryId].delete')).default as any
})

afterAll(async () => { await mongoose.disconnect() })

let entryId: string
beforeEach(async () => {
    await Promise.all(Object.values(mongoose.connection.collections).map(c => c.deleteMany({})))
    await DiscordUser.create({ _id: '555', username: 'trader_joe' })
    const e = await Bitacora.create({ discordUserId: '555', type: 'text', content: 'x', adminId: 'a', adminUsername: 'maria' })
    entryId = String(e._id)
    vi.mocked(globalThis.getRouterParam).mockReset().mockReturnValue(entryId)
    getUserSession.mockReset().mockResolvedValue({ user: staff })
})

describe('bitácora deletion requests', () => {
    it('notifies when an entry is marked, already read by whoever marked it', async () => {
        await patch({})
        const n = await StaffNotification.findOne().lean()
        expect(n.kind).toBe('journal.deletion_requested')
        expect(n.severity).toBe('warning')
        expect(n.payload).toEqual({ entryId, discordUserId: '555', discordUsername: 'trader_joe', markedBy: 'maria' })
        expect(n.readBy).toEqual(['staff1'])
    })

    it('withdraws the notification when unmarked, and notifies again on a new mark', async () => {
        await patch({})
        await patch({})
        expect(await StaffNotification.countDocuments()).toBe(0)
        await patch({})
        expect(await StaffNotification.countDocuments()).toBe(1)
    })

    it('withdraws it even when the id in the URL is written in another letter case', async () => {
        vi.mocked(globalThis.getRouterParam).mockReturnValue(entryId.toUpperCase())
        await patch({})
        vi.mocked(globalThis.getRouterParam).mockReturnValue(entryId)
        await patch({})
        expect(await StaffNotification.countDocuments()).toBe(0)
    })

    it('answers 400 to a malformed entry id', async () => {
        vi.mocked(globalThis.getRouterParam).mockReturnValue('not-an-id')
        await expect(patch({})).rejects.toMatchObject({ statusCode: 400 })
        await expect(del({})).rejects.toMatchObject({ statusCode: 400 })
    })

    it('withdraws the notification when the entry is deleted', async () => {
        await patch({})
        await del({})
        expect(await StaffNotification.countDocuments()).toBe(0)
    })

    it('still marks the entry when the notification cannot be stored', async () => {
        const spy = vi.spyOn(StaffNotification, 'updateOne').mockRejectedValueOnce(new Error('db down'))
        const err = vi.spyOn(console, 'error').mockImplementation(() => {})
        const res = await patch({})
        expect(res.markedForDeletion).toBe(true)
        expect(err).toHaveBeenCalledWith(expect.stringContaining('not stored: db down'))
        spy.mockRestore(); err.mockRestore()
    })
})
