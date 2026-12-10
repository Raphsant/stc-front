import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import mongoose from 'mongoose'

// POST /api/notifications/ingest: stc-billing's outbox pushes events here with a shared key.

const config = vi.hoisted(() => ({ notificationsIngestKey: 'secret-key' }))
// useRuntimeConfig is auto-imported from Nuxt, which has no instance here.
vi.mock('#app/nuxt', async (orig) => ({
    ...(await orig<Record<string, unknown>>()),
    useRuntimeConfig: () => config,
}))

let handler: (e: any) => Promise<any>
let StaffNotification: any
const headers: Record<string, string | undefined> = {}

const recent = new Date(Date.now() - 60_000).toISOString()
const ev = (over: Record<string, unknown> = {}) => ({
    dedupeKey: 'ord_1', kind: 'billing.order_paid', occurredAt: recent,
    payload: { orderId: 'ord_1', customerName: 'Ana', amountCents: 4900, currency: 'USD' },
    ...over,
})

beforeAll(async () => {
    await mongoose.connect(process.env.MONGODB_URI!)
    ;({ StaffNotification } = await import('#server/models/StaffNotification.schema'))
    await StaffNotification.init()
    vi.stubGlobal('getHeader', (_e: any, name: string) => headers[name])
    handler = (await import('#server/api/notifications/ingest.post')).default as any
})

afterAll(async () => { await mongoose.disconnect() })

beforeEach(async () => {
    await StaffNotification.deleteMany({})
    config.notificationsIngestKey = 'secret-key'
    headers['x-api-key'] = 'secret-key'
    vi.mocked(globalThis.readBody).mockReset()
})

describe('POST /api/notifications/ingest', () => {
    it('refuses everything while no key is configured', async () => {
        config.notificationsIngestKey = ''
        headers['x-api-key'] = ''
        await expect(handler({})).rejects.toMatchObject({ statusCode: 503 })
    })

    it('refuses a missing or wrong key', async () => {
        headers['x-api-key'] = undefined
        await expect(handler({})).rejects.toMatchObject({ statusCode: 401 })
        headers['x-api-key'] = 'secret-kez'
        await expect(handler({})).rejects.toMatchObject({ statusCode: 401 })
        headers['x-api-key'] = 'short'
        await expect(handler({})).rejects.toMatchObject({ statusCode: 401 })
    })

    it('rejects a malformed batch', async () => {
        for (const body of [null, {}, { events: [] }, { events: 'x' }, { events: Array(101).fill(ev()) }]) {
            vi.mocked(globalThis.readBody).mockResolvedValueOnce(body)
            await expect(handler({})).rejects.toMatchObject({ statusCode: 400 })
        }
    })

    it('stores a valid event with its severity, expiry and only whitelisted fields', async () => {
        vi.mocked(globalThis.readBody).mockResolvedValue({ events: [ev({ payload: { ...ev().payload, email: 'a@b.c' } })] })
        expect(await handler({})).toEqual({ accepted: 1, duplicates: 0, rejected: [] })

        const doc = await StaffNotification.findOne().lean()
        expect(doc.kind).toBe('billing.order_paid')
        expect(doc.severity).toBe('info')
        expect(doc.source).toBe('billing')
        expect(doc.dedupeKey).toBe('billing.order_paid:ord_1')
        expect(doc.payload).toEqual({ orderId: 'ord_1', customerName: 'Ana', amountCents: 4900, currency: 'USD' })
        expect(doc.readBy).toEqual([])
        expect(doc.expiresAt.getTime() - doc.occurredAt.getTime()).toBe(30 * 86400_000)
    })

    it('stores a redelivered event once', async () => {
        vi.mocked(globalThis.readBody).mockResolvedValue({ events: [ev(), ev()] })
        expect(await handler({})).toMatchObject({ accepted: 1, duplicates: 1 })
        expect(await handler({})).toMatchObject({ accepted: 0, duplicates: 2 })
        expect(await StaffNotification.countDocuments()).toBe(1)
    })

    it('lists bad events without failing the good ones', async () => {
        vi.mocked(globalThis.readBody).mockResolvedValue({
            events: [
                ev({ dedupeKey: 'a' }),
                ev({ dedupeKey: 'b', kind: 'billing.nope' }),
                ev({ dedupeKey: 'c', kind: 'journal.deletion_requested' }),
                ev({ dedupeKey: 'd', payload: {} }),
                ev({ dedupeKey: 'e', occurredAt: 'yesterday' }),
                ev({ dedupeKey: 'f', occurredAt: '2999-01-01T00:00:00Z' }),
                ev({ dedupeKey: 'g', occurredAt: '2020' }),
                ev({ dedupeKey: 'h', occurredAt: new Date(Date.now() - 9 * 86400_000).toISOString() }),
                ev({ dedupeKey: '$where' }),
                null,
                'text',
            ],
        })
        const res = await handler({})
        expect(res.accepted).toBe(1)
        expect(res.rejected).toEqual([
            { dedupeKey: 'b', reason: 'unknown kind' },
            { dedupeKey: 'c', reason: 'unknown kind' },
            { dedupeKey: 'd', reason: 'orderId is required' },
            { dedupeKey: 'e', reason: 'invalid occurredAt' },
            { dedupeKey: 'f', reason: 'invalid occurredAt' },
            { dedupeKey: 'g', reason: 'invalid occurredAt' },
            { dedupeKey: 'h', reason: 'invalid occurredAt' },
            { dedupeKey: null, reason: 'invalid dedupeKey' },
            { dedupeKey: null, reason: 'invalid dedupeKey' },
            { dedupeKey: null, reason: 'invalid dedupeKey' },
        ])
    })

    it('keeps alerts for 90 days and picks the severity from the payload', async () => {
        vi.mocked(globalThis.readBody).mockResolvedValue({
            events: [ev({ dedupeKey: 'dp_1', kind: 'billing.dispute_closed', payload: { disputeId: 'dp_1', status: 'lost' } })],
        })
        await handler({})
        const doc = await StaffNotification.findOne().lean()
        expect(doc.severity).toBe('warning')
        expect(doc.expiresAt.getTime() - doc.occurredAt.getTime()).toBe(90 * 86400_000)
    })

    it('has a unique index on dedupeKey and a TTL index on expiresAt', async () => {
        const idx = await StaffNotification.collection.indexes()
        expect(idx.find((i: any) => i.key.dedupeKey)?.unique).toBe(true)
        expect(idx.find((i: any) => i.key.expiresAt)?.expireAfterSeconds).toBe(0)
    })
})
