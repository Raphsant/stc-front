// Staff notifications: the registry of kinds and the pure logic around them.
//
// One entry per kind says who may see it (a NotificationScope from
// shared/permissions.ts), how urgent it is, how long it is kept, which payload
// fields it accepts, and how it reads in Spanish. To add a kind: add an entry
// here and emit it where the event happens (emitNotification on the server, or
// stc-billing's staff_events outbox for `source: 'billing'` kinds).
//
// Payloads hold facts only (ids, names, amounts in cents, codes). The text and
// links are built here at read time, so wording changes apply to old
// notifications too and stc-billing never sends Spanish copy.

import { hasScope, type NotificationScope } from './permissions'

export type Severity = 'critical' | 'warning' | 'info'
export const SEVERITIES: readonly Severity[] = ['critical', 'warning', 'info']
export const SEVERITY_RANK: Record<Severity, number> = { critical: 0, warning: 1, info: 2 }
export const SEVERITY_LABEL: Record<Severity, string> = {
    critical: 'Crítica',
    warning: 'Aviso',
    info: 'Actividad',
}
/** Kept this many days after it happened, then Mongo's TTL index removes it. */
export const RETENTION_DAYS: Record<Severity, number> = { critical: 90, warning: 90, info: 30 }

type Field =
    | { type: 'id'; required?: boolean }
    | { type: 'text'; max: number; required?: boolean }
    | { type: 'cents'; required?: boolean }
    | { type: 'currency'; required?: boolean }
    | { type: 'int'; required?: boolean }
    | { type: 'bool'; required?: boolean }
    | { type: 'enum'; values: readonly string[]; required?: boolean }

export type Payload = Record<string, string | number | boolean>

export interface KindDef {
    label: string
    icon: string
    scope: NotificationScope
    source: 'billing' | 'front'
    /** Fixed severity, or one picked from the payload (e.g. a lost dispute). */
    severity: Severity | ((p: Payload) => Severity)
    /** Severity used for a collapsed group of this kind: the worst it can be. */
    groupSeverity: Severity
    /** In the bell panel, more unread than this collapse into a single row. */
    collapseAfter: number
    fields: Record<string, Field>
    /** Payload fields hidden from roles without metrics:money. */
    moneyFields?: readonly string[]
    title: (p: Payload) => string
    body: (p: Payload) => string
    groupTitle: (count: number) => string
    link: (p: Payload) => string
}

const ID_RE = /^[\w.:-]{1,120}$/

export function formatCents(cents: unknown, currency: unknown): string {
    if (typeof cents !== 'number') return ''
    const cur = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : 'USD'
    try {
        return new Intl.NumberFormat('es-ES', { style: 'currency', currency: cur }).format(cents / 100)
    } catch {
        return `${(cents / 100).toFixed(2)} ${cur}`
    }
}

const join = (...parts: unknown[]) => parts.filter(p => typeof p === 'string' && p.trim()).join(' · ')
const who = (p: Payload) => (p.customerName as string) || (p.discordUsername as string) || ''
const enc = (v: unknown) => encodeURIComponent(String(v))

const DISCORD_ERRORS: Record<string, string> = {
    not_in_guild: 'no está en el servidor',
    unauthorized: 'el bot rechazó la clave',
    role_not_allowed: 'rol no permitido para el bot',
    missing_permissions: 'al bot le faltan permisos',
    endpoint_missing: 'el bot no tiene el endpoint',
    unknown_member: 'miembro desconocido',
    rate_limited: 'límite de Discord',
    network: 'el bot no respondió',
}

const DISPUTE_STATUS = ['won', 'lost', 'warning_closed', 'other'] as const

