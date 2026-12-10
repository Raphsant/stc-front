import { defineMongooseModel } from '#nuxt/mongoose'

// One staff notification per event (shared/notifications.ts has the kinds).
// Bursts are not merged here: the bell panel groups them when it reads.
export const StaffNotification = defineMongooseModel({
    name: 'StaffNotification',
    schema: {
        kind: { type: String, required: true, index: true },
        // Copied from the registry at insert, so filters and old history stay stable.
        severity: { type: String, enum: ['critical', 'warning', 'info'], required: true, index: true },
        source: { type: String, enum: ['billing', 'front'], required: true },
        // Same event sent twice (webhook redelivery, outbox retry) is stored once.
        dedupeKey: { type: String, required: true, unique: true },
        payload: { type: Object, default: {} },
        occurredAt: { type: Date, required: true, index: true },
        // Staff user ids that have read it; read state is per person.
        readBy: { type: [String], default: [] },
        // TTL: Mongo deletes the document once this date passes.
        expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    },
    options: { timestamps: true, minimize: false },
})
