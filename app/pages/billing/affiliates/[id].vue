<script setup lang="ts">
import { hasScope } from '#shared/permissions'

// One affiliate: their link, the discount their code gives, what they brought,
// and (with metrics:money) their commission and the payouts recorded for them.
// Paying an affiliate happens outside the system; here it is only noted.
const route = useRoute()
const id = computed(() => String(route.params.id))
const { session } = useUserSession()
const user = computed(() => session.value?.user)
const canEdit = computed(() => (user.value as any)?.role === 'superadmin')
const canMoney = computed(() => hasScope(user.value, 'metrics:money'))
const toast = useToast()

const { data: affiliate, error, refresh: refreshAffiliate } = await useFetch<any>(() => `/api/billing/affiliates/${id.value}`)
useSeoMeta({ title: () => `${affiliate.value?.code?.toUpperCase() ?? 'Afiliado'} - STC Control` })

const presets = rangePresets()
const presetKey = ref('30d')
const preset = computed(() => presets.find(p => p.key === presetKey.value) ?? presets[0]!)
const { data: report, pending: reportPending, refresh: refreshReport } = useFetch<any>('/api/billing/metrics/affiliates', {
  query: computed(() => ({ from: preset.value.from, to: preset.value.to })),
})
/** This affiliate's line of the report: the period's numbers and the totals since they started. */
const numbers = computed(() => (report.value?.data?.affiliates ?? []).find((a: any) => a.id === id.value))
const numbersLoading = computed(() => reportPending.value && !report.value)

const { data: orders, pending: ordersPending, refresh: refreshOrders } = useFetch<any[]>(() => `/api/billing/affiliates/${id.value}/orders`, {
  query: { limit: 100 }, default: () => [],
})
const { data: products } = useFetch<any[]>('/api/billing/products', { query: { archived: '1' }, default: () => [] })
const productName = computed(() => new Map((products.value ?? []).map(p => [p.id, p.name as string])))

const refreshAll = () => Promise.all([refreshAffiliate(), refreshReport(), refreshOrders()])

const coupon = computed(() => affiliate.value?.coupon ?? null)
const discountOn = computed(() => !!coupon.value?.active)
const notSynced = computed(() => discountOn.value && (!!coupon.value.syncError || !coupon.value.stripeCouponId))

// ── Enlace ─────────────────────────────────────────────────────────────────
const copied = ref(false)
async function copyLink() {
  try {
    await navigator.clipboard.writeText(affiliate.value.link)
    copied.value = true
    setTimeout(() => { copied.value = false }, 1800)
  } catch {
    toast.add({ title: 'No se pudo copiar', description: 'Selecciona el enlace y cópialo a mano.', color: 'warning' })
  }
}

// ── Acciones ───────────────────────────────────────────────────────────────
const busy = ref<string | null>(null)
async function run(key: string, ok: string, fn: () => Promise<any>) {
  if (busy.value) return false
  busy.value = key
  try {
    const result = await fn()
    const issue = syncProblems(result?.sync)
    toast.add(issue ? { title: 'No llegó a Stripe', description: issue, color: 'warning' } : { title: ok, color: 'success' })
    await refreshAll()
    return true
  } catch (e: any) {
    toast.add({ title: 'No se pudo completar', description: e?.data?.message || e?.statusMessage || e?.message || '', color: 'error' })
    return false
  } finally {
    busy.value = null
  }
}

const toggleActive = () =>
  run('active', affiliate.value.active ? 'Afiliado apagado: su código ya no acredita compras' : 'Afiliado activado', () =>
    $fetch(`/api/billing/affiliates/${id.value}`, { method: 'PATCH', body: { active: !affiliate.value.active } }))

// Comisión
const editingRate = ref(false)
const rateText = ref('')
const rateBps = computed(() => percentToBps(rateText.value))
function openRate() { rateText.value = bpsToInput(affiliate.value.commissionBps); editingRate.value = true }
async function saveRate() {
  if (rateBps.value == null) return
  if (await run('rate', 'Comisión actualizada para los pagos desde ahora', () =>
    $fetch(`/api/billing/affiliates/${id.value}`, { method: 'PATCH', body: { commissionBps: rateBps.value } }))) editingRate.value = false
}

