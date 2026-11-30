<script setup lang="ts">
// The discount an affiliate's code gives: how much, for how long, and its limits.
// The same fields as a coupon without its code (the code is the affiliate's).
// `body` is what stc-billing takes, or null while something is wrong; `problem`
// says what, in Spanish. Amounts are typed in dollars and sent as integer cents.
const body = defineModel<Record<string, unknown> | null>('body', { default: null })
const problem = defineModel<string | null>('problem', { default: null })
const props = defineProps<{
  /** Every product, archived ones included. */
  products: any[]
  /** The discount the code has now, to start from. */
  current?: any | null
}>()

const valueKind = ref<'percent' | 'amount'>('percent')
const percentText = ref('')
const amountText = ref('')
const duration = ref<'once' | 'repeating' | 'forever'>('once')
const months = ref<number>(3)
const maxText = ref('')
const expires = ref('')
const serviceIds = ref<string[]>([])

function load(c: any | null | undefined) {
  valueKind.value = c?.amountOff != null ? 'amount' : 'percent'
  percentText.value = c?.percentOff != null ? String(c.percentOff) : ''
  amountText.value = c?.amountOff != null ? centsToInput(c.amountOff) : ''
  duration.value = c?.duration ?? 'once'
  months.value = c?.durationMonths ?? 3
  maxText.value = c?.maxRedemptions != null ? String(c.maxRedemptions) : ''
  expires.value = isoToDayInput(c?.redeemBy)
  serviceIds.value = [...(c?.serviceIds ?? [])]
}
watch(() => props.current, load, { immediate: true })

const pickable = computed(() => props.products.filter(p => !p.archivedAt || serviceIds.value.includes(p.id)))
function toggleProduct(id: string) {
  serviceIds.value = serviceIds.value.includes(id) ? serviceIds.value.filter(x => x !== id) : [...serviceIds.value, id]
}

const percent = computed(() => (/^\d{1,2}$/.test(percentText.value.trim()) ? Number(percentText.value) : null))
const amount = computed(() => parseMoneyInput(amountText.value))
const maxRedemptions = computed<number | null>(() => {
  const t = maxText.value.trim()
  if (!t) return null
  return /^[1-9]\d{0,8}$/.test(t) ? Number(t) : Number.NaN
})
const redeemBy = computed(() => (expires.value ? endOfDayIso(expires.value) : null))

const found = computed(() => {
  if (valueKind.value === 'percent' && !(percent.value && percent.value >= 1 && percent.value <= 99)) {
    return 'El porcentaje va de 1 a 99. Un descuento del 100 % (gratis) no está soportado.'
  }
  if (valueKind.value === 'amount' && !amount.value) return 'Escribe el importe en dólares, por ejemplo 10.00.'
  if (duration.value === 'repeating' && !(Number.isInteger(months.value) && months.value >= 1 && months.value <= 36)) return 'Los meses van de 1 a 36.'
  if (Number.isNaN(maxRedemptions.value)) return 'El máximo de usos es un número entero mayor que 0, o vacío para no limitar.'
  if (expires.value && !redeemBy.value) return 'La fecha de vencimiento no es válida.'
  return null
})

watchEffect(() => {
  problem.value = found.value
  if (found.value) { body.value = null; return }
  const out: Record<string, unknown> = {
    duration: duration.value,
    maxRedemptions: maxRedemptions.value,
    redeemBy: redeemBy.value,
    serviceIds: [...serviceIds.value],
  }
  if (valueKind.value === 'percent') out.percentOff = percent.value
  else { out.amountOff = amount.value; out.currency = 'USD' }
  if (duration.value === 'repeating') out.durationMonths = months.value
  body.value = out
})
</script>

