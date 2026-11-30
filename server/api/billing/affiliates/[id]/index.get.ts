import { affiliateFor } from '../../../../../shared/metricsAccess'

// GET /api/billing/affiliates/:id  →  the affiliate, their link and discount. The
// commission rate, its history and the payouts only with metrics:money.
export default defineEventHandler(async (event) => {
    const user = await requireScope(event, 'metrics:counts')
    return affiliateFor(user, await billingGet(event, `/affiliates/${billingParam(event)}`))
})
