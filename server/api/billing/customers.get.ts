// GET /api/billing/customers?q=<text> | ?discordId=<id>  →  stc-billing /api/admin/customers
// Billing accounts by Discord username, email, name or Discord id, to choose who
// gets an affiliate code. Superadmin only: it is part of creating one, and it
// searches members by email.
export default defineEventHandler(async (event) => {
    await requireSuperAdmin(event)
    const q = getQuery(event)
    const discordId = String(q.discordId ?? '').trim()
    if (/^\d{5,25}$/.test(discordId)) return billingGet(event, '/customers', { discordId })
    const text = String(q.q ?? '').trim().slice(0, 100)
    if (text.length < 2) return []
    return billingGet(event, '/customers', { q: text })
})
