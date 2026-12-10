import mongoose from 'mongoose'

const MONGODB_URI = process.env.MONGODB_URI

// Source meeting (participants are currently here but shouldn't be)
const SOURCE_ID = '69de33637059fdb4660fc34b'
// Target meeting (where they actually belong)
const TARGET_ID = '69d93cc53a79b340029dfb0f'

if (!MONGODB_URI) {
  console.error('Missing MONGODB_URI environment variable')
  process.exit(1)
}

const ZoomLogSchema = new mongoose.Schema({
  meetingId:    String,
  occurredAt:   Date,
  participants: [{ type: String }],
  name:         String,
}, { collection: 'zoomLogs' })

const DashBoardLogSchema = new mongoose.Schema({
  userId:    { type: String },
  occurredAt: Date,
  logType:   [String],
  zoomLogId: { type: mongoose.Schema.Types.ObjectId },
  count:     { type: Number, default: 1 },
})

const ZoomLog      = mongoose.model('ZoomLog',      ZoomLogSchema)
const DashBoardLog = mongoose.model('DashBoardLog', DashBoardLogSchema)

await mongoose.connect(MONGODB_URI)
console.log('Connected to MongoDB\n')

const [source, target] = await Promise.all([
  ZoomLog.findById(SOURCE_ID),
  ZoomLog.findById(TARGET_ID),
])

if (!source) { console.error(`Source meeting not found: ${SOURCE_ID}`); process.exit(1) }
if (!target) { console.error(`Target meeting not found: ${TARGET_ID}`); process.exit(1) }

console.log(`Source: "${source.name}" (${source.meetingId}) — ${source.occurredAt}`)
console.log(`        ${source.participants.length} participant(s)\n`)
console.log(`Target: "${target.name}" (${target.meetingId}) — ${target.occurredAt}`)
console.log(`        ${target.participants.length} participant(s) currently\n`)

if (source.participants.length === 0) {
  console.log('Source meeting has no participants — nothing to do.')
  await mongoose.disconnect()
  process.exit(0)
}

let participantsMoved    = 0
let participantsSkipped  = 0
let dashboardCreated     = 0
let dashboardSkipped     = 0

for (const userId of source.participants) {
  // 1. Add to target ZoomLog (skip if already there)
  if (target.participants.includes(userId)) {
    console.log(`  [participant] ${userId} — already in target, skipped`)
    participantsSkipped++
  } else {
    target.participants.push(userId)
    console.log(`  [participant] ${userId} — moved to target`)
    participantsMoved++
  }

  // 2. Create DashboardLog for the target meeting (upsert, safe to re-run)
  const existing = await DashBoardLog.findOneAndUpdate(
    { userId, zoomLogId: target._id, logType: ['zoom-register'] },
    {
      $setOnInsert: {
        userId,
        zoomLogId:  target._id,
        logType:    ['zoom-register'],
        occurredAt: target.occurredAt,
        count:      1,
      }
    },
    { upsert: true, new: false }
  )

  if (existing === null) {
    console.log(`  [dashboard]   ${userId} — log created`)
    dashboardCreated++
  } else {
    console.log(`  [dashboard]   ${userId} — log already existed, skipped`)
    dashboardSkipped++
  }
}

// 3. Save updated target participants
await target.save()

// 4. Remove participants from source ZoomLog
source.participants = []
await source.save()

// 5. Delete the source DashboardLogs since they were for the wrong meeting
const deleted = await DashBoardLog.deleteMany({
  zoomLogId: source._id,
  logType: ['zoom-register'],
})

console.log(`
── Summary ──────────────────────────────────
  Participants moved:          ${participantsMoved}
  Participants already in target (skipped): ${participantsSkipped}
  Dashboard logs created:      ${dashboardCreated}
  Dashboard logs already existed (skipped): ${dashboardSkipped}
  Source dashboard logs deleted: ${deleted.deletedCount}
─────────────────────────────────────────────`)

await mongoose.disconnect()
