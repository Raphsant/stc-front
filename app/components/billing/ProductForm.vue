<script setup lang="ts">
export interface ProductFormValue {
  name: string
  slug: string
  description: string
  kind: 'recurring' | 'one_time'
  tags: string[]
  grantsDiscord: boolean
  discordRoleId: string
  /** The product opens a course in stc-video (its slug there). */
  opensCourse: boolean
  videoCourseSlug: string
  /** Only used when kind is one_time. */
  event: EventFormValue
}

const form = defineModel<ProductFormValue>({ required: true })
const props = defineProps<{
  /** create: slug follows the name until edited. edit: slug is fixed (it is in public URLs). */
  mode: 'create' | 'edit'
  /** the type cannot change once the product has variants */
  kindLocked?: boolean
  disabled?: boolean
  suggestions?: string[]
  /** Active coupons, to pick the one whose price the website shows next to the list price. */
  coupons?: { id: string; code: string; name: string | null; percentOff: number | null; amountOff: number | null }[]
}>()

const couponText = (c: NonNullable<typeof props.coupons>[number]) =>
  `${c.code}${c.name ? ` · ${c.name}` : ''} (${c.percentOff != null ? `${c.percentOff}%` : `$${((c.amountOff ?? 0) / 100).toFixed(2)}`} de descuento)`

const uid = useId()
const slugTouched = ref(false)

function slugify(s: string) {
  return s
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
}

watch(() => form.value.name, (name) => {
  if (props.mode === 'create' && !slugTouched.value) form.value.slug = slugify(name)
})

/** First problem with the form, in Spanish, or null. The pages block saving on it. */
const problem = computed(() => {
  const f = form.value
  if (!f.name.trim()) return 'Escribe el nombre del producto.'
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(f.slug)) return 'El slug solo puede tener minúsculas, números y guiones.'
  if (f.grantsDiscord && !/^\d{15,21}$/.test(f.discordRoleId.trim())) return 'El ID del rol de Discord son 15 a 21 dígitos.'
  if (f.opensCourse && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(f.videoCourseSlug.trim())) return 'El slug del curso solo puede tener minúsculas, números y guiones.'
  return eventProblem(f.kind, f.event)
})
defineExpose({ problem })
</script>

