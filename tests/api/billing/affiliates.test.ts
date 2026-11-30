import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

// The Afiliados proxy: staff with metrics:counts read clicks, buyers and orders;
// revenue, commission and payouts need metrics:money; only a superadmin writes
// or searches members.

vi.mock('#app/nuxt', async (orig) => ({
    ...(await orig<any>()),
    useRuntimeConfig: () => ({ billingApiUrl: 'http://billing.test/', billingAdminApiKey: 'k' }),
}))

const getUserSession = vi.fn()
const fetchMock = vi.fn()
const OWNER = { user: { username: 'raph', role: 'superadmin' } }
const FINANCE = { user: { username: 'ana', role: 'finance' } }
const SUPPORT = { user: { username: 'bernardo', role: 'admin' } }

const routes: Record<string, (e: any) => Promise<any>> = {}

const REPORT = {
    as_of: '2026-11-30T18:00:00.000Z',
    source: 'live',
    definition_version: 2,
    data: {
        from: '2026-11-01',
        to: '2026-11-30',
        totals: { clicks: 40, buyers: 3, orders: 3, gross: 14700, refunds: 0, net: 14700, commission: 1470, balance: 970 },
        affiliates: [
            {
                id: 'a-1',
                code: 'juan',
                active: true,
                createdAt: '2026-10-01T00:00:00.000Z',
                customer: { id: 'c-1', discordId: '1', username: 'juan', email: 'juan@example.com', fullName: 'Juan', phone: '555' },
                discount: { couponId: 'co-1', percentOff: 20, amountOff: null, currency: null, duration: 'once', durationMonths: null, timesRedeemed: 2 },
                commissionBps: 1000,
                clicks: 40,
                buyers: 3,
                orders: 3,
                gross: 14700,
                refunds: 0,
                net: 14700,
                commission: 1470,
                lifetime: { buyers: 3, orders: 3, net: 14700, earned: 1470, paid: 500, balance: 970 },
            },
        ],
    },
}
const DETAIL = {
    id: 'a-1',
    code: 'juan',
    active: true,
    link: 'https://stockstradingclub.app/?ref=juan',
    customer: { id: 'c-1', discordId: '1', username: 'juan', email: 'juan@example.com', fullName: 'Juan' },
    coupon: { id: 'co-1', code: 'juan', percentOff: 20, duration: 'once', active: true, serviceIds: [] },
    commissionBps: 1000,
    rates: [{ percentBps: 1000, effectiveFrom: '2026-10-01T00:00:00.000Z', createdBy: 'raph' }],
    payouts: [{ id: 'p-1', amount: 500, paidOn: '2026-11-20', note: 'Zelle' }],
}
const ORDERS = [
    { id: 'o-1', status: 'paid', subtotal: 4900, discount: 980, total: 3920, currency: 'USD', paidAt: '2026-11-03T00:00:00.000Z', kind: 'recurring', productName: 'Delta', variant: null, payments: 2, collected: 8820, commission: 882, customer: { id: 'c-2', discordId: '2', username: 'ana', email: 'ana@example.com' } },
]

beforeAll(async () => {
    vi.stubGlobal('getUserSession', getUserSession)
    vi.stubGlobal('$fetch', fetchMock)
    const roles = await import('#server/utils/roles')
    const billing = await import('#server/utils/billing')
    const metrics = await import('#server/utils/billingMetrics')
    for (const mod of [roles, billing, metrics]) for (const [name, fn] of Object.entries(mod)) vi.stubGlobal(name, fn)

    routes.report = (await import('#server/api/billing/metrics/affiliates.get')).default as any
    routes.customers = (await import('#server/api/billing/customers.get')).default as any
    routes.create = (await import('#server/api/billing/affiliates/index.post')).default as any
    routes.detail = (await import('#server/api/billing/affiliates/[id]/index.get')).default as any
    routes.update = (await import('#server/api/billing/affiliates/[id]/index.patch')).default as any
    routes.setDiscount = (await import('#server/api/billing/affiliates/[id]/discount.post')).default as any
    routes.removeDiscount = (await import('#server/api/billing/affiliates/[id]/discount.delete')).default as any
    routes.orders = (await import('#server/api/billing/affiliates/[id]/orders.get')).default as any
    routes.payout = (await import('#server/api/billing/affiliates/[id]/payouts.post')).default as any
    routes.voidPayout = (await import('#server/api/billing/affiliates/payouts/[id]/void.post')).default as any
})

const query = (q: Record<string, unknown>) => (globalThis as any).getQuery.mockReturnValue(q)

beforeEach(() => {
    getUserSession.mockReset().mockResolvedValue(OWNER)
    fetchMock.mockReset().mockResolvedValue({ ok: true })
    ;(globalThis as any).readBody = vi.fn().mockResolvedValue({})
    ;(globalThis as any).getQuery = vi.fn().mockReturnValue({})
    ;(globalThis as any).getRouterParam = vi.fn().mockReturnValue('a-1')
})

