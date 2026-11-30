<script setup lang="ts">
useSeoMeta({
  title: 'Cupones - STC Control',
  description: 'Códigos de descuento del checkout de stc-billing.',
})

const { session } = useUserSession()
const canEdit = computed(() => (session.value?.user as any)?.role === 'superadmin')
const toast = useToast()

const FILTERS = [
  { key: 'all', label: 'Todos' },
  { key: 'on',  label: 'Activos' },
  { key: 'off', label: 'Apagados' },
] as const
const filter = ref<(typeof FILTERS)[number]['key']>('all')

const { data, pending, error, refresh } = useFetch<{ coupons: any[] }>('/api/billing/coupons', { default: () => ({ coupons: [] }) })
// Archived products too: a coupon made before may still name one.
const { data: products } = useFetch<any[]>('/api/billing/products', { query: { archived: '1' }, default: () => [] })

const coupons = computed(() => data.value?.coupons ?? [])
const rows = computed(() =>
  coupons.value.filter(c => filter.value === 'all' || (filter.value === 'on') === !!c.active))

const productName = computed(() => new Map((products.value ?? []).map(p => [p.id, p.name as string])))
function productNames(c: any): string[] {
  return (c.serviceIds ?? []).map((id: string) => productName.value.get(id) ?? 'Producto eliminado')
}

function uses(c: any) {
  return c.maxRedemptions != null ? `${c.timesRedeemed} de ${c.maxRedemptions}` : String(c.timesRedeemed)
}

/** The terms never reached Stripe: the code cannot be used on a subscription yet. */
const notSynced = (c: any) => !!c.syncError || !c.stripeCouponId

// ── Acciones ────────────────────────────────────────────────────────────────

const busy = ref<string | null>(null)

/** Runs a write, then toasts success, a partial success (saved but not in Stripe) or the error. */
async function run(key: string, ok: string, fn: () => Promise<any>) {
  if (busy.value) return
  busy.value = key
  try {
    const result = await fn()
    const issue = syncProblems(result?.sync)
    toast.add(issue
      ? { title: 'No llegó a Stripe', description: issue, color: 'warning' }
      : { title: ok, color: 'success' })
    await refresh()
  } catch (e: any) {
    toast.add({ title: 'No se pudo completar', description: e?.data?.message || e?.statusMessage || e?.message || '', color: 'error' })
  } finally {
    busy.value = null
  }
}

const toggle = (c: any) =>
  run(c.id, c.active ? `Cupón ${c.code.toUpperCase()} apagado` : `Cupón ${c.code.toUpperCase()} activado`, () =>
    $fetch(`/api/billing/coupons/${c.id}`, { method: 'PATCH', body: { active: !c.active } }))

const sync = (c: any) =>
  run(c.id, `Cupón ${c.code.toUpperCase()} sincronizado con Stripe`, () =>
    $fetch(`/api/billing/coupons/${c.id}/sync`, { method: 'POST' }))

// ── Crear / editar límites ─────────────────────────────────────────────────

const modalOpen = ref(false)
const selected = ref<any | null>(null)
function openCreate() { selected.value = null; modalOpen.value = true }
function openEdit(c: any) { selected.value = c; modalOpen.value = true }
/** From the edit form: "the terms cannot change, create a new one". */
async function createInstead() {
  modalOpen.value = false
  await nextTick()
  openCreate()
}
</script>

