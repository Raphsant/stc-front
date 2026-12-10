import { describe, expect, it } from 'vitest'
import {
    ALL_KINDS, buildPanel, formatAgo, kindDef, NOTIFICATION_KINDS, parsePayload, presentNotification,
    severityOf, SEVERITIES, visibleKinds, type PresentedNotification,
} from '#shared/notifications'

const owner = { id: 'u1', role: 'superadmin' }

describe('notification registry', () => {
    it('describes every kind completely', () => {
        for (const kind of ALL_KINDS) {
            const d = kindDef(kind)
            expect(d.label).toBeTruthy()
            expect(d.icon).toMatch(/^i-lucide-/)
            expect(d.scope).toMatch(/^notify:/)
            expect(SEVERITIES).toContain(d.groupSeverity)
            expect(d.collapseAfter).toBeGreaterThanOrEqual(1)
            expect(d.groupTitle(5)).toContain('5')
            expect(Object.values(d.fields).some(f => f.required)).toBe(true)
            for (const f of d.moneyFields ?? []) expect(d.fields).toHaveProperty(f)
        }
    })

    it('covers the kinds asked for at launch', () => {
        expect(Object.keys(NOTIFICATION_KINDS).sort()).toEqual([
            'billing.discord_role_failed', 'billing.dispute_closed', 'billing.dispute_opened',
            'billing.order_paid', 'billing.payment_failed', 'billing.subscription_started',
            'journal.deletion_requested',
        ])
    })

    it('shows every kind to the owner and none to other roles for now', () => {
        expect(visibleKinds(owner)).toEqual(ALL_KINDS)
        for (const user of [{ role: 'finance' }, { role: 'admin' }, { role: 'x' }, null, undefined]) {
            expect(visibleKinds(user)).toEqual([])
        }
    })

    it('rates a lost dispute higher than a won one', () => {
        expect(severityOf('billing.dispute_closed', { disputeId: 'dp_1', status: 'lost' })).toBe('warning')
        expect(severityOf('billing.dispute_closed', { disputeId: 'dp_1', status: 'won' })).toBe('info')
    })
})

describe('parsePayload', () => {
    it('keeps known fields, drops unknown ones and normalises', () => {
        const r = parsePayload('billing.order_paid', {
            orderId: 'ord_1', customerName: '  Ana   Pérez ', amountCents: 4900, currency: 'usd',
            email: 'ana@example.com', __proto__x: 1,
        })
        expect(r).toEqual({ ok: true, payload: { orderId: 'ord_1', customerName: 'Ana Pérez', amountCents: 4900, currency: 'USD' } })
    })

    it('rejects missing required fields and wrong types', () => {
        expect(parsePayload('billing.order_paid', {}).ok).toBe(false)
        expect(parsePayload('billing.order_paid', { orderId: '../../x' }).ok).toBe(false)
        expect(parsePayload('billing.order_paid', { orderId: 'o1', amountCents: -1 }).ok).toBe(false)
        expect(parsePayload('billing.order_paid', { orderId: 'o1', amountCents: 1.5 }).ok).toBe(false)
        expect(parsePayload('billing.order_paid', { orderId: 'o1', currency: 'dollars' }).ok).toBe(false)
        expect(parsePayload('billing.order_paid', { orderId: 'o1', provider: 'cash' }).ok).toBe(false)
        expect(parsePayload('billing.dispute_opened', { disputeId: 'dp1', isChargeback: 'yes' }).ok).toBe(false)
        expect(parsePayload('billing.order_paid', 'nope').ok).toBe(false)
        expect(parsePayload('billing.order_paid', ['o1']).ok).toBe(false)
    })

    it('truncates long text instead of storing it whole', () => {
        const r = parsePayload('billing.order_paid', { orderId: 'o1', customerName: 'x'.repeat(500) })
        expect(r.ok && (r.payload.customerName as string).length).toBe(120)
    })
})

describe('presentNotification', () => {
    const doc = {
        _id: 'n1', kind: 'billing.order_paid', severity: 'info', occurredAt: new Date('2026-12-01T10:00:00Z'),
        payload: { orderId: 'ord_1', customerName: 'Ana', productName: 'Alpha', amountCents: 4900, currency: 'USD' },
        readBy: ['u1'],
    }

    it('builds the Spanish text and link, and the read state of that user', () => {
        const n = presentNotification(doc, owner)!
        expect(n.title).toBe('Nueva orden')
        expect(n.body).toContain('Ana · Alpha')
        expect(n.body).toMatch(/49,00/)
        expect(n.link).toBe('/billing/orders/ord_1')
        expect(n.read).toBe(true)
        expect(presentNotification(doc, { id: 'u2', role: 'superadmin' })!.read).toBe(false)
    })

    it('hides amounts from a role without money access', async () => {
        const perms = await import('#shared/permissions')
        const original = perms.ROLE_SCOPES.admin
        ;(perms.ROLE_SCOPES as any).admin = ['notify:billing-activity']
        try {
            const n = presentNotification(doc, { id: 'u3', role: 'admin' })!
            expect(n.body).toBe('Ana · Alpha')
            expect(n.body).not.toMatch(/49/)
        } finally {
            ;(perms.ROLE_SCOPES as any).admin = original
        }
    })

    it('does not trip over an error code named like an object property', () => {
        const n = presentNotification({
            _id: 'n2', kind: 'billing.discord_role_failed', severity: 'critical', occurredAt: new Date(),
            payload: { accessActionId: 'a1', customerName: 'Ana', errorCode: 'constructor' },
        }, owner)!
        expect(n.body).toBe('Ana · constructor')
    })

    it('returns nothing for a kind the user may not see or that no longer exists', () => {
        expect(presentNotification(doc, { id: 'u4', role: 'finance' })).toBeNull()
        expect(presentNotification({ ...doc, kind: 'billing.removed_kind' }, owner)).toBeNull()
    })
})