describe('affiliates proxy: reading', () => {
    it('gives finance the whole report, forwarding only the two dates', async () => {
        getUserSession.mockResolvedValue(FINANCE)
        fetchMock.mockResolvedValue(REPORT)
        query({ from: '2026-11-01', to: '2026-11-30', groupBy: 'x', limit: '5' })
        const answer = await routes.report!({})
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/metrics/affiliates', expect.objectContaining({
            method: 'GET',
            query: { from: '2026-11-01', to: '2026-11-30' },
            headers: { 'x-api-key': 'k', 'x-staff-user': 'ana' },
        }))
        expect(answer.data.affiliates[0]).toMatchObject({ commission: 1470, lifetime: { balance: 970 } })
        expect(answer.redacted).toBeUndefined()
    })

    it('gives support the counts and nothing in dollars', async () => {
        getUserSession.mockResolvedValue(SUPPORT)
        fetchMock.mockResolvedValue(REPORT)
        const answer = await routes.report!({})
        expect(answer.redacted).toBe(true)
        expect(answer.data.totals).toEqual({ clicks: 40, buyers: 3, orders: 3 })
        expect(answer.data.affiliates[0]).toEqual({
            id: 'a-1',
            code: 'juan',
            active: true,
            createdAt: '2026-10-01T00:00:00.000Z',
            clicks: 40,
            buyers: 3,
            orders: 3,
            customer: { id: 'c-1', discordId: '1', username: 'juan', email: 'juan@example.com', fullName: 'Juan' },
            discount: REPORT.data.affiliates[0]!.discount,
            lifetime: { buyers: 3, orders: 3 },
        })
    })

    it('refuses a session with no role before asking stc-billing', async () => {
        getUserSession.mockResolvedValue({ user: { username: 'x' } })
        for (const read of [routes.report!, routes.detail!, routes.orders!]) {
            await expect(read({})).rejects.toMatchObject({ statusCode: 403 })
        }
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('shows one affiliate without rate, history or payouts to a role without money', async () => {
        fetchMock.mockResolvedValue(DETAIL)
        expect(await routes.detail!({})).toEqual(DETAIL)
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/affiliates/a-1', expect.objectContaining({ method: 'GET' }))

        getUserSession.mockResolvedValue(SUPPORT)
        const seen = await routes.detail!({})
        expect(seen).toMatchObject({ code: 'juan', link: DETAIL.link, coupon: { percentOff: 20 }, redacted: true })
        expect(seen).not.toHaveProperty('commissionBps')
        expect(seen).not.toHaveProperty('rates')
        expect(seen).not.toHaveProperty('payouts')
    })

    it('lists the credited orders, keeping what they earned for roles with money', async () => {
        fetchMock.mockResolvedValue(ORDERS)
        query({ limit: '500', offset: '3', status: 'paid' })
        expect((await routes.orders!({}))[0]).toMatchObject({ collected: 8820, commission: 882 })
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/affiliates/a-1/orders', expect.objectContaining({ query: { limit: 200, offset: 3 } }))

        getUserSession.mockResolvedValue(SUPPORT)
        const [row] = await routes.orders!({})
        expect(row).toMatchObject({ id: 'o-1', total: 3920, payments: 2, customer: { username: 'ana' } })
        expect(row).not.toHaveProperty('collected')
        expect(row).not.toHaveProperty('commission')
    })
})

describe('affiliates proxy: writing', () => {
    it('refuses every write and the member search from a non-superadmin without calling stc-billing', async () => {
        query({ q: 'juan' })
        for (const session of [FINANCE, SUPPORT]) {
            getUserSession.mockResolvedValue(session)
            for (const name of ['create', 'update', 'setDiscount', 'removeDiscount', 'payout', 'voidPayout', 'customers']) {
                await expect(routes[name]!({})).rejects.toMatchObject({ statusCode: 403 })
            }
        }
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('forwards a new affiliate as typed, with the key and the staff user', async () => {
        const body = { customerId: 'c-1', code: 'juan', commissionBps: 1000, discount: { percentOff: 20, duration: 'once' } }
        ;(globalThis as any).readBody.mockResolvedValue(body)
        await routes.create!({})
        expect(fetchMock).toHaveBeenCalledWith('/api/admin/affiliates', expect.objectContaining({
            method: 'POST',
            body,
            headers: { 'x-api-key': 'k', 'x-staff-user': 'raph' },
        }))
    })

    it('reaches the right affiliate for each write', async () => {
        ;(globalThis as any).getRouterParam.mockReturnValue('a/1')
        ;(globalThis as any).readBody.mockResolvedValue({ commissionBps: 1500 })
        await routes.update!({})
        expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/affiliates/a%2F1', expect.objectContaining({ method: 'PATCH', body: { commissionBps: 1500 } }))
        await routes.setDiscount!({})
        expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/affiliates/a%2F1/discount', expect.objectContaining({ method: 'POST' }))
        await routes.removeDiscount!({})
        expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/affiliates/a%2F1/discount', expect.objectContaining({ method: 'DELETE' }))
        await routes.payout!({})
        expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/affiliates/a%2F1/payouts', expect.objectContaining({ method: 'POST' }))
        await routes.voidPayout!({})
        expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/affiliates/payouts/a%2F1/void', expect.objectContaining({ method: 'POST' }))
    })

    it('searches members by text or by Discord id, and asks nothing for less than two letters', async () => {
        query({ q: ' ju ', extra: '1' })
        await routes.customers!({})
        expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/customers', expect.objectContaining({ query: { q: 'ju' } }))
        query({ discordId: '222222222222222222', q: 'ignored' })
        await routes.customers!({})
        expect(fetchMock).toHaveBeenLastCalledWith('/api/admin/customers', expect.objectContaining({ query: { discordId: '222222222222222222' } }))
        fetchMock.mockClear()
        query({ q: 'j' })
        expect(await routes.customers!({})).toEqual([])
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('returns stc-billing\'s own message when it refuses', async () => {
        fetchMock.mockRejectedValue({ response: { status: 409 }, data: { message: 'Esta persona ya es afiliada con el código JUAN' } })
        await expect(routes.create!({})).rejects.toMatchObject({ statusCode: 409, statusMessage: 'Esta persona ya es afiliada con el código JUAN' })
    })
})