// Descuento
const discountOpen = ref(false)
const discountBody = ref<Record<string, unknown> | null>(null)
const discountProblem = ref<string | null>(null)
async function saveDiscount() {
  if (!discountBody.value) return
  if (await run('discount', 'Descuento guardado', () =>
    $fetch(`/api/billing/affiliates/${id.value}/discount`, { method: 'POST', body: discountBody.value }))) discountOpen.value = false
}
const removeDiscount = () =>
  run('discount', 'Descuento quitado: el código solo rastrea', () =>
    $fetch(`/api/billing/affiliates/${id.value}/discount`, { method: 'DELETE' }))

// Pagos al afiliado
const payoutOpen = ref(false)
const payoutAmount = ref('')
const payoutDay = ref('')
const payoutNote = ref('')
const payoutCents = computed(() => parseMoneyInput(payoutAmount.value))
function openPayout() {
  const balance = numbers.value?.lifetime?.balance
  payoutAmount.value = balance > 0 ? centsToInput(balance) : ''
  payoutDay.value = chicagoDay()
  payoutNote.value = ''
  payoutOpen.value = true
}
async function savePayout() {
  if (!payoutCents.value || !/^\d{4}-\d{2}-\d{2}$/.test(payoutDay.value)) return
  if (await run('payout', 'Pago registrado', () =>
    $fetch(`/api/billing/affiliates/${id.value}/payouts`, {
      method: 'POST',
      body: { amount: payoutCents.value, paidOn: payoutDay.value, note: payoutNote.value.trim() || null },
    }))) payoutOpen.value = false
}
const voidPayout = (p: any) =>
  run(p.id, 'Pago anulado', () => $fetch(`/api/billing/affiliates/payouts/${p.id}/void`, { method: 'POST' }))
</script>

