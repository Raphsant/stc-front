<script setup lang="ts">
import { canExport as mayExport } from '#shared/metricsAccess'
import { hasScope } from '#shared/permissions'

// Affiliates: members with a code that is their link and what a buyer types at
// checkout. This page only displays what stc-billing computed. Clicks, buyers
// and orders are for every role with metrics:counts; revenue, commission and
// what is owed need metrics:money (the server route enforces it).
useSeoMeta({
  title: 'Afiliados - STC Control',
  description: 'Códigos de afiliado: clics, compradores, ingresos y comisiones.',
})

const { session } = useUserSession()
const user = computed(() => session.value?.user)
const canEdit = computed(() => (user.value as any)?.role === 'superadmin')
const canMoney = computed(() => hasScope(user.value, 'metrics:money'))
const canCsv = computed(() => mayExport(user.value, 'affiliates'))

const presets = rangePresets()
const presetKey = ref('30d')
const preset = computed(() => presets.find(p => p.key === presetKey.value) ?? presets[0]!)
const query = computed(() => ({ from: preset.value.from, to: preset.value.to }))

const { data, pending, error, refresh } = useFetch<any>('/api/billing/metrics/affiliates', { query })
const d = computed(() => data.value?.data)
const loading = computed(() => pending.value && !data.value)

const FILTERS = [
  { key: 'on', label: 'Activos' },
  { key: 'all', label: 'Todos' },
] as const
const filter = ref<(typeof FILTERS)[number]['key']>('on')
const all = computed<any[]>(() => d.value?.affiliates ?? [])
const rows = computed(() => all.value.filter(a => filter.value === 'all' || a.active))

const exportHref = computed(() => `/api/billing/metrics/export?report=affiliates&from=${preset.value.from}&to=${preset.value.to}`)
const forbidden = computed(() => (error.value as any)?.statusCode === 403)
</script>

