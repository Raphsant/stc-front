<script setup lang="ts">
import type { PanelRow } from '#shared/notifications'

const { summary, refresh, markRead, markAllRead, startPolling } = useNotifications()
const open = ref(false)
const busy = ref(false)

let stop: (() => void) | undefined
onMounted(() => { stop = startPolling() })
onBeforeUnmount(() => stop?.())
watch(open, (v) => { if (v) refresh() })

const attentionRows = computed(() => summary.value.rows.filter(r => r.severity !== 'info'))
const activityRows = computed(() => summary.value.rows.filter(r => r.severity === 'info'))
const badge = computed(() => (summary.value.attention > 9 ? '9+' : String(summary.value.attention)))

function rowProps(r: PanelRow) {
  return r.type === 'item'
    ? { icon: r.notification.icon, severity: r.severity, title: r.notification.title, body: r.notification.body, at: r.notification.occurredAt, unread: true }
    : { icon: r.icon, severity: r.severity, title: r.title, at: r.latestAt, count: r.count, unread: true }
}

async function openRow(row: PanelRow) {
  open.value = false
  if (row.type === 'item') {
    // Navigate even if marking fails; the next poll fixes the count.
    markRead([row.notification.id]).catch(() => {})
    await navigateTo(row.notification.link)
  } else {
    await navigateTo(row.link)
  }
}

async function readAll() {
  busy.value = true
  try { await markAllRead(summary.value.asOf) } finally { busy.value = false }
}
</script>

<template>
  <!-- Solo cliente: el popover usa un Teleport, que en SSR rompe la hidratación. -->
  <ClientOnly>
    <UPopover v-model:open="open" :content="{ align: 'end', sideOffset: 8, collisionPadding: 12 }">
      <button
        class="stc-top-icon"
        :title="summary.unread ? `Notificaciones (${summary.unread} sin leer)` : 'Notificaciones'"
        aria-label="Notificaciones"
      >
        <span v-if="summary.attention" class="nb stc-mono">{{ badge }}</span>
        <span v-else-if="summary.unread" class="nd" />
        <UIcon name="i-lucide-bell" class="w-[17px] h-[17px]" />
      </button>

      <template #content>
        <div class="nf">
          <div class="nf-head">
            <span class="nf-h">Notificaciones</span>
            <button v-if="summary.unread" class="nf-link" :disabled="busy" @click="readAll">
              Marcar todo como leído
            </button>
          </div>

          <div v-if="!summary.rows.length" class="nf-empty">
            <UIcon name="i-lucide-bell-off" class="w-6 h-6" />
            <p>Estás al día.</p>
          </div>

          <div v-else class="nf-body">
            <template v-if="attentionRows.length">
              <div class="nf-sec stc-eyebrow">Requieren atención</div>
              <NotificationsItem
                v-for="r in attentionRows"
                :key="r.type === 'item' ? r.notification.id : r.kind"
                v-bind="rowProps(r)"
                @open="openRow(r)"
              />
            </template>
            <template v-if="activityRows.length">
              <div class="nf-sec stc-eyebrow">Actividad</div>
              <NotificationsItem
                v-for="r in activityRows"
                :key="r.type === 'item' ? r.notification.id : r.kind"
                v-bind="rowProps(r)"
                @open="openRow(r)"
              />
            </template>
            <p v-if="summary.hiddenRows" class="nf-more">
              y {{ summary.hiddenRows }} {{ summary.hiddenRows === 1 ? 'grupo más' : 'grupos más' }}
            </p>
          </div>

          <NuxtLink to="/notifications" class="nf-foot" @click="open = false">
            Ver todas
            <UIcon name="i-lucide-arrow-right" class="w-3.5 h-3.5" />
          </NuxtLink>
        </div>
      </template>
    </UPopover>

    <template #fallback>
      <button class="stc-top-icon" aria-label="Notificaciones">
        <UIcon name="i-lucide-bell" class="w-[17px] h-[17px]" />
      </button>
    </template>
  </ClientOnly>
</template>

<style scoped>
.nb {
  position: absolute;
  top: -6px; right: -6px;
  min-width: 17px;
  height: 17px;
  padding: 0 4px;
  border-radius: 99px;
  display: grid;
  place-items: center;
  font-size: 10px;
  font-weight: 700;
  color: #fff;
  background: var(--red);
  box-shadow: 0 0 0 2px var(--bg);
}

.nf {
  width: min(380px, calc(100vw - 24px));
  display: flex;
  flex-direction: column;
  background: var(--panel);
}
.nf-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--line);
}
.nf-h { font-size: 13.5px; font-weight: 600; color: var(--text); }
.nf-link {
  font-size: 12px;
  color: var(--gold-soft);
  background: none;
  border: none;
  cursor: pointer;
}
.nf-link:hover { text-decoration: underline; }
.nf-link:disabled { opacity: .5; cursor: default; }
.nf-body {
  max-height: min(440px, 60vh);
  overflow-y: auto;
  padding: 4px 4px 8px;
}
.nf-sec { padding: 10px 12px 4px; }
.nf-more { padding: 6px 12px 2px; font-size: 11.5px; color: var(--faint); }
.nf-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 36px 16px;
  font-size: 13px;
  color: var(--dim);
}
.nf-empty .iconify { opacity: .5; }
.nf-foot {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 10px;
  border-top: 1px solid var(--line);
  font-size: 12.5px;
  font-weight: 500;
  color: var(--dim);
  text-decoration: none;
}
.nf-foot:hover { color: var(--text); }
</style>