<template>
  <div class="df">
    <div class="df-field">
      <span class="df-label">Descuento</span>
      <div class="df-inline">
        <div class="stc-seg df-seg" role="radiogroup" aria-label="Tipo de descuento">
          <button type="button" role="radio" :aria-checked="valueKind === 'percent'" :class="{ on: valueKind === 'percent' }" @click="valueKind = 'percent'">Porcentaje</button>
          <button type="button" role="radio" :aria-checked="valueKind === 'amount'" :class="{ on: valueKind === 'amount' }" @click="valueKind = 'amount'">Importe fijo</button>
        </div>
        <span v-if="valueKind === 'percent'" class="df-unit">
          <input v-model="percentText" class="stc-input stc-mono df-num" inputmode="numeric" maxlength="2" placeholder="20" aria-label="Porcentaje"> %
        </span>
        <span v-else class="df-unit">
          $ <input v-model="amountText" class="stc-input stc-mono df-money" inputmode="decimal" placeholder="10.00" aria-label="Importe en dólares"> USD
        </span>
      </div>
    </div>

    <div class="df-field">
      <span class="df-label">Duración <small>en una suscripción, cuántos pagos llevan el descuento</small></span>
      <div class="df-inline">
        <div class="stc-seg df-seg" role="radiogroup" aria-label="Duración del descuento">
          <button type="button" role="radio" :aria-checked="duration === 'once'" :class="{ on: duration === 'once' }" @click="duration = 'once'">Primer pago</button>
          <button type="button" role="radio" :aria-checked="duration === 'repeating'" :class="{ on: duration === 'repeating' }" @click="duration = 'repeating'">N meses</button>
          <button type="button" role="radio" :aria-checked="duration === 'forever'" :class="{ on: duration === 'forever' }" @click="duration = 'forever'">Siempre</button>
        </div>
        <span v-if="duration === 'repeating'" class="df-unit">
          <input v-model.number="months" type="number" min="1" max="36" class="stc-input stc-mono df-num" aria-label="Meses"> meses
        </span>
      </div>
    </div>

    <div class="df-row">
      <label class="df-field">
        <span class="df-label">Máximo de usos <small>vacío = sin límite</small></span>
        <input v-model="maxText" class="stc-input stc-mono" inputmode="numeric" maxlength="9" placeholder="Sin límite">
      </label>
      <label class="df-field">
        <span class="df-label">Vence <small>último día válido; vacío = no vence</small></span>
        <input v-model="expires" type="date" class="stc-input stc-mono">
      </label>
    </div>

    <div class="df-field">
      <span class="df-label">Productos <small>sin elegir ninguno vale para todos</small></span>
      <div v-if="pickable.length" class="df-products" role="group" aria-label="Productos en los que vale el descuento">
        <button
          v-for="p in pickable" :key="p.id" type="button"
          class="df-product" :class="{ on: serviceIds.includes(p.id) }" :aria-pressed="serviceIds.includes(p.id)"
          @click="toggleProduct(p.id)"
        >
          <UIcon :name="serviceIds.includes(p.id) ? 'i-lucide-check' : 'i-lucide-plus'" class="w-3.5 h-3.5" />
          {{ p.name }}
          <small v-if="p.archivedAt">archivado</small>
        </button>
      </div>
      <span class="df-hint">Cada cliente puede usar el código con descuento una sola vez.</span>
    </div>
  </div>
</template>

<style scoped>
.df { display: flex; flex-direction: column; gap: 14px; }
.df-field { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.df-label { font-size: 12px; font-weight: 600; color: var(--text); }
.df-label small { font-weight: 400; color: var(--faint); margin-left: 4px; }
.df-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
@media (max-width: 480px) { .df-row { grid-template-columns: minmax(0, 1fr); } }
.df-inline { display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; }
.df-seg { width: max-content; max-width: 100%; }
.df-unit { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--dim); }
.df-num { width: 76px; }
.df-money { width: 120px; }
.df-hint { font-size: 12px; color: var(--faint); line-height: 1.5; }
.df-products { display: flex; flex-wrap: wrap; gap: 6px; }
.df-product {
  display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; padding: 6px 11px; cursor: pointer;
  color: var(--dim); border: 1px solid var(--line); border-radius: var(--r-sm); background: var(--inset);
}
.df-product:hover { color: var(--text); border-color: var(--line-2); }
.df-product.on { color: var(--text); border-color: var(--gold-ring); background: var(--gold-wash); }
.df-product small { color: var(--faint); }
</style>
