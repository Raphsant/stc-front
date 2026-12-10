import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import mongoose from 'mongoose'

// Marking a bitácora entry for deletion notifies the owner; unmarking or deleting it withdraws the notification.

let patch: (e: any) => Promise<any>
let del: (e: any) => Promise<any>
let Bitacora: any
let DiscordUser: any
let StaffNotification: any
let pruneStaleJournalAlerts: (o?: { force?: boolean }) => Promise<number>
const getUserSession = vi.fn()

const staff = { id: 'staff1', username: 'maria', role: 'admin' }
const owner = { id: 'owner1', username: 'raph', role: 'superadmin' }

beforeAll(async () => {
    await mongoose.connect(process.env.MONGODB_URI!)
    ;({ Bitacora } = await import('#server/models/Bitacora.schema'))
    ;({ DiscordUser } = await import('#server/models/DiscordUser.schema'))
    ;({ StaffNotification } = await import('#server/models/StaffNotification.schema'))
    await StaffNotification.init()
    ;({ pruneStaleJournalAlerts } = await import('#server/utils/notifications'))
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
        expect(n.payload).toEqual({ entryId, markId: expect.any(String), discordUserId: '555', discordUsername: 'trader_joe', markedBy: 'maria' })
        const entry = await Bitacora.findById(entryId).lean()
        expect(n.payload.markId).toBe(entry.markedForDeletionId)
        expect(n.dedupeKey).toBe(`journal.deletion_requested:${entryId}:${entry.markedForDeletionId}`)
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

    // The notification is written after the mark is saved; these run the other
    // request inside that gap.
    async function duringNotificationWrite(other: () => Promise<void>) {
        const original = StaffNotification.updateOne.bind(StaffNotification)
        vi.spyOn(StaffNotification, 'updateOne').mockImplementationOnce(async (...args: any[]) => {
            await other()
            return original(...args)
        })
    }

    it('does not leave an alert when the entry is unmarked while the mark is being notified', async () => {
        await duringNotificationWrite(async () => {
            getUserSession.mockResolvedValueOnce({ user: owner })
            await patch({})
        })
        getUserSession.mockResolvedValueOnce({ user: staff })
        await patch({})
        vi.restoreAllMocks()
        expect((await Bitacora.findById(entryId).lean()).markedForDeletion).toBe(false)
        expect(await StaffNotification.countDocuments()).toBe(0)
    })

    it('does not leave an alert when the entry is deleted while the mark is being notified', async () => {
        await duringNotificationWrite(async () => { await del({}) })
        await patch({})
        vi.restoreAllMocks()
        expect(await StaffNotification.countDocuments()).toBe(0)
    })

    it('keeps the newer mark when the entry is unmarked and marked again meanwhile', async () => {
        await duringNotificationWrite(async () => {
            getUserSession.mockResolvedValueOnce({ user: owner })
            await patch({}) // unmark the first mark
            getUserSession.mockResolvedValueOnce({ user: owner })
            await patch({}) // mark again, by someone else
        })
        getUserSession.mockResolvedValueOnce({ user: staff })
        await patch({})
        vi.restoreAllMocks()
        const all = await StaffNotification.find().lean()
        expect(all).toHaveLength(1)
        expect(all[0].payload.markedBy).toBe('raph')
    })

    it('does not remove a newer mark\'s alert when an older mark is withdrawn', async () => {
        await patch({}) // mark t1 (maria)
        const original = StaffNotification.deleteOne.bind(StaffNotification)
        // A new mark lands between the unmark's save and its withdrawal.
        vi.spyOn(StaffNotification, 'deleteOne').mockImplementationOnce(async (...args: any[]) => {
            getUserSession.mockResolvedValueOnce({ user: owner })
            await patch({})
            return original(...args)
        })
        await patch({}) // unmark t1
        vi.restoreAllMocks()
        const all = await StaffNotification.find().lean()
        expect(all).toHaveLength(1)
        expect(all[0].payload.markedBy).toBe('raph')
        expect((await Bitacora.findById(entryId).lean()).markedForDeletionBy).toBe('raph')
    })

    it('keeps the newer alert even when the old and new mark share the same millisecond', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-10T12:00:00Z') })
        try {
            await patch({}) // mark
            const original = StaffNotification.deleteOne.bind(StaffNotification)
            vi.spyOn(StaffNotification, 'deleteOne').mockImplementationOnce(async (...args: any[]) => {
                getUserSession.mockResolvedValueOnce({ user: owner })
                await patch({}) // re-mark at the very same time
                return original(...args)
            })
            await patch({}) // unmark the first mark
        } finally {
            vi.useRealTimers()
            vi.restoreAllMocks()
        }
        expect(await StaffNotification.countDocuments()).toBe(1)
        expect((await Bitacora.findById(entryId).lean()).markedForDeletion).toBe(true)
    })

    it('cleans up an alert whose withdrawal failed, on a later check', async () => {
        await patch({})
        vi.spyOn(StaffNotification, 'deleteOne').mockRejectedValueOnce(new Error('db blip'))
        const err = vi.spyOn(console, 'error').mockImplementation(() => {})
        await patch({}) // unmark: saved, but the withdrawal failed
        vi.restoreAllMocks()
        expect(await StaffNotification.countDocuments()).toBe(1)
        expect(await pruneStaleJournalAlerts({ force: true })).toBe(1)
        expect(await StaffNotification.countDocuments()).toBe(0)
        err.mockRestore()
    })

    it('prunes alerts of deleted or re-marked entries and keeps the current one', async () => {
        const other = await Bitacora.create({ discordUserId: '555', type: 'text', content: 'y', adminId: 'a', adminUsername: 'maria' })
        await patch({}) // current mark on entryId: kept
        await StaffNotification.create([
            { kind: 'journal.deletion_requested', severity: 'warning', source: 'front', dedupeKey: 'old-mark',
              payload: { entryId, markId: 'older' }, occurredAt: new Date(), expiresAt: new Date(Date.now() + 86400_000) },
            { kind: 'journal.deletion_requested', severity: 'warning', source: 'front', dedupeKey: 'unmarked',
              payload: { entryId: String(other._id), markId: 'x' }, occurredAt: new Date(), expiresAt: new Date(Date.now() + 86400_000) },
            { kind: 'journal.deletion_requested', severity: 'warning', source: 'front', dedupeKey: 'gone',
              payload: { entryId: 'a'.repeat(24), markId: 'y' }, occurredAt: new Date(), expiresAt: new Date(Date.now() + 86400_000) },
        ])
        expect(await pruneStaleJournalAlerts({ force: true })).toBe(3)
        expect(await StaffNotification.countDocuments()).toBe(1)
    })

    it('keeps an alert from before mark ids while its entry is still marked', async () => {
        await Bitacora.updateOne({ _id: entryId }, { markedForDeletion: true, markedForDeletionAt: new Date(), markedForDeletionBy: 'maria' })
        await StaffNotification.create({ kind: 'journal.deletion_requested', severity: 'warning', source: 'front', dedupeKey: 'legacy',
            payload: { entryId }, occurredAt: new Date(), expiresAt: new Date(Date.now() + 86400_000) })
        expect(await pruneStaleJournalAlerts({ force: true })).toBe(0)
        await patch({}) // unmark the legacy mark
        expect(await pruneStaleJournalAlerts({ force: true })).toBe(1)
    })

    it('answers 409 instead of marking twice when two marks race', async () => {
        const stale = await Bitacora.findById(entryId)
        await patch({})
        vi.spyOn(Bitacora, 'findById').mockResolvedValueOnce(stale)
        getUserSession.mockResolvedValueOnce({ user: owner })
        await expect(patch({})).rejects.toMatchObject({ statusCode: 409 })
        vi.restoreAllMocks()
        expect(await StaffNotification.countDocuments()).toBe(1)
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
