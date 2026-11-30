// POST /api/billing/coupons  →  creates the coupon and pushes its terms to Stripe (superadmin)
export default defineEventHandler(async (event) =>
    billingSend(event, 'POST', '/coupons', await billingBody(event)),
)