<template>
  <div class="ad-page">
    <NuxtLink to="/billing/affiliates" class="ad-back"><UIcon name="i-lucide-arrow-left" class="w-3.5 h-3.5" /> Afiliados</NuxtLink>

    <section v-if="error || !affiliate" class="stc-panel ad-alert">
      <UIcon name="i-lucide-triangle-alert" class="w-5 h-5 flex-shrink-0" />
      <p>No se pudo cargar el afiliado: {{ error?.data?.message || error?.statusMessage || error?.message || 'no existe' }}</p>
    </section>

    <template v-else>
      <div class="stc-page-head">
        <div class="min-w-0">
          <div class="stc-page-title ad-title">
            <span class="stc-mono">{{ affiliate.code.toUpperCase() }}</span>
            <span class="stc-badge" :class="affiliate.active ? 'green' : 'outline'">{{ affiliate.active ? 'Activo' : 'Apagado' }}</span>
          </div>
          <div class="stc-page-sub ad-member">
            <BillingCustomer :customer="affiliate.customer" />
          </div>
        </div>
        <div class="ad-head-actions">
          <button class="stc-btn sm" :disabled="!!busy" title="Actualizar" @click="refreshAll()">
            <UIcon name="i-lucide-refresh-cw" class="w-3.5 h-3.5" />
          </button>
          <button v-if="canEdit" class="stc-btn sm" :disabled="!!busy" @click="toggleActive">
            <UIcon :name="affiliate.active ? 'i-lucide-pause' : 'i-lucide-play'" class="w-3.5 h-3.5" />
            {{ affiliate.active ? 'Apagar' : 'Activar' }}
          </button>
        </div>
      </div>

      <!-- Enlace -->
      <section class="stc-panel ad-link">
        <div class="ad-link-main">
          <span class="stc-eyebrow">Enlace de afiliado</span>
          <div class="ad-link-row">
            <input class="stc-input stc-mono" :value="affiliate.link" readonly aria-label="Enlace de afiliado" @focus="($event.target as HTMLInputElement).select()">
            <button class="stc-btn gold" type="button" @click="copyLink">
              <UIcon :name="copied ? 'i-lucide-check' : 'i-lucide-copy'" class="w-4 h-4" />
              {{ copied ? 'Copiado' : 'Copiar' }}
            </button>
          </div>
          <p class="ad-hint">
            Sirve en cualquier página pública añadiendo <span class="stc-mono">?ref={{ affiliate.code }}</span> (por ejemplo, la de un producto).
            Quien entra por el enlace queda acreditado a este afiliado durante 30 días; escribir <span class="stc-mono">{{ affiliate.code.toUpperCase() }}</span> al pagar hace lo mismo.
            <template v-if="!affiliate.active"> <b>Está apagado: ahora mismo no acredita compras.</b></template>
          </p>
        </div>
      </section>

      <!-- Números -->
      <div class="ad-filters">
        <div class="stc-seg">
          <button v-for="p in presets" :key="p.key" :class="{ on: presetKey === p.key }" @click="presetKey = p.key">{{ p.label }}</button>
        </div>
      </div>
      <div class="ad-tiles">
        <div class="stc-panel stc-tile">
          <div class="stc-tile-head"><span class="lbl">Clics</span><UIcon name="i-lucide-mouse-pointer-click" class="w-4 h-4" /></div>
          <div class="stc-tile-val ad-val"><USkeleton v-if="numbersLoading" class="h-8 w-20" /><template v-else>{{ formatCount(numbers?.clicks) }}</template></div>
          <div class="stc-tile-foot ad-foot-line">Clic a compra {{ formatRate(clickConversion(numbers?.buyers, numbers?.clicks)) }}</div>
        </div>
        <div class="stc-panel stc-tile">
          <div class="stc-tile-head"><span class="lbl">Compradores</span><UIcon name="i-lucide-users" class="w-4 h-4" /></div>
          <div class="stc-tile-val ad-val gold"><USkeleton v-if="numbersLoading" class="h-8 w-20" /><template v-else>{{ formatCount(numbers?.buyers) }}</template></div>
          <div class="stc-tile-foot ad-foot-line">{{ formatCount(numbers?.lifetime?.buyers) }} desde que empezó</div>
        </div>
        <template v-if="canMoney">
          <div class="stc-panel stc-tile">
            <div class="stc-tile-head"><span class="lbl">Ingresos</span><UIcon name="i-lucide-banknote" class="w-4 h-4" /></div>
            <div class="stc-tile-val ad-val"><USkeleton v-if="numbersLoading" class="h-8 w-28" /><template v-else>{{ formatUsd(numbers?.net) }}</template></div>
            <div class="stc-tile-foot ad-foot-line">Comisión del periodo {{ formatUsd(numbers?.commission) }}</div>
          </div>
          <div class="stc-panel stc-tile">
            <div class="stc-tile-head"><span class="lbl">Por pagar</span><UIcon name="i-lucide-hand-coins" class="w-4 h-4" /></div>
            <div class="stc-tile-val ad-val"><USkeleton v-if="numbersLoading" class="h-8 w-28" /><template v-else>{{ formatUsd(numbers?.lifetime?.balance) }}</template></div>
            <div class="stc-tile-foot ad-foot-line">Ganado {{ formatUsd(numbers?.lifetime?.earned) }} · pagado {{ formatUsd(numbers?.lifetime?.paid) }}</div>
          </div>
        </template>
      </div>

      <div class="ad-two">
        <!-- Descuento -->
        <section class="stc-panel">
          <div class="stc-panel-head">
            <div class="stc-panel-title"><UIcon name="i-lucide-ticket-percent" class="w-[18px] h-[18px]" /> Descuento del código</div>
            <div v-if="canEdit" class="ad-panel-actions">
              <button class="stc-btn sm" :disabled="!!busy" @click="discountOpen = true">{{ discountOn ? 'Cambiar' : 'Añadir descuento' }}</button>
              <button v-if="discountOn" class="stc-btn sm" :disabled="!!busy" @click="removeDiscount">Quitar</button>
            </div>
          </div>
          <div class="ad-pad">
            <template v-if="discountOn">
              <dl class="ad-dl">
                <div><dt>Descuento</dt><dd>{{ couponValue(coupon) }}</dd></div>
                <div><dt>Duración</dt><dd>{{ couponDuration(coupon) }}</dd></div>
                <div><dt>Usos</dt><dd>{{ coupon.maxRedemptions != null ? `${coupon.timesRedeemed} de ${coupon.maxRedemptions}` : coupon.timesRedeemed }}</dd></div>
                <div><dt>Vence</dt><dd>{{ coupon.redeemBy ? formatBillingDate(coupon.redeemBy) : 'No vence' }}</dd></div>
                <div><dt>Estado</dt><dd><span class="stc-badge" :class="couponStatus(coupon).tone">{{ couponStatus(coupon).label }}</span></dd></div>
                <div>
                  <dt>Productos</dt>
                  <dd>{{ (coupon.serviceIds ?? []).length ? coupon.serviceIds.map((s: string) => productName.get(s) ?? 'Producto eliminado').join(', ') : 'Todos' }}</dd>
                </div>
              </dl>
              <p v-if="notSynced" class="ad-warn">
                <UIcon name="i-lucide-cloud-alert" class="w-4 h-4" />
                <span>Este descuento no está en Stripe<template v-if="coupon.syncError"> ({{ coupon.syncError }})</template>: hasta sincronizarlo desde Cupones solo funciona en productos de pago único.</span>
              </p>
              <p class="ad-hint">Quien entra por el enlace recibe el descuento sin escribir nada. Cambiar el importe o la duración crea un cupón nuevo con el mismo código; las suscripciones que ya lo usan conservan el anterior.</p>
            </template>
            <p v-else class="ad-hint">Sin descuento: el código y el enlace solo dicen quién envió al cliente. El precio no cambia.</p>
          </div>
        </section>

        <!-- Comisión -->
        <section v-if="canMoney" class="stc-panel">
          <div class="stc-panel-head">
            <div class="stc-panel-title"><UIcon name="i-lucide-percent" class="w-[18px] h-[18px]" /> Comisión</div>
            <button v-if="canEdit && !editingRate" class="stc-btn sm" :disabled="!!busy" @click="openRate">Cambiar</button>
          </div>
          <div class="ad-pad">
            <form v-if="editingRate" class="ad-rate-form" @submit.prevent="saveRate">
              <span class="ad-unit"><input v-model="rateText" class="stc-input stc-mono ad-num" inputmode="decimal" maxlength="6" aria-label="Comisión en porcentaje" autofocus> %</span>
              <button type="submit" class="stc-btn gold sm" :disabled="rateBps == null || !!busy">Guardar</button>
              <button type="button" class="stc-btn sm" :disabled="!!busy" @click="editingRate = false">Cancelar</button>
            </form>
            <div v-else class="ad-rate">{{ bpsLabel(affiliate.commissionBps) }}</div>
            <p class="ad-hint">De lo que paga cada cliente acreditado, en cada pago y renovación. Un cambio vale para los pagos desde ese momento; los anteriores conservan su porcentaje.</p>
            <ul v-if="(affiliate.rates ?? []).length > 1" class="ad-rates">
              <li v-for="r in affiliate.rates" :key="r.id">
                <span class="stc-mono">{{ bpsLabel(r.percentBps) }}</span>
                <span>desde {{ formatBillingDate(r.effectiveFrom) }} · {{ r.createdBy }}</span>
              </li>
            </ul>
          </div>
        </section>
      </div>

      <!-- Pagos al afiliado -->
      <section v-if="canMoney" class="stc-panel" style="overflow:hidden">
        <div class="stc-panel-head">
          <div class="stc-panel-title"><UIcon name="i-lucide-hand-coins" class="w-[18px] h-[18px]" /> Pagos al afiliado</div>
          <button v-if="canEdit" class="stc-btn sm" :disabled="!!busy" @click="openPayout"><UIcon name="i-lucide-plus" class="w-3.5 h-3.5" /> Registrar pago</button>
        </div>
        <div v-if="!(affiliate.payouts ?? []).length" class="ad-pad"><p class="ad-hint">Sin pagos registrados. El pago se hace fuera del sistema; aquí solo se anota para llevar el saldo.</p></div>
        <div v-else class="ad-scroll">
          <table class="ad-table">
            <thead><tr><th>Fecha</th><th class="num">Importe</th><th>Nota</th><th>Registró</th><th /></tr></thead>
            <tbody>
              <tr v-for="p in affiliate.payouts" :key="p.id" :class="{ voided: p.voidedAt }">
                <td class="stc-mono">{{ p.paidOn }}</td>
                <td class="num stc-mono">{{ formatUsd(p.amount) }}</td>
                <td class="ad-note">{{ p.note || '—' }}</td>
                <td class="ad-dim">{{ p.createdBy }}</td>
                <td class="num">
                  <span v-if="p.voidedAt" class="stc-badge outline">Anulado</span>
                  <button v-else-if="canEdit" class="ad-linkbtn" :disabled="!!busy" @click="voidPayout(p)">Anular</button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Compras acreditadas -->
      <section class="stc-panel" style="overflow:hidden">
        <div class="stc-panel-head">
          <div class="stc-panel-title"><UIcon name="i-lucide-receipt" class="w-[18px] h-[18px]" /> Compras acreditadas</div>
        </div>
        <div v-if="ordersPending && !orders?.length" class="ad-pad"><USkeleton class="h-4 w-full" /><USkeleton class="h-4 w-3/5 mt-3" /></div>
        <div v-else-if="!orders?.length" class="stc-empty" style="padding:40px 20px"><UIcon name="i-lucide-receipt" /><p>Todavía nadie ha comprado con este código.</p></div>
        <div v-else class="ad-scroll">
          <table class="ad-table">
            <thead>
              <tr>
                <th>Pagada</th><th>Cliente</th><th>Producto</th><th class="num">Orden</th>
                <template v-if="canMoney"><th class="num">Cobrado</th><th class="num">Comisión</th></template>
              </tr>
            </thead>
            <tbody>
              <tr v-for="o in orders" :key="o.id">
                <td class="ad-dim">{{ formatBillingDate(o.paidAt) }}</td>
                <td class="ad-cust"><BillingCustomer :customer="o.customer" /></td>
                <td>
                  {{ o.productName }}
                  <span class="ad-sub">{{ o.kind === 'recurring' ? countOf(o.payments, 'pago', 'pagos') : 'Pago único' }}<template v-if="o.status !== 'paid'"> · {{ statusMeta(ORDER_STATUS, o.status).label }}</template></span>
                </td>
                <td class="num">
                  <NuxtLink :to="`/billing/orders/${o.id}`" class="ad-order stc-mono">{{ formatMoney(o.total, o.currency) }}</NuxtLink>
                  <span v-if="o.discount" class="ad-sub">−{{ formatMoney(o.discount, o.currency) }} desc.</span>
                </td>
                <template v-if="canMoney">
                  <td class="num stc-mono">{{ formatUsd(o.collected) }}</td>
                  <td class="num stc-mono">{{ formatUsd(o.commission) }}</td>
                </template>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>

    <!-- Descuento -->
    <UModal v-model:open="discountOpen" :dismissible="busy !== 'discount'">
      <template #content>
        <form class="ad-modal" @submit.prevent="saveDiscount">
          <h3 class="ad-modal-title">Descuento de {{ affiliate?.code?.toUpperCase() }}</h3>
          <BillingDiscountFields v-if="discountOpen" v-model:body="discountBody" v-model:problem="discountProblem" :products="products ?? []" :current="discountOn ? coupon : null" />
          <p v-if="discountProblem" class="ad-err">{{ discountProblem }}</p>
          <div class="ad-modal-foot">
            <button type="button" class="stc-btn" :disabled="busy === 'discount'" @click="discountOpen = false">Cancelar</button>
            <button type="submit" class="stc-btn gold" :disabled="!discountBody || !!busy">{{ busy === 'discount' ? 'Guardando…' : 'Guardar descuento' }}</button>
          </div>
        </form>
      </template>
    </UModal>

    <!-- Registrar pago -->
    <UModal v-model:open="payoutOpen" :dismissible="busy !== 'payout'">
      <template #content>
        <form class="ad-modal" @submit.prevent="savePayout">
          <h3 class="ad-modal-title">Registrar pago</h3>
          <p class="ad-hint">Anota un pago que ya hiciste al afiliado por fuera (transferencia, Zelle…). No mueve dinero.</p>
          <div class="ad-modal-row">
            <label class="ad-field">
              <span class="ad-label">Importe</span>
              <span class="ad-unit">$ <input v-model="payoutAmount" class="stc-input stc-mono" inputmode="decimal" placeholder="50.00" aria-label="Importe en dólares" autofocus> USD</span>
            </label>
            <label class="ad-field">
              <span class="ad-label">Fecha del pago</span>
              <input v-model="payoutDay" type="date" class="stc-input stc-mono">
            </label>
          </div>
          <label class="ad-field">
            <span class="ad-label">Nota <small>opcional</small></span>
            <input v-model="payoutNote" class="stc-input" maxlength="500" placeholder="Zelle, comisiones de noviembre">
          </label>
          <div class="ad-modal-foot">
            <button type="button" class="stc-btn" :disabled="busy === 'payout'" @click="payoutOpen = false">Cancelar</button>
            <button type="submit" class="stc-btn gold" :disabled="!payoutCents || !payoutDay || !!busy">{{ busy === 'payout' ? 'Guardando…' : 'Registrar' }}</button>
          </div>
        </form>
      </template>
    </UModal>
  </div>
