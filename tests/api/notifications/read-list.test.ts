import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import mongoose from 'mongoose'

// GET /api/notifications, GET /api/notifications/summary, POST /api/notifications/read

let list: (e: any) => Promise<any>
let summary: (e: any) => Promise<any>
let read: (e: any) => Promise<any>
let StaffNotification: any
let store: (i: any) => Promise<any>
const getUserSession = vi.fn()

const owner = { id: 'owner1', username: 'raph', role: 'superadmin' }
const other = { id: 'owner2', username: 'ana', role: 'superadmin' }
const support = { id: 'sup1', username: 'sup', role: 'admin' }
const as = (user: any) => getUserSession.mockResolvedValue({ user })

const at = (min: number) => new Date(Date.UTC(2026, 11, 1, 10, min))
const order = (i: number) => store({
    kind: 'billing.order_paid', dedupeKey: `o${i}`, occurredAt: at(i),
    payload: { orderId: `ord_${i}`, customerName: `C${i}`, amountCents: 1000, currency: 'USD' },
})
const dispute = (i: number) => store({
    kind: 'billing.dispute_opened', dedupeKey: `d${i}`, occurredAt: at(i),
    payload: { disputeId: `dp_${i}`, orderId: `ord_${i}`, isChargeback: true },
})

beforeAll(async () => {
    await mongoose.connect(process.env.MONGODB_URI!)
    ;({ StaffNotification } = await import('#server/models/StaffNotification.schema'))
    await StaffNotification.init()
    vi.stubGlobal('getUserSession', getUserSession)
    ;({ storeNotification: store } = await import('#server/utils/notifications'))
    list = (await import('#server/api/notifications/index.get')).default as any
    summary = (await import('#server/api/notifications/summary.get')).default as any
    read = (await import('#server/api/notifications/read.post')).default as any
})

afterAll(async () => { await mongoose.disconnect() })

beforeEach(async () => {
    await StaffNotification.deleteMany({})
    getUserSession.mockReset()
    vi.mocked(globalThis.getQuery).mockReset().mockReturnValue({})
    vi.mocked(globalThis.readBody).mockReset()
})

describe('GET /api/notifications', () => {
    it('lists newest first with a total and paginates', async () => {
        for (let i = 0; i < 5; i++) await order(i)
        as(owner)
        vi.mocked(globalThis.getQuery).mockReturnValue({ limit: '2', offset: '1' })
        const res = await list({})
        expect(res.total).toBe(5)
        expect(res.items.map((n: any) => n.link)).toEqual(['/billing/orders/ord_3', '/billing/orders/ord_2'])
        expect(res.kinds.map((k: any) => k.kind)).toContain('billing.order_paid')
        expect(res.applied).toEqual({ kind: undefined, severity: undefined })
        vi.mocked(globalThis.getQuery).mockReturnValue({ kind: 'billing.order_paid', severity: 'info', status: 'unread' })
        expect((await list({})).applied).toEqual({ kind: 'billing.order_paid', severity: 'info' })
    })

    it('clamps limit and ignores junk paging values', async () => {
        for (let i = 0; i < 3; i++) await order(i)
        as(owner)
        vi.mocked(globalThis.getQuery).mockReturnValue({ limit: '100000', offset: '-5' })
        expect((await list({})).items).toHaveLength(3)
        vi.mocked(globalThis.getQuery).mockReturnValue({ limit: 'abc', offset: { $gt: 1 } })
        expect((await list({})).items).toHaveLength(3)
    })

    it('filters by kind, severity and read state', async () => {
        await order(1); await order(2); await dispute(3)
        as(owner)
        vi.mocked(globalThis.getQuery).mockReturnValue({ kind: 'billing.dispute_opened' })
        expect((await list({})).total).toBe(1)
        vi.mocked(globalThis.getQuery).mockReturnValue({ severity: 'critical,warning' })
        expect((await list({})).total).toBe(1)
        vi.mocked(globalThis.getQuery).mockReturnValue({ severity: 'info' })
        expect((await list({})).total).toBe(2)
        vi.mocked(globalThis.getQuery).mockReturnValue({ kind: 'billing.nope' })
        expect((await list({})).total).toBe(0)
        vi.mocked(globalThis.getQuery).mockReturnValue({ severity: 'panic' })
        expect((await list({})).total).toBe(0)
    })

    it('shows nothing to a role without notification scopes', async () => {
        await order(1); await dispute(2)
        as(support)
        vi.mocked(globalThis.getQuery).mockReturnValue({ kind: 'billing.order_paid' })
        expect(await list({})).toMatchObject({ items: [], total: 0, kinds: [] })
    })
})

