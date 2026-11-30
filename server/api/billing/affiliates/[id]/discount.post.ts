// POST /api/billing/affiliates/:id/discount  →  sets or changes the discount the code gives (superadmin)
export default defineEventHandler(async (event) =>
    billingSend(event, 'POST', `/affiliates/${billingParam(event)}/discount`, await billingBody(event)),
)
