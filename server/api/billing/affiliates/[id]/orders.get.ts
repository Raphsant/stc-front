import { affiliateOrdersFor } from '../../../../../shared/metricsAccess'

// GET /api/billing/affiliates/:id/orders  →  the paid orders credited to the
// affiliate. What each has collected and earned only with metrics:money.
export default defineEventHandler(async (event) => {
    const user = await requireScope(event, 'metrics:counts')
    const { limit, offset } = billingListQuery(event, [])
    return affiliateOrdersFor(user, await billingGet(event, `/affiliates/${billingParam(event)}/orders`, { limit, offset }))
})
