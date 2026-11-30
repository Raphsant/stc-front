<script setup lang="ts">
// Create a coupon, or edit the limits of an existing one. A coupon's terms (code,
// how much, for how long) never change once it exists, so editing shows them
// read-only and offers a new coupon instead. Amounts are typed in dollars and
// sent as integer cents. stc-billing validates everything; its message is shown as is.
const open = defineModel<boolean>('open', { default: false })
const props = defineProps<{
  /** null = create. Otherwise the coupon whose limits are edited. */
  coupon: any | null
  /** Every product, archived ones included (an old coupon may point at one). */
  products: any[]
}>()
const emit = defineEmits<{ saved: [result: any]; createNew: [] }>()
const toast = useToast()

const editing = computed(() => !!props.coupon)

const code = ref('')
const name = ref('')
const valueKind = ref<'percent' | 'amount'>('percent')
const percentText = ref('')
const amountText = ref('')
const duration = ref<'once' | 'repeating' | 'forever'>('once')
const months = ref<number>(3)
const maxText = ref('')
const expires = ref('')
const serviceIds = ref<string[]>([])
const active = ref(true)
const saving = ref(false)
/** The last answer from stc-billing, kept on screen until the form changes. */
const serverError = ref<string | null>(null)

watch(open, (v) => {
  if (!v) return
  const c = props.coupon
  code.value = ''
  name.value = c?.name ?? ''
  valueKind.value = 'percent'
  percentText.value = ''
  amountText.value = ''
  duration.value = 'once'
  months.value = 3
  maxText.value = c?.maxRedemptions != null ? String(c.maxRedemptions) : ''
  expires.value = isoToDayInput(c?.redeemBy)
  serviceIds.value = [...(c?.serviceIds ?? [])]
  active.value = c ? !!c.active : true
  serverError.value = null
})

watch([code, name, valueKind, percentText, amountText, duration, months, maxText, expires, serviceIds, active], () => {
  serverError.value = null
}, { deep: true })

/** On sale or draft, plus anything this coupon already points at. */
const pickable = computed(() =>
  props.products.filter(p => !p.archivedAt || serviceIds.value.includes(p.id)))

function toggleProduct(id: string) {
  serviceIds.value = serviceIds.value.includes(id)
    ? serviceIds.value.filter(x => x !== id)
    : [...serviceIds.value, id]
}

const percent = computed(() => (/^\d{1,2}$/.test(percentText.value.trim()) ? Number(percentText.value) : null))
const amount = computed(() => parseMoneyInput(amountText.value))
/** '' = no limit, a positive whole number, or NaN when it is neither. */
const maxRedemptions = computed<number | null>(() => {
  const t = maxText.value.trim()
  if (!t) return null
  return /^[1-9]\d{0,8}$/.test(t) ? Number(t) : Number.NaN
})
const redeemBy = computed(() => (expires.value ? endOfDayIso(expires.value) : null))

/** First problem with the form, in Spanish, or null. */
const problem = computed(() => {
  if (!editing.value) {
    if (!COUPON_CODE.test(code.value.trim().toLowerCase())) return 'El código lleva de 2 a 40 letras, números, guiones o guiones bajos.'
    if (valueKind.value === 'percent' && !(percent.value && percent.value >= 1 && percent.value <= 99)) {
      return 'El porcentaje va de 1 a 99. Un cupón del 100 % (gratis) no está soportado.'
    }
    if (valueKind.value === 'amount' && !amount.value) return 'Escribe el importe en dólares, por ejemplo 10.00.'
    if (duration.value === 'repeating' && !(Number.isInteger(months.value) && months.value >= 1 && months.value <= 36)) {
      return 'Los meses van de 1 a 36.'
    }
  }
  if (Number.isNaN(maxRedemptions.value)) return 'El máximo de usos es un número entero mayor que 0, o vacío para no limitar.'
  if (expires.value && !redeemBy.value) return 'La fecha de vencimiento no es válida.'
  return null
})

/** Whether the person has typed enough for a problem to be worth showing. */
const touched = computed(() => editing.value || !!code.value.trim())

