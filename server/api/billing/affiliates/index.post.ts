// POST /api/billing/affiliates  →  gives a member their code, with its commission and optional discount (superadmin)
export default defineEventHandler(async (event) =>
    billingSend(event, 'POST', '/affiliates', await billingBody(event)),
)