<template>
  <div class="ba-page">
    <div class="stc-page-head">
      <div>
        <div class="stc-page-title">Afiliados</div>
        <div class="stc-page-sub">
          Cada afiliado tiene un código: es su enlace y lo que el cliente escribe al pagar. La compra se acredita al código escrito o, si no, al último enlace visitado en 30 días.
        </div>
      </div>
      <div class="ba-head-actions">
        <button class="stc-btn sm" :disabled="pending" title="Actualizar" @click="refresh()">
          <UIcon name="i-lucide-refresh-cw" class="w-3.5 h-3.5" :class="{ 'animate-spin': pending }" />
        </button>
        <NuxtLink v-if="canEdit" to="/billing/affiliates/new" class="stc-btn gold sm">
          <UIcon name="i-lucide-plus" class="w-3.5 h-3.5" />
          Nuevo afiliado
        </NuxtLink>
      </div>
    </div>

    <div class="ba-filters">
      <div class="stc-seg">
        <button v-for="p in presets" :key="p.key" :class="{ on: presetKey === p.key }" @click="presetKey = p.key">{{ p.label }}</button>
      </div>
      <div class="ba-filters-right">
        <div class="stc-seg">
          <button v-for="f in FILTERS" :key="f.key" :class="{ on: filter === f.key }" @click="filter = f.key">{{ f.label }}</button>
        </div>
        <a v-if="canCsv" class="stc-btn sm" :href="exportHref" download><UIcon name="i-lucide-download" class="w-3.5 h-3.5" /> CSV</a>
      </div>
    </div>

    <section v-if="error" class="stc-panel ba-alert" :class="{ quiet: forbidden }">
      <UIcon :name="forbidden ? 'i-lucide-lock' : 'i-lucide-triangle-alert'" class="w-5 h-5 flex-shrink-0" />
      <div>
        <div class="ba-alert-t">{{ forbidden ? 'Sin permiso' : 'Error' }}</div>
        <p class="ba-alert-p">
          <template v-if="forbidden">Tu rol no puede ver los afiliados.</template>
          <template v-else>No se pudieron cargar los afiliados: {{ error.data?.message || error.statusMessage || error.message }}</template>
        </p>
      </div>
    </section>

    <template v-else>
      <div class="ba-tiles">
        <div class="stc-panel stc-tile">
          <div class="stc-tile-head"><span class="lbl">Clics</span><UIcon name="i-lucide-mouse-pointer-click" class="w-4 h-4" /></div>
          <div class="stc-tile-val ba-val"><USkeleton v-if="loading" class="h-8 w-20" /><template v-else>{{ formatCount(d?.totals?.clicks) }}</template></div>
          <div class="stc-tile-foot ba-foot-line">Visitas por enlaces de afiliado</div>
        </div>
        <div class="stc-panel stc-tile">
          <div class="stc-tile-head"><span class="lbl">Compradores</span><UIcon name="i-lucide-users" class="w-4 h-4" /></div>
          <div class="stc-tile-val ba-val gold"><USkeleton v-if="loading" class="h-8 w-20" /><template v-else>{{ formatCount(d?.totals?.buyers) }}</template></div>
          <div class="stc-tile-foot ba-foot-line">{{ countOf(d?.totals?.orders, 'orden pagada', 'órdenes pagadas') }} con un código</div>
        </div>
        <template v-if="canMoney">
          <div class="stc-panel stc-tile">
            <div class="stc-tile-head"><span class="lbl">Ingresos</span><UIcon name="i-lucide-banknote" class="w-4 h-4" /></div>
            <div class="stc-tile-val ba-val"><USkeleton v-if="loading" class="h-8 w-28" /><template v-else>{{ formatUsd(d?.totals?.net) }}</template></div>
            <div class="stc-tile-foot ba-foot-line">Cobrado menos reembolsos, renovaciones incluidas</div>
          </div>
          <div class="stc-panel stc-tile">
            <div class="stc-tile-head"><span class="lbl">Comisión</span><UIcon name="i-lucide-hand-coins" class="w-4 h-4" /></div>
            <div class="stc-tile-val ba-val"><USkeleton v-if="loading" class="h-8 w-28" /><template v-else>{{ formatUsd(d?.totals?.commission) }}</template></div>
            <div class="stc-tile-foot ba-foot-line">Ganada en el periodo · por pagar en total {{ formatUsd(d?.totals?.balance) }}</div>
          </div>
        </template>
      </div>

      <section class="stc-panel" style="overflow:hidden">
        <div v-if="loading" class="ba-pad"><USkeleton class="h-4 w-full" /><USkeleton class="h-4 w-3/5 mt-3" /></div>
        <div v-else-if="!rows.length" class="stc-empty" style="padding:48px 20px">
          <UIcon name="i-lucide-handshake" />
          <p v-if="!all.length">Todavía no hay afiliados.<template v-if="canEdit"> Crea el primero con «Nuevo afiliado».</template></p>
          <p v-else>Ningún afiliado activo. Cambia el filtro a «Todos».</p>
        </div>
        <div v-else class="ba-scroll">
          <table class="ba-table" :class="{ dim: pending }">
            <thead>
              <tr>
                <th>Código</th>
                <th>Miembro</th>
                <th>Descuento</th>
                <th class="num">Clics</th>
                <th class="num">Compradores</th>
                <th class="num">Órdenes</th>
                <th class="num">Clic a compra</th>
                <template v-if="canMoney">
                  <th class="num">Ingresos</th>
                  <th class="num">Comisión</th>
                  <th class="num">Por pagar</th>
                </template>
              </tr>
            </thead>
            <tbody>
              <tr v-for="a in rows" :key="a.id" class="ba-row" @click="navigateTo(`/billing/affiliates/${a.id}`)">
                <td>
                  <NuxtLink :to="`/billing/affiliates/${a.id}`" class="ba-code stc-mono" @click.stop>{{ a.code.toUpperCase() }}</NuxtLink>
                  <span v-if="!a.active" class="stc-badge outline ba-off">Apagado</span>
                </td>
                <td class="ba-member">
                  <span class="ba-name">{{ a.customer?.username || a.customer?.fullName || 'Sin Discord' }}</span>
                  <span class="ba-sub">{{ a.customer?.email || '—' }}</span>
                </td>
                <td>
                  <span :class="{ 'ba-faint': !a.discount }">{{ affiliateDiscountLabel(a.discount) }}</span>
                  <span v-if="canMoney" class="ba-sub">Comisión {{ bpsLabel(a.commissionBps) }}</span>
                </td>
                <td class="num stc-mono">{{ formatCount(a.clicks) }}</td>
                <td class="num stc-mono">{{ formatCount(a.buyers) }}</td>
                <td class="num stc-mono">{{ formatCount(a.orders) }}</td>
                <td class="num stc-mono">{{ formatRate(clickConversion(a.buyers, a.clicks)) }}</td>
                <template v-if="canMoney">
                  <td class="num stc-mono">{{ formatUsd(a.net) }}</td>
                  <td class="num stc-mono">{{ formatUsd(a.commission) }}</td>
                  <td class="num stc-mono" :class="{ 'ba-gold': a.lifetime?.balance > 0 }">{{ formatUsd(a.lifetime?.balance) }}</td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <p class="ba-foot">
        {{ asOfLabel(data?.as_of) }}. Días en hora de Chicago. Los clics son aproximados: una misma persona cuenta una vez cada 30 días y los robots conocidos no cuentan.
        <template v-if="canMoney">
          La comisión se calcula sobre cada pago cobrado de las compras acreditadas, renovaciones incluidas, con el porcentaje vigente ese día; un reembolso la descuenta.
          «Por pagar» es todo lo ganado menos los pagos registrados.
        </template>
      </p>
    </template>
  </div>