</template>

<style scoped>
.ad-page { display: flex; flex-direction: column; gap: 20px; }
.ad-back { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dim); width: max-content; }
.ad-back:hover { color: var(--gold-soft); }
.ad-title { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.ad-member { margin-top: 8px; max-width: 420px; }
.ad-head-actions { display: flex; gap: 8px; align-items: center; flex-shrink: 0; }
.ad-alert { display: flex; align-items: flex-start; gap: 12px; padding: 16px 18px; color: var(--red); border-color: var(--red-line); background: var(--red-dim); font-size: 13px; }

.ad-link { padding: 18px 20px; }
.ad-link-main { display: flex; flex-direction: column; gap: 10px; }
.ad-link-row { display: flex; gap: 10px; }
.ad-link-row .stc-input { flex: 1; min-width: 0; }
.ad-hint { font-size: 12px; color: var(--faint); line-height: 1.55; }
.ad-hint b { color: var(--red); font-weight: 600; }

.ad-filters .stc-seg { width: max-content; max-width: 100%; overflow-x: auto; }
.ad-tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 14px; }
.ad-val { font-size: 34px; line-height: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ad-foot-line { font-size: 12px; color: var(--dim); line-height: 1.4; min-height: 17px; }

.ad-two { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 14px; align-items: start; }
.ad-panel-actions { display: flex; gap: 8px; }
.ad-pad { padding: 18px 20px; display: flex; flex-direction: column; gap: 12px; }
.ad-dl { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 14px 12px; }
.ad-dl dt { font-size: 11px; color: var(--faint); }
.ad-dl dd { font-size: 13.5px; font-weight: 600; color: var(--text); margin-top: 3px; overflow-wrap: anywhere; }
.ad-warn {
  display: flex; gap: 10px; align-items: flex-start; padding: 10px 12px; font-size: 12.5px; line-height: 1.5; color: var(--dim);
  border: 1px solid var(--red-line); background: var(--red-dim); border-radius: var(--r-sm);
}
.ad-warn .iconify { color: var(--red); flex-shrink: 0; margin-top: 2px; }
.ad-rate { font-family: var(--disp); font-size: 34px; font-weight: 700; line-height: 1; color: var(--text); }
.ad-rate-form { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.ad-unit { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--dim); }
.ad-num { width: 96px; }
.ad-rates { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--faint); }
.ad-rates li { display: flex; gap: 10px; }
.ad-rates .stc-mono { color: var(--dim); min-width: 64px; }

