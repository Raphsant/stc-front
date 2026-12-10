import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import mongoose from 'mongoose'

let handler: (event: any) => Promise<any>
let MessageActivity: any

beforeAll(async () => {
    await mongoose.connect(process.env.MONGODB_URI!)

    //@ts-ignore
    ;({ MessageActivity } = await import('#server/models/MessageActivity.schema'))
    vi.stubGlobal('MessageActivity', MessageActivity)

    const mod = await import('#server/api/discord-users/[id]/activity.get')
    handler = mod.default as any
})

afterAll(async () => {
    await mongoose.disconnect()
})

beforeEach(async () => {
    await Promise.all(
        Object.values(mongoose.connection.collections).map(c => c.deleteMany({}))
    )
    vi.mocked(globalThis.getRouterParam).mockReset()
})

function utcDay(daysAgo: number): Date {
    const now = new Date()
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    return new Date(today.getTime() - daysAgo * 86400000)
}

async function seedActivity(userId: string, daysAgo: number, channelId: string, count: number, channelName?: string) {
    const date = utcDay(daysAgo)
    return MessageActivity.create({
        userId,
        date,
        channelId,
        channelName,
        count,
        charSum: count * 20,
        lastMessageAt: new Date(date.getTime() + 12 * 60 * 60 * 1000),
    })
}

describe('GET /api/discord-users/:id/activity', () => {
    it('returns a 90-day daily series with zero-filled days', async () => {
        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-a')
        const result = await handler({})

        expect(result.daily).toHaveLength(90)
        expect(result.daily.every((d: any) => d.count === 0)).toBe(true)
    })

    it('aggregates counts by day across channels', async () => {
        await seedActivity('u-a', 1, 'c1', 3, 'general')
        await seedActivity('u-a', 1, 'c2', 2, 'trading')
        await seedActivity('u-a', 5, 'c1', 7, 'general')

        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-a')
        const result = await handler({})

        const oneDayAgo = result.daily[result.daily.length - 2]
        const fiveDaysAgo = result.daily[result.daily.length - 6]
        expect(oneDayAgo.count).toBe(5)
        expect(fiveDaysAgo.count).toBe(7)
    })

    it('returns channel breakdown sorted by count desc', async () => {
        await seedActivity('u-b', 2, 'c1', 3, 'general')
        await seedActivity('u-b', 2, 'c2', 10, 'trading')
        await seedActivity('u-b', 3, 'c1', 2, 'general')

        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-b')
        const result = await handler({})

        expect(result.byChannel[0].channelId).toBe('c2')
        expect(result.byChannel[0].count).toBe(10)
        expect(result.byChannel[1].channelId).toBe('c1')
        expect(result.byChannel[1].count).toBe(5)
    })

    it('computes totals across last7, last30, prev30, lifetime', async () => {
        await seedActivity('u-c', 1, 'c1', 5)
        await seedActivity('u-c', 10, 'c1', 3)
        await seedActivity('u-c', 40, 'c1', 7)
        await seedActivity('u-c', 200, 'c1', 100)

        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-c')
        const result = await handler({})

        expect(result.totals.last7).toBe(5)
        expect(result.totals.last30).toBe(8)
        expect(result.totals.prev30).toBe(7)
        expect(result.totals.lifetime).toBe(115)
    })

    it('returns lastMessageAt from most recent row', async () => {
        await seedActivity('u-d', 20, 'c1', 2)
        await seedActivity('u-d', 2, 'c1', 1)

        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-d')
        const result = await handler({})

        expect(result.lastMessageAt).toBeTruthy()
        const lastMessageTime = new Date(result.lastMessageAt).getTime()
        const twoDaysAgoMidnight = utcDay(2).getTime()
        expect(lastMessageTime).toBeGreaterThanOrEqual(twoDaysAgoMidnight)
    })

    it('scopes activity to the requested user', async () => {
        await seedActivity('u-e', 1, 'c1', 5)
        await seedActivity('u-f', 1, 'c1', 99)

        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-e')
        const result = await handler({})

        expect(result.totals.last7).toBe(5)
    })

    it('returns empty totals for an unknown user', async () => {
        vi.mocked(globalThis.getRouterParam).mockReturnValue('ghost')
        const result = await handler({})

        expect(result.totals).toEqual({ last7: 0, last30: 0, prev30: 0, lifetime: 0 })
        expect(result.byChannel).toEqual([])
        expect(result.lastMessageAt).toBeNull()
    })
})
