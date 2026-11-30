// POST /api/billing/affiliates/:id/payouts  →  notes money already paid to the affiliate (superadmin)
export default defineEventHandler(async (event) =>
    billingSend(event, 'POST', `/affiliates/${billingParam(event)}/payouts`, await billingBody(event)),
)