<template>
  <div class="bc-page">
    <div class="stc-page-head">
      <div>
        <div class="stc-page-title">Cupones</div>
        <div class="stc-page-sub">Códigos de descuento del checkout. Cada cliente puede usar un código una sola vez.</div>
      </div>
      <div class="bc-head-actions">
        <button class="stc-btn sm" :disabled="pending" title="Actualizar" @click="refresh()">
          <UIcon name="i-lucide-refresh-cw" class="w-3.5 h-3.5" :class="{ 'animate-spin': pending }" />
        </button>
        <button v-if="canEdit" class="stc-btn gold sm" @click="openCreate">
          <UIcon name="i-lucide-plus" class="w-3.5 h-3.5" />
          Nuevo cupón
        </button>
      </div>
    </div>

    <div class="bc-filters">
      <div class="stc-seg">
        <button v-for="f in FILTERS" :key="f.key" :class="{ on: filter === f.key }" @click="filter = f.key">{{ f.label }}</button>
      </div>
    </div>

    <section v-if="error" class="stc-panel bc-alert">
      <UIcon name="i-lucide-triangle-alert" class="w-5 h-5 flex-shrink-0" />
      <div>
        <div class="bc-alert-t">Error</div>
        <p class="bc-alert-p">No se pudieron cargar los cupones: {{ error.data?.message || error.statusMessage || error.message }}</p>
      </div>
    </section>

    <section v-else class="stc-panel bc-table" :class="{ editable: canEdit }" style="overflow:hidden">
      <template v-if="pending && !coupons.length">
        <div v-for="i in 3" :key="i" class="bc-row">
          <div class="bc-grid">
            <div class="space-y-1.5"><USkeleton class="h-4 w-32" /><USkeleton class="h-3 w-24" /></div>
            <USkeleton class="h-4 w-20" />
            <USkeleton class="h-3.5 w-12" />
            <USkeleton class="h-3.5 w-20 bc-col-exp" />
            <USkeleton class="h-3.5 w-28 bc-col-prod" />
            <USkeleton class="h-5 w-16 rounded-md" />
          </div>
        </div>
      </template>

      <div v-else-if="!rows.length" class="stc-empty" style="padding:48px 20px">
        <UIcon name="i-lucide-ticket-percent" />
        <p v-if="!coupons.length">Todavía no hay cupones.<template v-if="canEdit"> Crea el primero con «Nuevo cupón».</template></p>
        <p v-else>Ningún cupón coincide con el filtro.</p>
      </div>

      <template v-else>
        <div class="bc-thead bc-grid">
          <span class="stc-eyebrow">Código</span>
          <span class="stc-eyebrow">Descuento</span>
          <span class="stc-eyebrow">Usos</span>
          <span class="stc-eyebrow bc-col-exp">Vence</span>
          <span class="stc-eyebrow bc-col-prod">Productos</span>
          <span class="stc-eyebrow">Estado</span>
          <span v-if="canEdit" />
        </div>

        <div v-for="c in rows" :key="c.id" class="bc-row" :class="{ dim: busy === c.id }">
          <div class="bc-grid">
            <div class="min-w-0 bc-code-col">
              <div class="bc-code stc-mono">
                {{ c.code.toUpperCase() }}
                <UIcon v-if="notSynced(c)" name="i-lucide-cloud-alert" class="w-4 h-4 bc-warn" title="No está en Stripe" />
              </div>
              <div class="bc-sub">{{ c.name || 'Sin nombre interno' }} · {{ formatBillingDate(c.createdAt) }}</div>
            </div>

            <div class="bc-value">
              <span class="bc-amount">{{ couponValue(c) }}</span>
              <span class="bc-sub">{{ couponDuration(c) }}</span>
              <!-- Shown where the Vence column does not fit. -->
              <span v-if="c.redeemBy" class="bc-sub bc-exp-inline">Vence {{ formatBillingDate(c.redeemBy) }}</span>
            </div>

            <div class="bc-uses">
              <span class="stc-mono">{{ uses(c) }}</span>
              <span class="bc-sub">{{ c.maxRedemptions != null ? 'usos' : 'sin límite' }}</span>
            </div>

            <div class="bc-col-exp bc-text">{{ c.redeemBy ? formatBillingDate(c.redeemBy) : 'No vence' }}</div>

            <div class="bc-col-prod bc-text">
              <template v-if="!(c.serviceIds ?? []).length">Todos</template>
              <template v-else>
                <span v-for="(n, i) in productNames(c)" :key="i" class="bc-chip">{{ n }}</span>
              </template>
            </div>

            <div class="bc-status">
              <span class="stc-badge" :class="couponStatus(c).tone">{{ couponStatus(c).label }}</span>
            </div>

            <div v-if="canEdit" class="bc-actions">
              <button
                class="bc-icon" :title="c.active ? 'Apagar' : 'Activar'" :aria-label="`${c.active ? 'Apagar' : 'Activar'} ${c.code.toUpperCase()}`"
                :disabled="!!busy" @click="toggle(c)"
              >
                <UIcon :name="c.active ? 'i-lucide-pause' : 'i-lucide-play'" class="w-4 h-4" />
              </button>
              <button class="bc-icon" title="Editar límites" :aria-label="`Editar límites de ${c.code.toUpperCase()}`" :disabled="!!busy" @click="openEdit(c)">
                <UIcon name="i-lucide-sliders-horizontal" class="w-4 h-4" />
              </button>
            </div>
          </div>

          <!-- Until the terms are in Stripe a subscription cannot take the code. -->
          <div v-if="notSynced(c)" class="bc-note">
            <UIcon name="i-lucide-cloud-alert" class="w-4 h-4" />
            <span>
              <b>Este cupón no está en Stripe.</b>
              <template v-if="c.syncError"> {{ c.syncError }}.</template>
              Hasta sincronizarlo solo funciona en productos de pago único, no en suscripciones.
            </span>
            <button v-if="canEdit" class="stc-btn sm" :disabled="!!busy" @click="sync(c)">
              <UIcon name="i-lucide-refresh-cw" class="w-3.5 h-3.5" :class="{ 'animate-spin': busy === c.id }" />
              Sincronizar
            </button>
          </div>
        </div>
      </template>
    </section>

    <p class="bc-foot">
      Un cupón no se elimina: se apaga. Su código, descuento y duración no se pueden cambiar; para otros términos se crea un cupón nuevo.
    </p>

    <BillingCouponModal
      v-model:open="modalOpen" :coupon="selected" :products="products ?? []"
      @saved="refresh()" @create-new="createInstead"
    />
  </div>
