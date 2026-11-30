<script setup lang="ts">
// Give a member their affiliate code: find them, choose the code, the
// commission and, if wanted, the discount the code gives. Only people with a
// billing account can be chosen (stc-billing searches its own customers).
// stc-billing validates everything; its message is shown as is.
useSeoMeta({ title: 'Nuevo afiliado - STC Control' })

const route = useRoute()
const { session } = useUserSession()
const canEdit = computed(() => (session.value?.user as any)?.role === 'superadmin')
const toast = useToast()

// ── Miembro ────────────────────────────────────────────────────────────────
const search = ref('')
const results = ref<any[]>([])
const searching = ref(false)
const searchError = ref('')
const member = ref<any | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined
let latest = 0

async function find(query: Record<string, string>) {
  const mine = ++latest
  searching.value = true
  searchError.value = ''
  try {
    const found = await $fetch<any[]>('/api/billing/customers', { query })
    if (mine === latest) results.value = found
    return found
  } catch (e: any) {
    if (mine === latest) searchError.value = e?.data?.message || e?.statusMessage || 'No se pudo buscar.'
    return []
  } finally {
    if (mine === latest) searching.value = false
  }
}

watch(search, (text) => {
  clearTimeout(timer)
  const q = text.trim()
  if (q.length < 2) { latest++; results.value = []; searching.value = false; return }
  timer = setTimeout(() => find({ q }), 250)
})

function choose(c: any) {
  if (c.affiliateId) return
  member.value = c
  if (!code.value.trim() && c.username) {
    const suggestion = String(c.username).toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 40)
    if (COUPON_CODE.test(suggestion)) code.value = suggestion
  }
}

// From a member's profile: /billing/affiliates/new?discordId=…
onMounted(async () => {
  const discordId = String(route.query.discordId || '')
  if (!canEdit.value || !/^\d{5,25}$/.test(discordId)) return
  const [found] = await find({ discordId })
  if (found?.affiliateId) await navigateTo(`/billing/affiliates/${found.affiliateId}`, { replace: true })
  else if (found) choose(found)
  else searchError.value = 'Ese miembro todavía no tiene cuenta de facturación: debe registrarse o comprar primero.'
})

// ── Código, comisión, descuento ────────────────────────────────────────────
const code = ref('')
const commissionText = ref('10')
const commissionBps = computed(() => percentToBps(commissionText.value))
const withDiscount = ref(false)
const discount = ref<Record<string, unknown> | null>(null)
const discountProblem = ref<string | null>(null)
const { data: products } = useFetch<any[]>('/api/billing/products', { query: { archived: '1' }, default: () => [] })

const cleanCode = computed(() => code.value.trim().toLowerCase())
const problem = computed(() => {
  if (!member.value) return 'Elige a quién se le da el código.'
  if (!COUPON_CODE.test(cleanCode.value)) return 'El código lleva de 2 a 40 letras, números, guiones o guiones bajos.'
  if (commissionBps.value == null) return 'La comisión es un porcentaje de 0 a 100, con dos decimales como máximo.'
  if (withDiscount.value && discountProblem.value) return discountProblem.value
  return null
})
const touched = computed(() => !!member.value && !!code.value.trim())

const saving = ref(false)
const serverError = ref<string | null>(null)
watch([member, code, commissionText, withDiscount, discount], () => { serverError.value = null })

