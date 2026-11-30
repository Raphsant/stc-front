// DELETE /api/billing/affiliates/:id/discount  →  the code keeps tracking, with no discount (superadmin)
export default defineEventHandler((event) =>
    billingSend(event, 'DELETE', `/affiliates/${billingParam(event)}/discount`),
)