export const NOTIFICATION_KINDS = {
    'billing.payment_failed': {
        label: 'Pago fallido',
        icon: 'i-lucide-credit-card',
        scope: 'notify:billing-alerts',
        source: 'billing',
        severity: 'warning',
        groupSeverity: 'warning',
        collapseAfter: 3,
        fields: {
            invoiceId: { type: 'id', required: true },
            subscriptionId: { type: 'id' },
            customerName: { type: 'text', max: 120 },
            productName: { type: 'text', max: 120 },
            amountCents: { type: 'cents' },
            currency: { type: 'currency' },
            attempt: { type: 'int' },
            reason: { type: 'text', max: 200 },
        },
        moneyFields: ['amountCents'],
        title: () => 'Pago fallido',
        body: p => join(who(p), p.productName, formatCents(p.amountCents, p.currency),
            typeof p.attempt === 'number' ? `intento ${p.attempt}` : '', p.reason),
        groupTitle: n => `${n} pagos fallidos`,
        link: () => '/billing/metrics',
    },
    'billing.dispute_opened': {
        label: 'Disputa abierta',
        icon: 'i-lucide-shield-alert',
        scope: 'notify:billing-alerts',
        source: 'billing',
        severity: 'critical',
        groupSeverity: 'critical',
        collapseAfter: 3,
        fields: {
            disputeId: { type: 'id', required: true },
            orderId: { type: 'id' },
            customerName: { type: 'text', max: 120 },
            amountCents: { type: 'cents' },
            currency: { type: 'currency' },
            reason: { type: 'text', max: 120 },
            isChargeback: { type: 'bool' },
        },
        moneyFields: ['amountCents'],
        title: p => (p.isChargeback === false ? 'Consulta de disputa abierta' : 'Contracargo abierto'),
        body: p => join(who(p), formatCents(p.amountCents, p.currency), p.reason),
        groupTitle: n => `${n} disputas abiertas`,
        link: p => (p.orderId ? `/billing/orders/${enc(p.orderId)}` : '/billing/orders'),
    },
    'billing.dispute_closed': {
        label: 'Disputa cerrada',
        icon: 'i-lucide-shield-check',
        scope: 'notify:billing-activity',
        source: 'billing',
        severity: p => (p.status === 'lost' ? 'warning' : 'info'),
        groupSeverity: 'warning',
        collapseAfter: 3,
        fields: {
            disputeId: { type: 'id', required: true },
            orderId: { type: 'id' },
            status: { type: 'enum', values: DISPUTE_STATUS, required: true },
            customerName: { type: 'text', max: 120 },
            amountCents: { type: 'cents' },
            currency: { type: 'currency' },
        },
        moneyFields: ['amountCents'],
        title: p => (p.status === 'won' ? 'Disputa ganada' : p.status === 'lost' ? 'Disputa perdida' : 'Disputa cerrada'),
        body: p => join(who(p), formatCents(p.amountCents, p.currency)),
        groupTitle: n => `${n} disputas cerradas`,
        link: p => (p.orderId ? `/billing/orders/${enc(p.orderId)}` : '/billing/orders'),
    },
    'billing.discord_role_failed': {
        label: 'Acceso a Discord fallido',
        icon: 'i-lucide-user-x',
        scope: 'notify:billing-alerts',
        source: 'billing',
        severity: 'critical',
        groupSeverity: 'critical',
        collapseAfter: 3,
        fields: {
            accessActionId: { type: 'id', required: true },
            discordId: { type: 'id' },
            discordUsername: { type: 'text', max: 100 },
            customerName: { type: 'text', max: 120 },
            roleName: { type: 'text', max: 100 },
            errorCode: { type: 'text', max: 60 },
            attempts: { type: 'int' },
            gaveUp: { type: 'bool' },
        },
        title: p => (p.gaveUp ? 'Acceso a Discord abandonado' : 'No se pudo dar acceso en Discord'),
        body: p => join(who(p), p.roleName,
            Object.hasOwn(DISCORD_ERRORS, p.errorCode as string) ? DISCORD_ERRORS[p.errorCode as string] : p.errorCode,
            typeof p.attempts === 'number' ? `${p.attempts} intentos` : ''),
        groupTitle: n => `${n} fallos de acceso en Discord`,
        link: p => (p.discordId ? `/discord-users/${enc(p.discordId)}` : '/billing/subscriptions'),
    },
    'journal.deletion_requested': {
        label: 'Eliminación en bitácora',
        icon: 'i-lucide-flag',
        scope: 'notify:journal',
        source: 'front',
        severity: 'warning',
        groupSeverity: 'warning',
        collapseAfter: 3,
        fields: {
            entryId: { type: 'id', required: true },
            markId: { type: 'id', required: true },
            discordUserId: { type: 'id', required: true },
            discordUsername: { type: 'text', max: 100 },
            markedBy: { type: 'text', max: 100, required: true },
        },
        title: () => 'Solicitud de eliminación en bitácora',
        body: p => join(`${p.markedBy} marcó una entrada`, p.discordUsername ? `de ${p.discordUsername}` : ''),
        groupTitle: n => `${n} solicitudes de eliminación`,
        link: () => '/journal/pending-deletions',
    },
    'billing.subscription_started': {
        label: 'Nueva suscripción',
        icon: 'i-lucide-repeat',
        scope: 'notify:billing-activity',
        source: 'billing',
        severity: 'info',
        groupSeverity: 'info',
        collapseAfter: 1,
        fields: {
            subscriptionId: { type: 'id', required: true },
            customerName: { type: 'text', max: 120 },
            productName: { type: 'text', max: 120 },
            amountCents: { type: 'cents' },
            currency: { type: 'currency' },
            provider: { type: 'enum', values: ['stripe', 'paypal'] },
        },
        moneyFields: ['amountCents'],
        title: () => 'Nueva suscripción',
        body: p => join(who(p), p.productName, formatCents(p.amountCents, p.currency)),
        groupTitle: n => `${n} suscripciones nuevas`,
        link: () => '/billing/subscriptions',
    },
    'billing.order_paid': {
        label: 'Nueva orden',
        icon: 'i-lucide-receipt',
        scope: 'notify:billing-activity',
        source: 'billing',
        severity: 'info',
        groupSeverity: 'info',
        collapseAfter: 1,
        fields: {
            orderId: { type: 'id', required: true },
            customerName: { type: 'text', max: 120 },
            productName: { type: 'text', max: 120 },
            amountCents: { type: 'cents' },
            currency: { type: 'currency' },
            provider: { type: 'enum', values: ['stripe', 'paypal'] },
        },
        moneyFields: ['amountCents'],
        title: () => 'Nueva orden',
        body: p => join(who(p), p.productName, formatCents(p.amountCents, p.currency)),
        groupTitle: n => `${n} órdenes nuevas`,
        link: p => `/billing/orders/${enc(p.orderId)}`,
    },
} satisfies Record<string, KindDef>