.ad-scroll { overflow-x: auto; }
.ad-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.ad-table th {
  text-align: left; padding: 12px 20px; white-space: nowrap;
  font-size: 10px; font-weight: 600; letter-spacing: .16em; text-transform: uppercase; color: var(--faint);
  border-bottom: 1px solid var(--line);
}
.ad-table td { padding: 11px 20px; border-bottom: 1px solid var(--line); color: var(--text); vertical-align: middle; }
.ad-table tbody tr:last-child td { border-bottom: none; }
.ad-table .num { text-align: right; white-space: nowrap; }
.ad-table tr.voided td { color: var(--faint); }
.ad-table tr.voided td.stc-mono { text-decoration: line-through; }
.ad-dim { color: var(--dim); font-size: 12.5px; white-space: nowrap; }
.ad-note { max-width: 320px; overflow-wrap: anywhere; color: var(--dim); }
.ad-cust { min-width: 170px; max-width: 250px; }
.ad-sub { display: block; font-size: 11.5px; color: var(--faint); margin-top: 2px; white-space: nowrap; }
.ad-order { color: var(--text); }
.ad-order:hover { color: var(--gold-soft); }
.ad-linkbtn { font-size: 12px; color: var(--dim); background: none; border: 0; cursor: pointer; text-decoration: underline; }
.ad-linkbtn:hover:not(:disabled) { color: var(--red); }
.ad-linkbtn:disabled { opacity: .5; cursor: not-allowed; }

.ad-modal { padding: 24px; display: flex; flex-direction: column; gap: 16px; max-height: 90vh; overflow-y: auto; }
.ad-modal-title { font-family: var(--disp); font-size: 23px; font-weight: 700; letter-spacing: .015em; text-transform: uppercase; color: var(--text); overflow-wrap: anywhere; }
.ad-modal-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
@media (max-width: 480px) { .ad-modal-row { grid-template-columns: minmax(0, 1fr); } .ad-link-row { flex-direction: column; } .ad-dl { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
.ad-field { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.ad-label { font-size: 12px; font-weight: 600; color: var(--text); }
.ad-label small { font-weight: 400; color: var(--faint); margin-left: 4px; }
.ad-err { font-size: 12.5px; line-height: 1.5; color: var(--red); }
.ad-modal-foot { display: flex; justify-content: flex-end; gap: 10px; margin-top: 4px; }

@media (max-width: 640px) {
  .ad-table th, .ad-table td { padding: 10px 14px; }
  .ad-val { font-size: 28px; }
}
</style>