/** Edit: only what changed (null clears a limit). */
const changes = computed(() => {
  const c = props.coupon
  if (!c) return {}
  const out: Record<string, unknown> = {}
  if ((name.value.trim() || null) !== (c.name ?? null)) out.name = name.value.trim() || null
  if (active.value !== !!c.active) out.active = active.value
  if (!Number.isNaN(maxRedemptions.value) && maxRedemptions.value !== (c.maxRedemptions ?? null)) out.maxRedemptions = maxRedemptions.value
  if (expires.value !== isoToDayInput(c.redeemBy)) out.redeemBy = redeemBy.value
  if ([...serviceIds.value].sort().join(',') !== [...(c.serviceIds ?? [])].sort().join(',')) out.serviceIds = serviceIds.value
  return out
})
const dirty = computed(() => Object.keys(changes.value).length > 0)

async function save() {
  if (problem.value || saving.value || (editing.value && !dirty.value)) return
  saving.value = true
  serverError.value = null
  try {
    if (editing.value) {
      const result = await $fetch<any>(`/api/billing/coupons/${props.coupon.id}`, { method: 'PATCH', body: changes.value })
      toast.add({ title: 'Cupón actualizado', color: 'success' })
      emit('saved', result)
    } else {
      const body: Record<string, unknown> = {
        code: code.value.trim().toLowerCase(),
        name: name.value.trim() || null,
        duration: duration.value,
        maxRedemptions: maxRedemptions.value,
        redeemBy: redeemBy.value,
        serviceIds: serviceIds.value,
        active: active.value,
      }
      if (valueKind.value === 'percent') body.percentOff = percent.value
      else { body.amountOff = amount.value; body.currency = 'USD' }
      if (duration.value === 'repeating') body.durationMonths = months.value
      const result = await $fetch<any>('/api/billing/coupons', { method: 'POST', body })
      const issue = syncProblems(result.sync)
      toast.add(issue
        ? { title: 'Cupón guardado, pero no llegó a Stripe', description: `${issue}. Hasta sincronizarlo solo funciona en productos de pago único.`, color: 'warning' }
        : { title: 'Cupón creado', description: active.value ? 'Ya se puede usar en el checkout.' : 'Quedó apagado.', color: 'success' })
      emit('saved', result)
    }
    open.value = false
  } catch (e: any) {
    serverError.value = e?.data?.message || e?.statusMessage || e?.message || 'No se pudo guardar el cupón.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UModal v-model:open="open" :dismissible="!saving">
    <template #content>
      <form class="cm" @submit.prevent="save">
        <div class="cm-head">
          <span class="cm-glyph"><UIcon :name="editing ? 'i-lucide-sliders-horizontal' : 'i-lucide-plus'" class="w-5 h-5" /></span>
          <h3 class="cm-title">{{ editing ? `Límites · ${coupon.code.toUpperCase()}` : 'Nuevo cupón' }}</h3>
        </div>

        <!-- Terms: typed once on create, read-only afterwards. -->
        <template v-if="editing">
          <dl class="cm-terms">
            <div><dt>Código</dt><dd class="stc-mono">{{ coupon.code.toUpperCase() }}</dd></div>
            <div><dt>Descuento</dt><dd>{{ couponValue(coupon) }}</dd></div>
            <div><dt>Duración</dt><dd>{{ couponDuration(coupon) }}</dd></div>
          </dl>
          <p class="cm-note">
            El código, el descuento y la duración no se pueden cambiar: Stripe no lo permite y las órdenes pasadas deben seguir significando lo mismo.
            Para otros términos, apaga este cupón y
            <button type="button" class="cm-link" :disabled="saving" @click="emit('createNew')">crea uno nuevo</button>.
          </p>
        </template>

        <template v-else>
          <label class="cm-field">
            <span class="cm-label">Código <small>lo que escribe el cliente; no distingue mayúsculas</small></span>
            <input v-model="code" class="stc-input stc-mono cm-code" maxlength="40" placeholder="BIENVENIDA20" autocomplete="off" autofocus>
          </label>

          <div class="cm-field">
            <span class="cm-label">Descuento</span>
            <div class="cm-inline">
              <div class="stc-seg cm-seg" role="radiogroup" aria-label="Tipo de descuento">
                <button type="button" role="radio" :aria-checked="valueKind === 'percent'" :class="{ on: valueKind === 'percent' }" @click="valueKind = 'percent'">Porcentaje</button>
                <button type="button" role="radio" :aria-checked="valueKind === 'amount'" :class="{ on: valueKind === 'amount' }" @click="valueKind = 'amount'">Importe fijo</button>
              </div>
              <span v-if="valueKind === 'percent'" class="cm-unit">
                <input v-model="percentText" class="stc-input stc-mono cm-num" inputmode="numeric" maxlength="2" placeholder="20" aria-label="Porcentaje"> %
              </span>
              <span v-else class="cm-unit">
                $ <input v-model="amountText" class="stc-input stc-mono cm-money" inputmode="decimal" placeholder="10.00" aria-label="Importe en dólares"> USD
              </span>
            </div>
          </div>

          <div class="cm-field">
            <span class="cm-label">Duración <small>en una suscripción, cuántos pagos llevan el descuento</small></span>
            <div class="cm-inline">
              <div class="stc-seg cm-seg" role="radiogroup" aria-label="Duración del descuento">
                <button type="button" role="radio" :aria-checked="duration === 'once'" :class="{ on: duration === 'once' }" @click="duration = 'once'">Primer pago</button>
                <button type="button" role="radio" :aria-checked="duration === 'repeating'" :class="{ on: duration === 'repeating' }" @click="duration = 'repeating'">N meses</button>
                <button type="button" role="radio" :aria-checked="duration === 'forever'" :class="{ on: duration === 'forever' }" @click="duration = 'forever'">Siempre</button>
              </div>
              <span v-if="duration === 'repeating'" class="cm-unit">
                <input v-model.number="months" type="number" min="1" max="36" class="stc-input stc-mono cm-num" aria-label="Meses"> meses
              </span>
            </div>
            <span class="cm-hint">
              <template v-if="duration === 'once'">Solo el primer pago. En un producto de pago único es el único pago.</template>
              <template v-else-if="duration === 'repeating'">Los pagos de los primeros {{ months || 'N' }} meses; después se cobra el precio normal.</template>
              <template v-else>Todos los pagos mientras dure la suscripción.</template>
            </span>
          </div>
        </template>

        <label class="cm-field">
          <span class="cm-label">Nombre interno <small>opcional; solo lo ve el staff</small></span>
          <input v-model="name" class="stc-input" maxlength="120" placeholder="Campaña de enero">
        </label>

        <div class="cm-row">
          <label class="cm-field">
            <span class="cm-label">Máximo de usos <small>vacío = sin límite</small></span>
            <input v-model="maxText" class="stc-input stc-mono" inputmode="numeric" maxlength="9" placeholder="Sin límite">
          </label>
          <label class="cm-field">
            <span class="cm-label">Vence <small>último día válido; vacío = no vence</small></span>
            <input v-model="expires" type="date" class="stc-input stc-mono">
          </label>
        </div>
        <span v-if="editing && coupon.timesRedeemed" class="cm-hint" style="margin-top:-6px">
          Ya se usó {{ coupon.timesRedeemed }} {{ coupon.timesRedeemed === 1 ? 'vez' : 'veces' }}. Cada cliente puede usar el código una sola vez.
        </span>
        <span v-else class="cm-hint" style="margin-top:-6px">Cada cliente puede usar el código una sola vez.</span>

        <div class="cm-field">
          <span class="cm-label">Productos <small>sin elegir ninguno vale para todos</small></span>
          <div v-if="pickable.length" class="cm-products" role="group" aria-label="Productos en los que vale el cupón">
            <button
              v-for="p in pickable" :key="p.id" type="button"
              class="cm-product" :class="{ on: serviceIds.includes(p.id) }" :aria-pressed="serviceIds.includes(p.id)"
              @click="toggleProduct(p.id)"
            >
              <UIcon :name="serviceIds.includes(p.id) ? 'i-lucide-check' : 'i-lucide-plus'" class="w-3.5 h-3.5" />
              {{ p.name }}
              <small v-if="p.archivedAt">archivado</small>
            </button>
          </div>
          <span class="cm-hint">
            {{ serviceIds.length
              ? `Solo vale en ${serviceIds.length === 1 ? 'el producto elegido' : `los ${serviceIds.length} productos elegidos`}.`
              : 'Vale en todos los productos, también en los que se creen después.' }}
          </span>
        </div>

        <label class="cm-check">
          <input v-model="active" type="checkbox">
          Activo <small>(apagado, nadie puede usarlo)</small>
        </label>

        <p v-if="serverError" class="cm-err" role="alert">
          <UIcon name="i-lucide-triangle-alert" class="w-4 h-4" />
          <span>{{ serverError }}</span>
        </p>
        <p v-else-if="problem && touched" class="cm-err"><span>{{ problem }}</span></p>

        <div class="cm-foot">
          <button type="button" class="stc-btn" :disabled="saving" @click="open = false">Cancelar</button>
          <button type="submit" class="stc-btn gold" :disabled="saving || !!problem || (editing && !dirty)">
            {{ saving ? 'Guardando…' : editing ? 'Guardar cambios' : 'Crear cupón' }}
          </button>
        </div>
      </form>
    </template>
  </UModal>
</template>

<style scoped>
.cm { padding: 24px; display: flex; flex-direction: column; gap: 14px; max-height: 90vh; overflow-y: auto; }
.cm-head { display: flex; align-items: center; gap: 12px; margin-bottom: 4px; }
.cm-glyph {
  width: 38px; height: 38px; border-radius: 9px; flex-shrink: 0; display: grid; place-items: center;
  color: var(--gold); background: var(--gold-wash); border: 1px solid var(--gold-ring);
}
.cm-title { font-family: var(--disp); font-size: 23px; font-weight: 700; letter-spacing: .015em; text-transform: uppercase; color: var(--text); overflow-wrap: anywhere; }
.cm-label { font-size: 12px; font-weight: 600; color: var(--text); }
.cm-label small { font-weight: 400; color: var(--faint); margin-left: 4px; }
.cm-field { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.cm-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
@media (max-width: 480px) { .cm-row { grid-template-columns: minmax(0, 1fr); } }
.cm-code { text-transform: uppercase; }
.cm-code::placeholder { text-transform: none; }
.cm-inline { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; }
.cm-seg { width: max-content; max-width: 100%; }
.cm-unit { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--dim); }
.cm-num { width: 76px; }
.cm-money { width: 120px; }
.cm-hint { font-size: 12px; color: var(--faint); line-height: 1.5; }
.cm-products { display: flex; flex-wrap: wrap; gap: 6px; }
.cm-product {
  display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; padding: 6px 11px; cursor: pointer;
  color: var(--dim); border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--inset);
}
.cm-product:hover { color: var(--text); border-color: var(--line-2); }
.cm-product.on { color: var(--text); border-color: var(--gold-ring); background: var(--gold-wash); }
.cm-product small { color: var(--faint); }
.cm-check { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text); cursor: pointer; }
.cm-check small { color: var(--faint); }
.cm-check input { width: 15px; height: 15px; accent-color: var(--gold); }
.cm-terms {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px;
  padding: 12px 14px; border: 1px dashed var(--line-2); border-radius: var(--r-sm);
}
.cm-terms dt { font-size: 11px; color: var(--faint); }
.cm-terms dd { font-size: 13.5px; font-weight: 600; color: var(--text); margin-top: 2px; overflow-wrap: anywhere; }
.cm-note { font-size: 12px; color: var(--faint); line-height: 1.5; margin-top: -4px; }
.cm-link { color: var(--gold-soft); text-decoration: underline; cursor: pointer; background: none; border: 0; padding: 0; font: inherit; }
.cm-err { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; line-height: 1.5; color: var(--red); }
.cm-err .iconify { flex-shrink: 0; margin-top: 2px; }
.cm-foot { display: flex; justify-content: flex-end; gap: 10px; margin-top: 8px; }
</style>