export type NotificationKind = keyof typeof NOTIFICATION_KINDS
export const ALL_KINDS = Object.keys(NOTIFICATION_KINDS) as NotificationKind[]

export function isKind(k: unknown): k is NotificationKind {
    return typeof k === 'string' && Object.hasOwn(NOTIFICATION_KINDS, k)
}

export function kindDef(kind: NotificationKind): KindDef {
    return NOTIFICATION_KINDS[kind] as KindDef
}

export function severityOf(kind: NotificationKind, payload: Payload): Severity {
    const s = kindDef(kind).severity
    return typeof s === 'function' ? s(payload) : s
}

/** Kinds the session user may see, in registry order. */
export function visibleKinds(user: unknown): NotificationKind[] {
    return ALL_KINDS.filter(k => hasScope(user, kindDef(k).scope))
}

/**
 * Whitelists and type-checks a payload against the kind's fields. Returns the
 * clean payload, or an error string (Spanish is not needed: it goes back to
 * stc-billing in the ingest response).
 */
export function parsePayload(kind: NotificationKind, raw: unknown): { ok: true; payload: Payload } | { ok: false; error: string } {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'payload must be an object' }
    const src = raw as Record<string, unknown>
    const out: Payload = {}
    for (const [name, f] of Object.entries(kindDef(kind).fields)) {
        const v = src[name]
        if (v === undefined || v === null || v === '') {
            if (f.required) return { ok: false, error: `${name} is required` }
            continue
        }
        switch (f.type) {
            case 'id':
                if (typeof v !== 'string' || !ID_RE.test(v)) return { ok: false, error: `${name} is not a valid id` }
                out[name] = v
                break
            case 'text': {
                if (typeof v !== 'string') return { ok: false, error: `${name} must be a string` }
                const t = v.trim().replace(/\s+/g, ' ')
                if (!t) { if (f.required) return { ok: false, error: `${name} is required` }; break }
                out[name] = t.length > f.max ? `${t.slice(0, f.max - 1)}…` : t
                break
            }
            case 'cents':
                if (!Number.isSafeInteger(v) || (v as number) < 0) return { ok: false, error: `${name} must be a non-negative integer` }
                out[name] = v as number
                break
            case 'int':
                if (!Number.isSafeInteger(v)) return { ok: false, error: `${name} must be an integer` }
                out[name] = v as number
                break
            case 'currency':
                if (typeof v !== 'string' || !/^[A-Za-z]{3}$/.test(v)) return { ok: false, error: `${name} must be a 3-letter code` }
                out[name] = v.toUpperCase()
                break
            case 'bool':
                if (typeof v !== 'boolean') return { ok: false, error: `${name} must be a boolean` }
                out[name] = v
                break
            case 'enum':
                if (typeof v !== 'string' || !f.values.includes(v)) return { ok: false, error: `${name} is not an allowed value` }
                out[name] = v
                break
        }
    }
    return { ok: true, payload: out }
}

