import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import mongoose from 'mongoose'

vi.mock('@aws-sdk/s3-request-presigner', () => ({
    getSignedUrl: vi.fn().mockResolvedValue('https://example.com/signed-put-url'),
}))

let postHandler: (event: any) => Promise<any>
let DiscordUser: any
const getUserSession = vi.fn()

beforeAll(async () => {
    await mongoose.connect(process.env.MONGODB_URI!)
    //@ts-ignore
    ;({ DiscordUser } = await import('#server/models/DiscordUser.schema'))
    vi.stubGlobal('DiscordUser', DiscordUser)
    vi.stubGlobal('getUserSession', getUserSession)

    const mod = await import('#server/api/discord-users/[id]/journal-upload-url.post')
    postHandler = mod.default as any
})

afterAll(async () => {
    await mongoose.disconnect()
})

beforeEach(async () => {
    await Promise.all(
        Object.values(mongoose.connection.collections).map(c => c.deleteMany({}))
    )
    vi.mocked(globalThis.getRouterParam).mockReset()
    vi.mocked(globalThis.readBody).mockReset()
    getUserSession.mockReset()
})

describe('POST /api/discord-users/:id/journal-upload-url', () => {
    beforeEach(async () => {
        await DiscordUser.create({ _id: 'u-10', username: 'target', roles: [] })
    })

    it('returns a presigned URL and key for a valid request', async () => {
        getUserSession.mockResolvedValue({ user: { id: 'a-1', username: 'admin' } })
        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-10')
        vi.mocked(globalThis.readBody).mockResolvedValue({
            contentType: 'image/png',
            size: 1024,
        })

        const result = await postHandler({})

        expect(result.uploadUrl).toBe('https://example.com/signed-put-url')
        expect(result.key).toMatch(/^bitacora\/u-10\/[0-9a-f-]+\.png$/)
    })

    it('rejects unauthenticated requests with 401', async () => {
        getUserSession.mockResolvedValue(null)
        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-10')
        vi.mocked(globalThis.readBody).mockResolvedValue({ contentType: 'image/png', size: 1024 })

        await expect(postHandler({})).rejects.toMatchObject({ statusCode: 401 })
    })

    it('rejects unsupported mime types with 400', async () => {
        getUserSession.mockResolvedValue({ user: { id: 'a-1', username: 'admin' } })
        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-10')
        vi.mocked(globalThis.readBody).mockResolvedValue({
            contentType: 'application/pdf',
            size: 1024,
        })

        await expect(postHandler({})).rejects.toMatchObject({ statusCode: 400 })
    })

    it('rejects oversized files with 413', async () => {
        getUserSession.mockResolvedValue({ user: { id: 'a-1', username: 'admin' } })
        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-10')
        vi.mocked(globalThis.readBody).mockResolvedValue({
            contentType: 'image/jpeg',
            size: 10 * 1024 * 1024,
        })

        await expect(postHandler({})).rejects.toMatchObject({ statusCode: 413 })
    })

    it('rejects invalid size with 400', async () => {
        getUserSession.mockResolvedValue({ user: { id: 'a-1', username: 'admin' } })
        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-10')
        vi.mocked(globalThis.readBody).mockResolvedValue({ contentType: 'image/png', size: 0 })

        await expect(postHandler({})).rejects.toMatchObject({ statusCode: 400 })
    })

    it('returns 404 if discord user does not exist', async () => {
        getUserSession.mockResolvedValue({ user: { id: 'a-1', username: 'admin' } })
        vi.mocked(globalThis.getRouterParam).mockReturnValue('ghost')
        vi.mocked(globalThis.readBody).mockResolvedValue({ contentType: 'image/png', size: 1024 })

        await expect(postHandler({})).rejects.toMatchObject({ statusCode: 404 })
    })

    it('picks the right extension per mime type', async () => {
        getUserSession.mockResolvedValue({ user: { id: 'a-1', username: 'admin' } })
        vi.mocked(globalThis.getRouterParam).mockReturnValue('u-10')

        for (const [mime, ext] of [
            ['image/png', 'png'],
            ['image/jpeg', 'jpg'],
            ['image/webp', 'webp'],
            ['image/gif', 'gif'],
        ] as const) {
            vi.mocked(globalThis.readBody).mockResolvedValue({ contentType: mime, size: 100 })
            const result = await postHandler({})
            expect(result.key.endsWith(`.${ext}`)).toBe(true)
        }
    })
})
