// GET /api/billing/coupons  →  stc-billing /api/admin/coupons ({ coupons }, newest first)
export default defineEventHandler((event) => billingGet(event, '/coupons'))