</template>

<style scoped>
.bc-page { display: flex; flex-direction: column; gap: 20px; }
.bc-head-actions { display: flex; gap: 8px; align-items: center; }
.bc-filters { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.bc-filters .stc-seg { width: max-content; max-width: 100%; overflow-x: auto; }

.bc-alert { display: flex; align-items: flex-start; gap: 12px; padding: 16px 18px; color: var(--red); border-color: var(--red-line); background: var(--red-dim); }
.bc-alert-t { font-weight: 600; font-size: 14px; }
.bc-alert-p { font-size: 13px; color: var(--dim); margin-top: 3px; }

.bc-grid {
  display: grid;
  grid-template-columns: minmax(170px, 1.5fr) 120px 90px 110px minmax(120px, 1.1fr) 96px;
  align-items: center; gap: 14px;
}
.bc-table.editable .bc-grid { grid-template-columns: minmax(170px, 1.5fr) 120px 90px 110px minmax(120px, 1.1fr) 96px 72px; }
.bc-thead { padding: 14px 22px; border-bottom: 1px solid var(--line); }
.bc-row { padding: 13px 22px; border-bottom: 1px solid var(--line); transition: opacity .14s; }
.bc-row:last-of-type { border-bottom: none; }
.bc-row.dim { opacity: .55; }
.bc-code { display: flex; align-items: center; gap: 6px; font-size: 13.5px; font-weight: 600; color: var(--text); overflow-wrap: anywhere; }
.bc-warn { color: var(--red); flex-shrink: 0; }
.bc-sub { display: block; font-size: 11.5px; color: var(--faint); margin-top: 3px; }
.bc-exp-inline { display: none; }
.bc-amount { display: block; font-size: 13.5px; font-weight: 600; color: var(--text); }
.bc-uses { font-size: 13px; color: var(--text); }
.bc-text { font-size: 12.5px; color: var(--dim); }
.bc-col-prod { display: flex; flex-wrap: wrap; gap: 4px; }
.bc-chip { font-size: 11px; padding: 1px 8px; border-radius: 999px; border: 1px solid var(--line-2); color: var(--dim); }
.bc-actions { display: flex; justify-content: flex-end; gap: 4px; }
.bc-icon {
  width: 30px; height: 30px; display: grid; place-items: center; border-radius: var(--r-sm); cursor: pointer;
  color: var(--dim); background: transparent; border: 1px solid transparent;
}
.bc-icon:hover:not(:disabled) { color: var(--gold-soft); border-color: var(--line-2); }
.bc-icon:disabled { opacity: .4; cursor: not-allowed; }

.bc-note {
  display: flex; align-items: flex-start; gap: 10px; margin-top: 11px; padding: 10px 12px;
  font-size: 12.5px; line-height: 1.5; color: var(--dim);
  border: 1px solid var(--red-line); background: var(--red-dim); border-radius: var(--r-sm);
}
.bc-note > .iconify { color: var(--red); flex-shrink: 0; margin-top: 2px; }
.bc-note > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.bc-note b { color: var(--text); font-weight: 600; }
.bc-note .stc-btn { flex-shrink: 0; }
.bc-foot { font-size: 12px; color: var(--faint); }

/* Sized by the panel, not the window: the sidebar takes part of the width. */
.bc-table { container-type: inline-size; }
@container (max-width: 900px) {
  .bc-grid { grid-template-columns: minmax(150px, 1.5fr) 110px 80px minmax(110px, 1fr) 90px; }
  .bc-table.editable .bc-grid { grid-template-columns: minmax(150px, 1.5fr) 110px 80px minmax(110px, 1fr) 90px 72px; }
  .bc-col-exp { display: none; }
  .bc-exp-inline { display: block; }
}
@container (max-width: 640px) {
  .bc-thead { display: none; }
  .bc-row { padding: 14px 16px; }
  .bc-grid, .bc-table.editable .bc-grid { grid-template-columns: 1fr auto; gap: 8px 10px; }
  .bc-code-col { grid-column: 1; grid-row: 1; }
  .bc-status   { grid-column: 2; grid-row: 1; justify-self: end; }
  .bc-value    { grid-column: 1; grid-row: 2; }
  .bc-uses     { grid-column: 2; grid-row: 2; justify-self: end; text-align: right; }
  .bc-col-prod { grid-column: 1; grid-row: 3; }
  .bc-actions  { grid-column: 2; grid-row: 3; }
  .bc-note { flex-wrap: wrap; }
}
</style>