</template>

<style scoped>
.ba-page { display: flex; flex-direction: column; gap: 20px; }
.ba-head-actions { display: flex; gap: 8px; align-items: center; flex-shrink: 0; }
.ba-filters { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.ba-filters-right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.ba-filters .stc-seg { width: max-content; max-width: 100%; overflow-x: auto; }

.ba-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; }
.ba-val { font-size: 34px; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ba-foot-line { font-size: 12px; color: var(--dim); line-height: 1.4; min-height: 17px; }

.ba-alert { display: flex; align-items: flex-start; gap: 12px; padding: 16px 18px; color: var(--red); border-color: var(--red-line); background: var(--red-dim); }
.ba-alert.quiet { color: var(--dim); border-color: var(--line); background: var(--panel); }
.ba-alert-t { font-weight: 600; font-size: 14px; }
.ba-alert-p { font-size: 13px; color: var(--dim); margin-top: 3px; }

.ba-pad { padding: 18px 20px; }
.ba-scroll { overflow-x: auto; }
.ba-table { width: 100%; border-collapse: collapse; font-size: 13px; transition: opacity .14s; }
.ba-table.dim { opacity: .55; }
.ba-table th {
  text-align: left; padding: 12px 18px; white-space: nowrap;
  font-size: 10px; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: var(--faint);
  border-bottom: 1px solid var(--line);
}
.ba-table td { padding: 12px 18px; border-bottom: 1px solid var(--line); color: var(--text); vertical-align: middle; }
.ba-table tbody tr:last-child td { border-bottom: none; }
.ba-table .num { text-align: right; white-space: nowrap; }
.ba-row { cursor: pointer; }
.ba-row:hover td { background: rgba(255,255,255,.022); }
html:not(.dark) .ba-row:hover td { background: rgba(0,0,0,.02); }
.ba-code { font-weight: 600; font-size: 13.5px; color: var(--text); white-space: nowrap; }
.ba-table td { white-space: nowrap; }
.ba-row:hover .ba-code { color: var(--gold-soft); }
.ba-off { margin-left: 8px; }
.ba-member { min-width: 160px; max-width: 240px; }
.ba-name { display: block; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ba-sub { display: block; font-size: 11.5px; color: var(--faint); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ba-faint { color: var(--faint); }
.ba-gold { color: var(--gold-soft) !important; }
.ba-foot { font-size: 12px; color: var(--faint); line-height: 1.55; max-width: 900px; }

@media (max-width: 640px) {
  .ba-table th, .ba-table td { padding: 10px 14px; }
  .ba-val { font-size: 28px; }
}
</style>
