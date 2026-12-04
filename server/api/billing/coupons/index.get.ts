// GET /api/billing/coupons  →  stc-billing /api/admin/coupons, cut down to what the
// product form needs to pick an event's coupon. Superadmin only: it lists codes.
export default defineEventHandler(async (event) => {
    await requireSuperAdmin(event)
    const { coupons } = await billingGet<{ coupons: any[] }>(event, '/coupons')
    return coupons
        .filter((c) => c.active)
        .map((c) => ({
            id: c.id as string,
            code: c.code as string,
            name: (c.name ?? null) as string | null,
            percentOff: (c.percentOff ?? null) as number | null,
            amountOff: (c.amountOff ?? null) as number | null,
            currency: (c.currency ?? null) as string | null,
        }))
})
