import type { PanelSummary } from '#shared/notifications'

const POLL_MS = 60_000
const EMPTY = (): PanelSummary => ({ unread: 0, attention: 0, rows: [], hiddenRows: 0, asOf: new Date(0).toISOString() })

// Several callers refresh (poll, opening the bell, after marking); only the
// latest request may write the summary, or a slow poll could bring old rows back.
let lastRequest = 0
let signedOut = false

/**
 * The bell's summary, shared app-wide (the bell and /notifications both read it).
 * Billing events reach stc-front about a minute after they happen, so polling
 * every 60 s is as fresh as it gets.
 */
export function useNotifications() {
    const summary = useState<PanelSummary>('notifications-summary', EMPTY)

    async function refresh() {
        if (signedOut) return
        const id = ++lastRequest
        try {
            const next = await $fetch<PanelSummary>('/api/notifications/summary')
            if (id === lastRequest) summary.value = next
        } catch (e: any) {
            // Session gone: clear what the previous person saw and stop asking.
            if (e?.statusCode === 401 || e?.response?.status === 401) {
                signedOut = true
                summary.value = EMPTY()
            }
            // Anything else: keep the last summary; the next poll tries again.
        }
    }

    async function markRead(ids: string[], read = true) {
        if (!ids.length) return
        await $fetch('/api/notifications/read', { method: 'POST', body: { ids, read } })
        await refresh()
    }

    /** `before`: the asOf of the list on screen, so alerts that arrived after it stay unread. */
    async function markAllRead(before: string, filter: { kind?: string; severity?: string } = {}) {
        await $fetch('/api/notifications/read', { method: 'POST', body: { all: true, before, ...filter } })
        await refresh()
    }

    /**
     * Starts polling for the calling component (the bell, mounted once in the
     * layout). Paused while the tab is hidden; refreshes as soon as it is visible
     * again. Returns the function that stops it.
     */
    function startPolling() {
        let timer: ReturnType<typeof setInterval> | null = null
        signedOut = false
        const start = () => { if (!timer) timer = setInterval(refresh, POLL_MS) }
        const pause = () => { if (timer) clearInterval(timer); timer = null }
        const onVisibility = () => {
            if (document.visibilityState === 'visible') { refresh(); start() } else pause()
        }

        document.addEventListener('visibilitychange', onVisibility)
        refresh()
        if (document.visibilityState === 'visible') start()

        return () => {
            pause()
            document.removeEventListener('visibilitychange', onVisibility)
        }
    }

    return { summary, refresh, markRead, markAllRead, startPolling }
}
