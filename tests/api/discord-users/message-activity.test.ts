import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import mongoose from 'mongoose'

let MessageActivity: any

beforeAll(async () => {
    await mongoose.connect(process.env.MONGODB_URI!)
    //@ts-ignore
    ;({ MessageActivity } = await import('#server/models/MessageActivity.schema'))
    await MessageActivity.syncIndexes()
})

afterAll(async () => {
    await mongoose.disconnect()
})

beforeEach(async () => {
    await Promise.all(
        Object.values(mongoose.connection.collections).map(c => c.deleteMany({}))
    )
})

describe('MessageActivity model', () => {
    it('upserts a new bucket row', async () => {
        const date = new Date('2025-04-01T00:00:00.000Z')
        await MessageActivity.updateOne(
            { userId: 'u1', date, channelId: 'c1' },
            {
                $inc: { count: 1, charSum: 10 },
                $set: { lastMessageAt: new Date(), channelName: 'general' },
            },
            { upsert: true },
        )

        const row = await MessageActivity.findOne({ userId: 'u1' })
        expect(row).toBeTruthy()
        expect(row.count).toBe(1)
        expect(row.charSum).toBe(10)
        expect(row.channelName).toBe('general')
    })

    it('increments an existing bucket on repeat upsert', async () => {
        const date = new Date('2025-04-01T00:00:00.000Z')
        const key = { userId: 'u2', date, channelId: 'c1' }

        for (let i = 0; i < 3; i++) {
            await MessageActivity.updateOne(
                key,
                { $inc: { count: 1, charSum: 5 }, $set: { lastMessageAt: new Date() } },
                { upsert: true },
            )
        }

        const row = await MessageActivity.findOne(key)
        expect(row.count).toBe(3)
        expect(row.charSum).toBe(15)
    })

    it('enforces compound uniqueness on (userId, date, channelId)', async () => {
        const date = new Date('2025-04-01T00:00:00.000Z')
        await MessageActivity.create({ userId: 'u3', date, channelId: 'c1', count: 1 })

        await expect(
            MessageActivity.create({ userId: 'u3', date, channelId: 'c1', count: 1 }),
        ).rejects.toThrow()
    })
})
