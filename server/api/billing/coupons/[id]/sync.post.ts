// POST /api/billing/coupons/:id/sync  →  retries the push to Stripe (superadmin)
export default defineEventHandler((event) => billingSend(event, 'POST', `/coupons/${billingParam(event)}/sync`))
