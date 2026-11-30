// GET /api/billing/metrics/affiliates?from=&to=
// Per affiliate: clicks, buyers and orders (metrics:counts); revenue, commission
// and balance only with metrics:money.
export default defineEventHandler((event) =>
    metricsReport(event, 'affiliates', '/affiliates', metricsQuery(event, ['from', 'to'])),
)
