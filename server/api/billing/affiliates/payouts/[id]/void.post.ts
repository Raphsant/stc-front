// POST /api/billing/affiliates/payouts/:id/void  →  a payout noted by mistake stops counting (superadmin)
export default defineEventHandler((event) =>
    billingSend(event, 'POST', `/affiliates/payouts/${billingParam(event)}/void`),
)