describe('POST /api/notifications/read', () => {
    it('keeps read state per staff member', async () => {
        await order(1)
        const [doc] = await StaffNotification.find().lean()
        as(owner)
        vi.mocked(globalThis.readBody).mockResolvedValue({ ids: [String(doc._id)] })
        expect(await read({})).toEqual({ updated: 1 })

        vi.mocked(globalThis.getQuery).mockReturnValue({ status: 'read' })
        expect((await list({})).total).toBe(1)
        as(other)
        expect((await list({})).total).toBe(0)
        vi.mocked(globalThis.getQuery).mockReturnValue({ status: 'unread' })
        expect((await list({})).total).toBe(1)
    })

    it('marks unread again', async () => {
        await order(1)
        const [doc] = await StaffNotification.find().lean()
        as(owner)
        vi.mocked(globalThis.readBody).mockResolvedValue({ ids: [String(doc._id)] })
        await read({})
        vi.mocked(globalThis.readBody).mockResolvedValue({ ids: [String(doc._id)], read: false })
        await read({})
        expect((await StaffNotification.findById(doc._id).lean()).readBy).toEqual([])
    })

    const later = () => new Date(Date.now() + 60_000).toISOString()

    it('marks all matching the filter', async () => {
        await order(1); await order(2); await dispute(3)
        as(owner)
        vi.mocked(globalThis.readBody).mockResolvedValue({ all: true, before: later(), kind: 'billing.order_paid' })
        expect(await read({})).toEqual({ updated: 2 })
        vi.mocked(globalThis.readBody).mockResolvedValue({ all: true, before: later() })
        expect(await read({})).toEqual({ updated: 1 })
    })

    it('leaves unread what arrived after the list the person was looking at', async () => {
        await order(1)
        const asOf = new Date().toISOString()
        await new Promise(r => setTimeout(r, 5))
        await dispute(2)
        as(owner)
        vi.mocked(globalThis.readBody).mockResolvedValue({ all: true, before: asOf })
        expect(await read({})).toEqual({ updated: 1 })
        expect(await StaffNotification.countDocuments({ readBy: { $ne: 'owner1' } })).toBe(1)
    })

    it('refuses "mark all" without a time or with filters of the wrong type', async () => {
        await order(1)
        as(owner)
        for (const body of [{ all: true }, { all: true, before: 'soon' }, { all: true, before: later(), kind: { $ne: 'x' } }, { all: true, before: later(), severity: 1 }]) {
            vi.mocked(globalThis.readBody).mockResolvedValueOnce(body)
            await expect(read({})).rejects.toMatchObject({ statusCode: 400 })
        }
        expect(await StaffNotification.countDocuments({ readBy: 'owner1' })).toBe(0)
    })

    it('rejects bad ids and bad flags', async () => {
        as(owner)
        for (const body of [{}, { ids: [] }, { ids: ['x'] }, { ids: [{ $ne: null }] }, { ids: Array(101).fill('a'.repeat(24)) }, 'x']) {
            vi.mocked(globalThis.readBody).mockResolvedValueOnce(body)
            await expect(read({})).rejects.toMatchObject({ statusCode: 400 })
        }
        vi.mocked(globalThis.readBody).mockResolvedValueOnce({ ids: ['a'.repeat(24)], read: 'no' })
        await expect(read({})).rejects.toMatchObject({ statusCode: 400 })
    })

    it('cannot touch kinds the role may not see', async () => {
        await order(1)
        const [doc] = await StaffNotification.find().lean()
        as(support)
        vi.mocked(globalThis.readBody).mockResolvedValue({ ids: [String(doc._id)] })
        expect(await read({})).toEqual({ updated: 0 })
        vi.mocked(globalThis.readBody).mockResolvedValue({ all: true, before: later() })
        expect(await read({})).toEqual({ updated: 0 })
        expect((await StaffNotification.findById(doc._id).lean()).readBy).toEqual([])
    })
})

describe('GET /api/notifications/summary', () => {
    it('groups the burst, keeps alerts individual and counts only alerts for the badge', async () => {
        for (let i = 0; i < 30; i++) await order(i)
        await dispute(40); await dispute(41)
        as(owner)
        const s = await summary({})
        expect(s.unread).toBe(32)
        expect(s.attention).toBe(2)
        expect(s.rows.map((r: any) => (r.type === 'item' ? r.notification.link : r.title))).toEqual([
            '/billing/orders/ord_41', '/billing/orders/ord_40', '30 órdenes nuevas',
        ])
    })

    it('leaves out what this person already read', async () => {
        const { Bitacora } = await import('#server/models/Bitacora.schema')
        const entry = await (Bitacora as any).create({ discordUserId: '123', type: 'text', content: 'x', adminId: 'a',
            adminUsername: 'raph', markedForDeletion: true, markedForDeletionId: 'm1' })
        await store({ kind: 'journal.deletion_requested', dedupeKey: 'j1', actorId: 'owner1',
            payload: { entryId: String(entry._id), markId: 'm1', discordUserId: '123', markedBy: 'raph' } })
        as(owner)
        expect((await summary({})).unread).toBe(0)
        as(other)
        expect((await summary({})).attention).toBe(1)
    })

    it('is empty for a role without notifications', async () => {
        await dispute(1)
        as(support)
        expect(await summary({})).toMatchObject({ unread: 0, attention: 0, rows: [], hiddenRows: 0 })
    })
})
