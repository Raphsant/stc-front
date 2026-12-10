<script setup lang="ts">
import type { PresentedNotification } from '#shared/notifications'

useSeoMeta({ title: 'Notificaciones - STC Control', description: 'Avisos de facturación, Discord y bitácora.' })

const PAGE_SIZE = 25
const SEVERITY_FILTERS = [
  { key: '',          label: 'Todas',              value: undefined },
  { key: 'attention', label: 'Requieren atención', value: 'critical,warning' },
  { key: 'activity',  label: 'Actividad',          value: 'info' },
]
const STATUS_FILTERS = [
  { key: 'all',    label: 'Todas' },
  { key: 'unread', label: 'Sin leer' },
  { key: 'read',   label: 'Leídas' },
]

const route = useRoute()
const router = useRouter()
const toast = useToast()
const { refresh: refreshBell, markRead, markAllRead } = useNotifications()

// The filters live in the URL, so a bell group ("14 órdenes nuevas") links straight to its view.
const q = (k: string) => (typeof route.query[k] === 'string' ? (route.query[k] as string) : '')
const kind = computed({
  get: () => q('kind') || 'all',
  set: v => setQuery({ kind: v === 'all' ? undefined : v }),
})
const severity = computed({
  get: () => (SEVERITY_FILTERS.some(f => f.key === q('severity')) ? q('severity') : ''),
  set: v => setQuery({ severity: v || undefined }),
})
const status = computed({
  get: () => (['unread', 'read'].includes(q('status')) ? q('status') : 'all'),
  set: v => setQuery({ status: v === 'all' ? undefined : v }),
})
const page = computed({
  get: () => Math.max(1, Number(q('page')) || 1),
  set: v => router.replace({ query: { ...route.query, page: v > 1 ? String(v) : undefined } }),
})

function setQuery(patch: Record<string, string | undefined>) {
  router.replace({ query: { ...route.query, ...patch, page: undefined } })
}

const severityParam = computed(() => SEVERITY_FILTERS.find(f => f.key === severity.value)?.value)

const { data, pending, error, refresh } = useFetch<{
  items: PresentedNotification[]
  total: number
  kinds: { kind: string; label: string; icon: string }[]
  asOf: string
  applied: { kind?: string; severity?: string }
}>('/api/notifications', {
  query: computed(() => ({
    kind: kind.value === 'all' ? undefined : kind.value,
    severity: severityParam.value,
    status: status.value,
    limit: PAGE_SIZE,
    offset: (page.value - 1) * PAGE_SIZE,
  })),
})

const items = computed(() => data.value?.items ?? [])
const total = computed(() => data.value?.total ?? 0)
// Marking things read can shrink the list under the current page (or the URL
// asked for a page past the end): go to the last page that has items.
watch(data, (d) => {
  if (d && !d.items.length && d.total > 0 && page.value > 1) {
    page.value = Math.max(1, Math.ceil(d.total / PAGE_SIZE))
  }
}, { immediate: true })

const kindOptions = computed(() => [
  { label: 'Todos los tipos', value: 'all' },
  ...(data.value?.kinds ?? []).map(k => ({ label: k.label, value: k.kind, icon: k.icon })),
])

async function open(n: PresentedNotification) {
  if (!n.read) markRead([n.id]).catch(() => {})
  await navigateTo(n.link)
}

async function toggleRead(n: PresentedNotification) {
  try {
    await markRead([n.id], !n.read)
    await refresh()
  } catch (e: any) {
    toast.add({ title: 'No se pudo actualizar', description: e?.statusMessage || '', color: 'error' })
  }
}

const busy = ref(false)
async function readAll() {
  busy.value = true
  try {
    // Filters and time from the same response, i.e. the list actually on screen,
    // never the filters just picked while their list is still loading.
    if (!data.value) return
    await markAllRead(data.value.asOf, data.value.applied)
    await refresh()
  } catch (e: any) {
    toast.add({ title: 'No se pudo actualizar', description: e?.statusMessage || '', color: 'error' })
  } finally {
    busy.value = false
  }
}

async function reload() {
  await Promise.all([refresh(), refreshBell()])
}
</script>