/** What the browser receives for one notification. */
export interface PresentedNotification {
    id: string
    kind: NotificationKind
    severity: Severity
    icon: string
    title: string
    body: string
    link: string
    occurredAt: string
    read: boolean
}

export interface StoredNotification {
    _id: unknown
    kind: string
    severity: string
    payload?: Record<string, unknown>
    occurredAt: Date | string
    readBy?: string[]
}

/** Builds the browser view of a stored notification for `user`, or null for a kind they cannot see. */
export function presentNotification(doc: StoredNotification, user: unknown): PresentedNotification | null {
    if (!isKind(doc.kind) || !hasScope(user, kindDef(doc.kind).scope)) return null
    const def = kindDef(doc.kind)
    const payload = { ...(doc.payload ?? {}) } as Payload
    if (!hasScope(user, 'metrics:money')) for (const f of def.moneyFields ?? []) delete payload[f]
    const userId = String((user as { id?: unknown } | null)?.id ?? '')
    return {
        id: String(doc._id),
        kind: doc.kind,
        severity: SEVERITIES.includes(doc.severity as Severity) ? (doc.severity as Severity) : severityOf(doc.kind, payload),
        icon: def.icon,
        title: def.title(payload),
        body: def.body(payload),
        link: def.link(payload),
        occurredAt: new Date(doc.occurredAt).toISOString(),
        read: !!userId && (doc.readBy ?? []).includes(userId),
    }
}

// ── Bell panel ────────────────────────────────────────────────────────────────

export const PANEL_MAX_ROWS = 8

export interface KindCount {
    kind: NotificationKind
    count: number
    attention: number
    latestAt: Date | string
}

export type PanelRow =
    | { type: 'item'; severity: Severity; notification: PresentedNotification }
    | { type: 'group'; severity: Severity; kind: NotificationKind; icon: string; title: string; count: number; latestAt: string; link: string }

export interface PanelSummary {
    /** All unread the user can see. */
    unread: number
    /** Unread critical + warning: the number on the bell. */
    attention: number
    /** "Requieren atención" rows first (critical, then warning), then "Actividad". */
    rows: PanelRow[]
    /** Rows left out by the cap. */
    hiddenRows: number
    /** Server time of this summary; "mark all read" only touches what existed then. */
    asOf: string
}

/**
 * Turns unread counts per kind, plus the newest unread items of the kinds that
 * are not collapsed, into the rows of the bell panel. A kind with more unread
 * than its collapseAfter becomes one row ("14 órdenes nuevas"), so a burst of
 * one kind never pushes the alerts out of view.
 */
export function buildPanel(counts: KindCount[], items: PresentedNotification[], now = new Date(), maxRows = PANEL_MAX_ROWS): PanelSummary {
    const rows: PanelRow[] = []
    let unread = 0
    let attention = 0
    for (const c of counts) {
        if (!isKind(c.kind) || c.count <= 0) continue
        unread += c.count
        attention += c.attention
        const def = kindDef(c.kind)
        if (c.count > def.collapseAfter) {
            rows.push({
                type: 'group',
                // A kind whose severity depends on the payload (closed disputes) only
                // counts as an alert when one of its unread items is one.
                severity: c.attention > 0 ? def.groupSeverity : 'info',
                kind: c.kind,
                icon: def.icon,
                title: def.groupTitle(c.count),
                count: c.count,
                latestAt: new Date(c.latestAt).toISOString(),
                link: `/notifications?kind=${c.kind}&status=unread`,
            })
        } else {
            for (const n of items.filter(i => i.kind === c.kind).slice(0, def.collapseAfter)) {
                rows.push({ type: 'item', severity: n.severity, notification: n })
            }
        }
    }
    const at = (r: PanelRow) => (r.type === 'item' ? r.notification.occurredAt : r.latestAt)
    rows.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || at(b).localeCompare(at(a)))
    return { unread, attention, rows: rows.slice(0, maxRows), hiddenRows: Math.max(0, rows.length - maxRows), asOf: now.toISOString() }
}

/** "ahora", "hace 5 min", "hace 3 h", "ayer", "hace 4 días", then the date. */
export function formatAgo(at: string | Date, now = Date.now()): string {
    const t = new Date(at).getTime()
    const min = Math.floor((now - t) / 60_000)
    if (min < 1) return 'ahora'
    if (min < 60) return `hace ${min} min`
    const h = Math.floor(min / 60)
    if (h < 24) return `hace ${h} h`
    const d = Math.floor(h / 24)
    if (d === 1) return 'ayer'
    if (d < 7) return `hace ${d} días`
    return new Date(t).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: d > 300 ? 'numeric' : undefined })
}