<template>
  <div class="pf">
    <div class="pf-row two">
      <label class="pf-field">
        <span class="pf-label">Nombre</span>
        <input v-model="form.name" class="stc-input" maxlength="120" placeholder="Acceso grupo Delta" :disabled="disabled">
      </label>
      <label class="pf-field">
        <span class="pf-label">Slug <small>URL pública: /s/{{ form.slug || '…' }}</small></span>
        <input
          v-model="form.slug"
          class="stc-input stc-mono"
          maxlength="60"
          placeholder="delta"
          :disabled="disabled || mode === 'edit'"
          @input="slugTouched = true"
        >
      </label>
    </div>

    <label class="pf-field">
      <span class="pf-label">Descripción <small>visible en la página del producto</small></span>
      <textarea v-model="form.description" class="stc-input pf-area" rows="3" maxlength="2000" :disabled="disabled" />
    </label>

    <div class="pf-field">
      <span class="pf-label">Tipo de cobro</span>
      <div class="stc-seg pf-seg" role="radiogroup" aria-label="Tipo de cobro">
        <button
          type="button" role="radio" :aria-checked="form.kind === 'recurring'"
          :class="{ on: form.kind === 'recurring' }" :disabled="disabled || kindLocked"
          @click="form.kind = 'recurring'"
        >
          <UIcon name="i-lucide-repeat" class="w-3.5 h-3.5" /> Suscripción
        </button>
        <button
          type="button" role="radio" :aria-checked="form.kind === 'one_time'"
          :class="{ on: form.kind === 'one_time' }" :disabled="disabled || kindLocked"
          @click="form.kind = 'one_time'"
        >
          <UIcon name="i-lucide-receipt" class="w-3.5 h-3.5" /> Pago único
        </button>
      </div>
      <span class="pf-hint">
        <template v-if="kindLocked">El tipo no se puede cambiar porque el producto ya tiene variantes.</template>
        <template v-else-if="form.kind === 'recurring'">Se renueva sola. Variantes: 1, 3, 6 o 12 meses.</template>
        <template v-else>Para eventos y cursos: un solo precio, con N días de acceso o de por vida.</template>
      </span>
    </div>

    <div v-if="form.kind === 'one_time'" class="pf-field">
      <label class="pf-check">
        <input v-model="form.event.isEvent" type="checkbox" :disabled="disabled">
        <span>
          <b>Es un evento presencial</b>
          <small>Aparece en la página de eventos de la web cuando el producto está publicado.</small>
        </span>
      </label>
      <div v-if="form.event.isEvent" class="pf-event">
        <div class="pf-row two">
          <label class="pf-field">
            <span class="pf-label">Fecha</span>
            <input v-model="form.event.date" type="date" class="stc-input" :disabled="disabled">
          </label>
          <label class="pf-field">
            <span class="pf-label">Ciudad</span>
            <input v-model="form.event.city" class="stc-input" maxlength="80" placeholder="Madrid" :disabled="disabled">
          </label>
        </div>
        <label class="pf-field">
          <span class="pf-label">Ubicación</span>
          <input v-model="form.event.venue" class="stc-input" maxlength="200" placeholder="Hotel Vincci Soho · Calle del Prado, 18, Madrid" :disabled="disabled">
        </label>
        <label class="pf-field">
          <span class="pf-label">Horario</span>
          <input v-model="form.event.schedule" class="stc-input" maxlength="120" placeholder="13:30 - 22:00 h (hora de España)" :disabled="disabled">
        </label>
        <label class="pf-field">
          <span class="pf-label">Imagen <small>dirección https de la foto de la tarjeta</small></span>
          <input v-model="form.event.imageUrl" class="stc-input stc-mono" maxlength="500" placeholder="https://…" :disabled="disabled">
        </label>
        <div class="pf-row two">
          <label class="pf-field">
            <span class="pf-label">Precio con cupón <small>se muestra junto al precio general</small></span>
            <select v-model="form.event.couponId" class="stc-input" :disabled="disabled">
              <option value="">Ninguno</option>
              <option v-for="c in coupons ?? []" :key="c.id" :value="c.id">{{ couponText(c) }}</option>
              <option v-if="form.event.couponId && !(coupons ?? []).some((c) => c.id === form.event.couponId)" :value="form.event.couponId">
                Cupón actual (inactivo o no disponible)
              </option>
            </select>
          </label>
          <label v-if="form.event.couponId" class="pf-field">
            <span class="pf-label">Etiqueta de ese precio</span>
            <input v-model="form.event.couponLabel" class="stc-input" maxlength="40" placeholder="Clientes SageTrader" :disabled="disabled">
          </label>
        </div>
        <span v-if="form.event.couponId" class="pf-hint">La web muestra solo la etiqueta y el precio resultante, nunca el código.</span>
        <label class="pf-check">
          <input v-model="form.event.soldOut" type="checkbox" :disabled="disabled">
          <span>
            <b>Entradas agotadas</b>
            <small>La web muestra «Sold Out» y el checkout deja de venderlo.</small>
          </span>
        </label>
      </div>
    </div>

    <div class="pf-field">
      <label class="pf-label" :for="`${uid}-tags`">Etiquetas <small>internas, para ordenar y filtrar. No las ven los clientes</small></label>
      <BillingTagInput v-model="form.tags" :input-id="`${uid}-tags`" :suggestions="suggestions" :disabled="disabled" />
    </div>

    <div class="pf-field">
      <label class="pf-check">
        <input v-model="form.grantsDiscord" type="checkbox" :disabled="disabled">
        <span>
          <b>Da acceso a Discord</b>
          <small>
            {{ form.kind === 'recurring'
              ? 'El rol se da al pagar y se quita cuando la suscripción deja de estar pagada.'
              : 'El rol se da al pagar y se quita cuando pasan los días de acceso.' }}
          </small>
        </span>
      </label>
      <input
        v-if="form.grantsDiscord"
        v-model="form.discordRoleId"
        class="stc-input stc-mono pf-role"
        inputmode="numeric"
        maxlength="21"
        placeholder="ID del rol, p. ej. 1189234567890123456"
        aria-label="ID del rol de Discord"
        :disabled="disabled"
      >
    </div>

    <div class="pf-field">
      <label class="pf-check">
        <input v-model="form.opensCourse" type="checkbox" :disabled="disabled">
        <span>
          <b>Abre un curso en la plataforma de video</b>
          <small>
            {{ form.kind === 'recurring'
              ? 'Quien compra puede ver el curso mientras la suscripción esté pagada.'
              : 'Quien compra puede ver el curso desde el pago, durante los días de acceso o de por vida.' }}
          </small>
        </span>
      </label>
      <template v-if="form.opensCourse">
        <input
          v-model="form.videoCourseSlug"
          class="stc-input stc-mono pf-role"
          maxlength="80"
          placeholder="Slug del curso, p. ej. curso-principal"
          aria-label="Slug del curso en la plataforma de video"
          :disabled="disabled"
        >
        <span class="pf-hint pf-sub">Tiene que ser igual al slug del curso creado en la plataforma de video (Admin → Cursos).</span>
      </template>
    </div>
  </div>
</template>

<style scoped>
.pf { display: flex; flex-direction: column; gap: 18px; }
.pf-event { display: flex; flex-direction: column; gap: 14px; margin-left: 26px; padding: 14px; border: 1px dashed var(--line-2); border-radius: 10px; }
.pf-row.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
@media (max-width: 640px) { .pf-row.two { grid-template-columns: minmax(0, 1fr); } }
.pf-field { display: flex; flex-direction: column; gap: 7px; min-width: 0; }
.pf-label { font-size: 12px; font-weight: 600; color: var(--text); }
.pf-label small { font-weight: 400; color: var(--faint); margin-left: 6px; }
.pf-hint { font-size: 12px; color: var(--faint); }
.pf-area { resize: vertical; min-height: 76px; line-height: 1.5; }
.pf-seg { width: max-content; max-width: 100%; }
.pf-seg button { display: inline-flex; align-items: center; gap: 6px; }
.pf-seg button:disabled { cursor: not-allowed; opacity: .6; }
.stc-input:disabled { opacity: .7; cursor: not-allowed; }
.pf-check { display: flex; align-items: flex-start; gap: 10px; cursor: pointer; }
.pf-check input { width: 16px; height: 16px; margin-top: 2px; accent-color: var(--gold); flex-shrink: 0; }
.pf-check b { display: block; font-size: 13.5px; font-weight: 600; color: var(--text); }
.pf-check small { display: block; font-size: 12px; color: var(--dim); margin-top: 2px; }
.pf-role { max-width: 360px; margin-left: 26px; width: calc(100% - 26px); }
.pf-sub { margin-left: 26px; }
</style>