<template>
  <div class="np">
    <div class="stc-page-head">
      <div>
        <div class="stc-page-title">Notificaciones</div>
        <div class="stc-page-sub">Pagos fallidos, disputas, accesos a Discord, ventas y solicitudes de la bitácora.</div>
      </div>
      <div class="np-actions">
        <button class="stc-btn sm" :disabled="busy || pending || status === 'read' || !data" @click="readAll">
          <UIcon name="i-lucide-check-check" class="w-3.5 h-3.5" />
          Marcar todo como leído
        </button>
        <button class="stc-btn sm" :disabled="pending" @click="reload">
          <UIcon name="i-lucide-refresh-cw" class="w-3.5 h-3.5" :class="{ 'animate-spin': pending }" />
          Actualizar
        </button>
      </div>
    </div>

    <div class="np-filters">
      <USelect v-model="kind" :items="kindOptions" class="np-kind" />
      <div class="stc-seg">
        <button v-for="f in SEVERITY_FILTERS" :key="f.key" :class="{ on: severity === f.key }" @click="severity = f.key">
          {{ f.label }}
        </button>
      </div>
      <div class="stc-seg">
        <button v-for="f in STATUS_FILTERS" :key="f.key" :class="{ on: status === f.key }" @click="status = f.key">
          {{ f.label }}
        </button>
      </div>
    </div>

    <section v-if="error" class="stc-panel np-alert">
      <UIcon name="i-lucide-triangle-alert" class="w-5 h-5 flex-shrink-0" />
      <p>No se pudieron cargar las notificaciones: {{ error.data?.message || error.statusMessage || error.message }}</p>
    </section>

    <section v-else class="stc-panel np-list">
      <template v-if="pending && !data">
        <div v-for="i in 6" :key="i" class="np-skel">
          <USkeleton class="h-[30px] w-[30px] rounded-[5px]" />
          <div class="flex-1 space-y-1.5"><USkeleton class="h-3.5 w-48" /><USkeleton class="h-3 w-72" /></div>
        </div>
      </template>

      <div v-else-if="!items.length" class="stc-empty" style="padding:48px 20px">
        <UIcon name="i-lucide-bell-off" />
        <p>{{ status === 'unread' ? 'No hay notificaciones sin leer.' : 'No hay notificaciones con estos filtros.' }}</p>
      </div>

      <template v-else>
        <div v-for="n in items" :key="n.id" class="np-row">
          <NotificationsItem
            :icon="n.icon"
            :severity="n.severity"
            :title="n.title"
            :body="n.body"
            :at="n.occurredAt"
            :unread="!n.read"
            @open="open(n)"
          />
          <button
            class="stc-ibtn np-toggle"
            :title="n.read ? 'Marcar como no leída' : 'Marcar como leída'"
            @click="toggleRead(n)"
          >
            <UIcon :name="n.read ? 'i-lucide-mail' : 'i-lucide-mail-open'" class="w-4 h-4" />
          </button>
        </div>
      </template>

      <div v-if="total > PAGE_SIZE" class="np-pager">
        <UPagination v-model:page="page" :total="total" :items-per-page="PAGE_SIZE" size="sm" />
      </div>
    </section>
  </div>
</template>

<style scoped>
.np { display: flex; flex-direction: column; gap: 18px; max-width: 900px; width: 100%; }
.np-actions { display: flex; gap: 8px; flex-wrap: wrap; }
.np-filters { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
.np-kind { min-width: 210px; }
.np-alert { display: flex; gap: 12px; align-items: center; padding: 16px 18px; color: var(--red); font-size: 13px; }
.np-list { overflow: hidden; padding: 6px; }
.np-row {
  display: flex;
  align-items: center;
  gap: 6px;
  border-bottom: 1px solid var(--line);
}
.np-row:last-of-type { border-bottom: none; }
.np-toggle { flex-shrink: 0; margin-right: 6px; }
.np-skel { display: flex; gap: 11px; padding: 12px; }
.np-pager { display: flex; justify-content: center; padding: 14px 0 8px; border-top: 1px solid var(--line); }
</style>