async function create() {
  if (problem.value || saving.value) return
  saving.value = true
  serverError.value = null
  try {
    const result = await $fetch<any>('/api/billing/affiliates', {
      method: 'POST',
      body: {
        customerId: member.value.id,
        code: cleanCode.value,
        commissionBps: commissionBps.value,
        ...(withDiscount.value && discount.value ? { discount: discount.value } : {}),
      },
    })
    const issue = syncProblems(result.sync)
    toast.add(issue
      ? { title: 'Afiliado creado, pero su descuento no llegó a Stripe', description: `${issue}. Hasta sincronizarlo solo funciona en productos de pago único.`, color: 'warning' }
      : { title: `Afiliado ${cleanCode.value.toUpperCase()} creado`, description: 'Su enlace ya funciona.', color: 'success' })
    await navigateTo(`/billing/affiliates/${result.affiliate.id}`)
  } catch (e: any) {
    serverError.value = e?.data?.message || e?.statusMessage || e?.message || 'No se pudo crear el afiliado.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div class="an-page">
    <div class="stc-page-head">
      <div>
        <NuxtLink to="/billing/affiliates" class="an-back"><UIcon name="i-lucide-arrow-left" class="w-3.5 h-3.5" /> Afiliados</NuxtLink>
        <div class="stc-page-title">Nuevo afiliado</div>
        <div class="stc-page-sub">El código es su enlace y lo que el cliente escribe al pagar. No se puede cambiar después.</div>
      </div>
    </div>

    <section v-if="!canEdit" class="stc-panel an-lock">
      <UIcon name="i-lucide-lock" class="w-5 h-5" />
      <p>Solo un superadmin puede crear afiliados.</p>
    </section>

    <form v-else class="stc-panel an-form" @submit.prevent="create">
      <!-- Miembro -->
      <div class="an-field">
        <span class="an-label">Miembro <small>solo personas con cuenta de facturación</small></span>
        <div v-if="member" class="an-chosen">
          <div class="min-w-0">
            <span class="an-name">{{ member.username || member.fullName || 'Sin Discord' }}</span>
            <span class="an-sub">{{ member.email || member.discordId || '—' }}</span>
          </div>
          <button type="button" class="stc-btn sm" :disabled="saving" @click="member = null">Cambiar</button>
        </div>
        <template v-else>
          <div class="an-search">
            <UIcon name="i-lucide-search" class="w-4 h-4" />
            <input v-model="search" class="stc-input" placeholder="Usuario de Discord, correo, nombre o ID de Discord" autocomplete="off" autofocus aria-label="Buscar miembro">
            <UIcon v-if="searching" name="i-lucide-loader-circle" class="w-4 h-4 animate-spin" />
          </div>
          <p v-if="searchError" class="an-err">{{ searchError }}</p>
          <ul v-else-if="results.length" class="an-results">
            <li v-for="c in results" :key="c.id">
              <button type="button" class="an-result" :disabled="!!c.affiliateId" @click="choose(c)">
                <span class="min-w-0">
                  <span class="an-name">{{ c.username || c.fullName || 'Sin Discord' }}</span>
                  <span class="an-sub">{{ c.email || c.discordId || '—' }}<template v-if="c.fullName && c.username"> · {{ c.fullName }}</template></span>
                </span>
                <span v-if="c.affiliateId" class="stc-badge neutral">Ya es afiliado · {{ c.affiliateCode.toUpperCase() }}</span>
                <UIcon v-else name="i-lucide-chevron-right" class="w-4 h-4 an-chev" />
              </button>
            </li>
          </ul>
          <p v-else-if="search.trim().length >= 2 && !searching" class="an-hint">
            Nadie con cuenta de facturación coincide. Un miembro aparece aquí después de registrarse o comprar en stc-billing.
          </p>
        </template>
      </div>

      <div class="an-row">
        <label class="an-field">
          <span class="an-label">Código <small>no distingue mayúsculas</small></span>
          <input v-model="code" class="stc-input stc-mono an-code" maxlength="40" placeholder="JUAN" autocomplete="off">
          <span class="an-hint">Su enlace será <span class="stc-mono">…/?ref={{ cleanCode || 'codigo' }}</span></span>
        </label>
        <label class="an-field">
          <span class="an-label">Comisión <small>de lo que paga cada cliente</small></span>
          <span class="an-unit"><input v-model="commissionText" class="stc-input stc-mono an-num" inputmode="decimal" maxlength="6" aria-label="Comisión en porcentaje"> %</span>
          <span class="an-hint">En cada pago, renovaciones incluidas. 0 = sin comisión.</span>
        </label>
      </div>

      <label class="an-check">
        <input v-model="withDiscount" type="checkbox">
        El código da un descuento <small>(sin marcar, solo rastrea quién envió al cliente)</small>
      </label>
      <div v-if="withDiscount" class="an-discount">
        <BillingDiscountFields v-model:body="discount" v-model:problem="discountProblem" :products="products ?? []" />
      </div>

      <p v-if="serverError" class="an-err" role="alert"><UIcon name="i-lucide-triangle-alert" class="w-4 h-4" /> <span>{{ serverError }}</span></p>
      <p v-else-if="problem && touched" class="an-err"><span>{{ problem }}</span></p>

      <div class="an-foot">
        <NuxtLink to="/billing/affiliates" class="stc-btn">Cancelar</NuxtLink>
        <button type="submit" class="stc-btn gold" :disabled="saving || !!problem">{{ saving ? 'Creando…' : 'Crear afiliado' }}</button>
      </div>
    </form>
  </div>
</template>

<style scoped>
.an-page { display: flex; flex-direction: column; gap: 20px; max-width: 760px; }
.an-back { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--dim); margin-bottom: 6px; }
.an-back:hover { color: var(--gold-soft); }
.an-lock { display: flex; align-items: center; gap: 12px; padding: 18px 20px; color: var(--dim); font-size: 13.5px; }
.an-form { padding: 22px; display: flex; flex-direction: column; gap: 18px; }
.an-field { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.an-label { font-size: 12px; font-weight: 600; color: var(--text); }
.an-label small { font-weight: 400; color: var(--faint); margin-left: 4px; }
.an-row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
@media (max-width: 560px) { .an-row { grid-template-columns: minmax(0, 1fr); } }
.an-hint { font-size: 12px; color: var(--faint); line-height: 1.5; overflow-wrap: anywhere; }
.an-code { text-transform: uppercase; }
.an-code::placeholder { text-transform: none; }
.an-unit { display: inline-flex; align-items: center; gap: 8px; font-size: 13px; color: var(--dim); }
.an-num { width: 96px; }

.an-search { position: relative; display: flex; align-items: center; }
.an-search > .iconify:first-child { position: absolute; left: 11px; color: var(--faint); pointer-events: none; }
.an-search > .iconify:last-child { position: absolute; right: 11px; color: var(--dim); }
.an-search .stc-input { padding-left: 34px; padding-right: 34px; }
.an-results { list-style: none; margin: 0; padding: 0; border: 1px solid var(--line); border-radius: var(--r-sm); overflow: hidden; max-height: 320px; overflow-y: auto; }
.an-results li + li { border-top: 1px solid var(--line); }
.an-result {
  width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 10px 12px; text-align: left; background: transparent; border: 0; cursor: pointer; color: var(--text);
}
.an-result:hover:not(:disabled) { background: var(--inset); }
.an-result:disabled { cursor: not-allowed; opacity: .6; }
.an-chev { color: var(--faint); flex-shrink: 0; }
.an-name { display: block; font-size: 13.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.an-sub { display: block; font-size: 11.5px; color: var(--faint); margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.an-chosen {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 10px 12px; border: 1px solid var(--gold-ring); background: var(--gold-wash); border-radius: var(--r-sm);
}
.an-check { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--text); cursor: pointer; flex-wrap: wrap; }
.an-check small { color: var(--faint); }
.an-check input { width: 15px; height: 15px; accent-color: var(--gold); }
.an-discount { padding: 16px; border: 1px dashed var(--line-2); border-radius: var(--r-sm); }
.an-err { display: flex; gap: 8px; align-items: flex-start; font-size: 12.5px; line-height: 1.5; color: var(--red); }
.an-err .iconify { flex-shrink: 0; margin-top: 2px; }
.an-foot { display: flex; justify-content: flex-end; gap: 10px; margin-top: 4px; }
</style>