describe('buildPanel', () => {
    const item = (id: string, kind: any, severity: any, minute: number): PresentedNotification => ({
        id, kind, severity, icon: 'i', title: id, body: '', link: '/', read: false,
        occurredAt: new Date(Date.UTC(2026, 11, 1, 10, minute)).toISOString(),
    })
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 1, 10, minute))

    it('collapses a burst of orders into one row and keeps alerts on top', () => {
        const panel = buildPanel(
            [
                { kind: 'billing.order_paid', count: 30, attention: 0, latestAt: at(59) },
                { kind: 'billing.dispute_opened', count: 2, attention: 2, latestAt: at(5) },
            ],
            [item('d1', 'billing.dispute_opened', 'critical', 5), item('d2', 'billing.dispute_opened', 'critical', 4)],
        )
        expect(panel.unread).toBe(32)
        expect(panel.attention).toBe(2)
        expect(panel.rows.map(r => (r.type === 'item' ? r.notification.id : r.title))).toEqual(['d1', 'd2', '30 órdenes nuevas'])
        const group = panel.rows[2]
        expect(group.type === 'group' && group.link).toBe('/notifications?kind=billing.order_paid&status=unread')
    })

    it('shows a single order on its own', () => {
        const panel = buildPanel(
            [{ kind: 'billing.order_paid', count: 1, attention: 0, latestAt: at(1) }],
            [item('o1', 'billing.order_paid', 'info', 1)],
        )
        expect(panel.rows).toHaveLength(1)
        expect(panel.rows[0].type).toBe('item')
    })

    it('orders critical, then warning, then info, newest first within each', () => {
        const panel = buildPanel(
            [
                { kind: 'journal.deletion_requested', count: 2, attention: 2, latestAt: at(30) },
                { kind: 'billing.discord_role_failed', count: 1, attention: 1, latestAt: at(1) },
                { kind: 'billing.subscription_started', count: 1, attention: 0, latestAt: at(50) },
            ],
            [
                item('j1', 'journal.deletion_requested', 'warning', 10),
                item('j2', 'journal.deletion_requested', 'warning', 30),
                item('r1', 'billing.discord_role_failed', 'critical', 1),
                item('s1', 'billing.subscription_started', 'info', 50),
            ],
        )
        expect(panel.rows.map(r => (r.type === 'item' ? r.notification.id : r.kind))).toEqual(['r1', 'j2', 'j1', 's1'])
    })

    it('caps the rows and says how many were left out', () => {
        const items = Array.from({ length: 3 }, (_, i) => item(`r${i}`, 'billing.discord_role_failed', 'critical', i))
            .concat(Array.from({ length: 3 }, (_, i) => item(`j${i}`, 'journal.deletion_requested', 'warning', i)))
            .concat(Array.from({ length: 3 }, (_, i) => item(`p${i}`, 'billing.payment_failed', 'warning', i)))
        const panel = buildPanel(
            [
                { kind: 'billing.discord_role_failed', count: 3, attention: 3, latestAt: at(2) },
                { kind: 'journal.deletion_requested', count: 3, attention: 3, latestAt: at(2) },
                { kind: 'billing.payment_failed', count: 3, attention: 3, latestAt: at(2) },
            ],
            items,
        )
        expect(panel.rows).toHaveLength(8)
        expect(panel.hiddenRows).toBe(1)
        expect(panel.attention).toBe(9)
    })

    it('is empty with nothing unread', () => {
        const now = new Date('2026-12-10T12:00:00Z')
        expect(buildPanel([], [], now)).toEqual({ unread: 0, attention: 0, rows: [], hiddenRows: 0, asOf: now.toISOString() })
    })

    it('files a group of won disputes under activity, and under alerts once one is lost', () => {
        const won = buildPanel([{ kind: 'billing.dispute_closed', count: 5, attention: 0, latestAt: at(1) }], [])
        expect(won.rows[0].severity).toBe('info')
        expect(won.attention).toBe(0)
        const mixed = buildPanel([{ kind: 'billing.dispute_closed', count: 5, attention: 1, latestAt: at(1) }], [])
        expect(mixed.rows[0].severity).toBe('warning')
    })

    it('shows a kind one by one up to its limit and collapses just past it', () => {
        const three = Array.from({ length: 4 }, (_, i) => item(`p${i}`, 'billing.payment_failed', 'warning', i))
        expect(buildPanel([{ kind: 'billing.payment_failed', count: 3, attention: 3, latestAt: at(3) }], three).rows).toHaveLength(3)
        const four = buildPanel([{ kind: 'billing.payment_failed', count: 4, attention: 4, latestAt: at(3) }], three)
        expect(four.rows.map(r => r.type)).toEqual(['group'])
    })
})

describe('formatAgo', () => {
    const now = Date.UTC(2026, 11, 10, 12, 0)
    it('reads like a person would say it', () => {
        expect(formatAgo(new Date(now - 20_000), now)).toBe('ahora')
        expect(formatAgo(new Date(now - 5 * 60_000), now)).toBe('hace 5 min')
        expect(formatAgo(new Date(now - 3 * 3600_000), now)).toBe('hace 3 h')
        expect(formatAgo(new Date(now - 30 * 3600_000), now)).toBe('ayer')
        expect(formatAgo(new Date(now - 4 * 86400_000), now)).toBe('hace 4 días')
    })
})
