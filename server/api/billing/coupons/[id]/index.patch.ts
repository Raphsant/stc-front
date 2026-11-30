// PATCH /api/billing/coupons/:id  →  the limits only: name, active, maxRedemptions, redeemBy, serviceIds (superadmin)
export default defineEventHandler(async (event) =>
    billingSend(event, 'PATCH', `/coupons/${billingParam(event)}`, await billingBody(event)),
)
