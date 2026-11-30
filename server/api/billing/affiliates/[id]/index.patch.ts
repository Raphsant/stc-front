// PATCH /api/billing/affiliates/:id  →  { active?, commissionBps? } (superadmin)
export default defineEventHandler(async (event) =>
    billingSend(event, 'PATCH', `/affiliates/${billingParam(event)}`, await billingBody(event)),
)
