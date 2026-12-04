// The "Evento presencial" part of the product form. stc-billing stores it on the
// product (services.event) and the public website builds its events page from it.

export interface EventFormValue {
  isEvent: boolean
  date: string
  city: string
  venue: string
  schedule: string
  imageUrl: string
  soldOut: boolean
  couponId: string
  couponLabel: string
}

export const emptyEventForm = (): EventFormValue => ({
  isEvent: false, date: '', city: '', venue: '', schedule: '', imageUrl: '', soldOut: false, couponId: '', couponLabel: '',
})

/** The form for a product as stc-billing returns it. */
export function eventFormOf(event: any): EventFormValue {
  if (!event) return emptyEventForm()
  return {
    isEvent: true,
    date: event.date ?? '',
    city: event.city ?? '',
    venue: event.venue ?? '',
    schedule: event.schedule ?? '',
    imageUrl: event.imageUrl ?? '',
    soldOut: !!event.soldOut,
    couponId: event.couponId ?? '',
    couponLabel: event.couponLabel ?? '',
  }
}

/** What to send to stc-billing: the event, or null when the product is not one. */
export function eventPayload(kind: string, f: EventFormValue) {
  if (kind !== 'one_time' || !f.isEvent) return null
  return {
    date: f.date,
    city: f.city.trim(),
    venue: f.venue.trim() || null,
    schedule: f.schedule.trim() || null,
    imageUrl: f.imageUrl.trim() || null,
    soldOut: f.soldOut,
    couponId: f.couponId || null,
    couponLabel: f.couponId ? f.couponLabel.trim() || null : null,
  }
}

/** First problem with the event fields, in Spanish, or null. */
export function eventProblem(kind: string, f: EventFormValue): string | null {
  if (kind !== 'one_time' || !f.isEvent) return null
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) return 'Elige la fecha del evento.'
  if (!f.city.trim()) return 'Escribe la ciudad del evento.'
  if (f.imageUrl.trim() && !/^https:\/\/\S+$/.test(f.imageUrl.trim())) return 'La imagen debe ser una dirección https.'
  return null
}
