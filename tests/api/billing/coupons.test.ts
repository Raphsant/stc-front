import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The Cupones proxy: any staff session reads, only a superadmin writes, and
// stc-billing's own validation message comes back untouched.

// useRuntimeConfig is auto-imported from Nuxt, which has no instance here.
vi.mock('#app/nuxt', async (orig) => ({
    ...(await orig<any>()),
    useRuntimeConfig: () => ({ billingApiUrl: 'http://billing.test/', billingAdminApiKey: 'k' }),
}))

const getUserSession = vi.fn()
const fetchMock = vi.fn()
const SUPER = { user: { username: 'raph', role: 'superadmin' } }
const ADMIN = { user: { username: 'bernardo', role: 'admin' } }

let listCoupons: (e: any) => Promise<any>
let createCoupon: (e: any) => Promise<any>
let updateCoupon: (e: any) => Promise<any>
let syncCoupon: (e: any) => Promise<any>

beforeAll(async () => {
    vi.stubGlobal('getUserSession', getUserSession)
    vi.stubGlobal('$fetch', fetchMock)
    const roles = await import('#server/utils/roles')
    const billing = await import('#server/utils/billing')
    vi.stubGlobal('requireSuperAdmin', roles.requireSuperAdmin)
    for (const [name, fn] of Object.entries(billing)) vi.stubGlobal(name, fn)

    listCoupons = (await import('#server/api/billing/coupons/index.get')).default as any
    createCoupon = (await import('#server/api/billing/coupons/index.post')).default as any
    updateCoupon = (await import('#server/api/billing/coupons/[id]/index.patch')).default as any
    syncCoupon = (await import('#server/api/billing/coupons/[id]/sync.post')).default as any
})

beforeEach(() => {
    getUserSession.mockReset().mockResolvedValue(SUPER)
    fetchMock.mockReset().mockResolvedValue({ ok: true })
    ;(globalThis as any).readBody = vi.fn().mockResolvedValue({})
    ;(globalThis as any).getQuery = vi.fn().mockReturnValue({})
    ;(globalThis as any).getRouterParam = vi.fn()
})

describe('coupons proxy', () => {
    it('lets any staff read the list, forwarding no query', async () => {
        getUserSession.mockResolvedValue(ADMIN)
        ;(globalThis as any).getQuery.mockReturnValue({ limit: '999' })
        await listCoupons({})
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/coupons', expect.objectContaining({
            baseURL: 'http://billing.test',
            method: 'GET',
            query: {},
            headers: { 'x-api-key': 'k', 'x-staff-user': 'bernardo' },
        }))
    })

    it('refuses every write from a non-superadmin without calling stc-billing', async () => {
        getUserSession.mockResolvedValue(ADMIN)
        ;(globalThis as any).getRouterParam.mockReturnValue('c-1')
        ;(globalThis as any).readBody.mockResolvedValue({ code: 'promo', percentOff: 20 })
        for (const write of [createCoupon, updateCoupon, syncCoupon]) {
            await expect(write({})).rejects.toMatchObject({ statusCode: 403 })
        }
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('forwards a new coupon as typed, with the key and the staff user', async () => {
        const body = { code: 'promo', amountOff: 1000, currency: 'USD', duration: 'repeating', durationMonths: 3, serviceIds: ['s-1'] }
        ;(globalThis as any).readBody.mockResolvedValue(body)
        await createCoupon({})
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/coupons', expect.objectContaining({
            method: 'POST',
            body,
            headers: { 'x-api-key': 'k', 'x-staff-user': 'raph' },
        }))
    })

    it('patches the coupon in the URL, keeping null so a limit can be cleared', async () => {
        ;(globalThis as any).getRouterParam.mockReturnValue('a/b')
        ;(globalThis as any).readBody.mockResolvedValue({ maxRedemptions: null, active: false })
        await updateCoupon({})
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/coupons/a%2Fb', expect.objectContaining({
            method: 'PATCH',
            body: { maxRedemptions: null, active: false },
        }))
    })

    it('retries the push to Stripe for one coupon', async () => {
        ;(globalThis as any).getRouterParam.mockReturnValue('c-1')
        await syncCoupon({})
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/coupons/c-1/sync', expect.objectContaining({ method: 'POST', body: {} }))
    })

    it('returns stc-billing\'s validation and duplicate-code messages with their status', async () => {
        fetchMock.mockRejectedValue({ response: { status: 400 }, data: { message: 'percentOff: Indica un porcentaje o un importe, no ambos' } })
        await expect(createCoupon({})).rejects.toMatchObject({ statusCode: 400, statusMessage: 'percentOff: Indica un porcentaje o un importe, no ambos' })
        fetchMock.mockRejectedValue({ response: { status: 409 }, data: { message: 'Ya existe un cupón con el código PROMO' } })
        await expect(createCoupon({})).rejects.toMatchObject({ statusCode: 409, statusMessage: 'Ya existe un cupón con el código PROMO' })
    })
})
