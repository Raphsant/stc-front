import mongoose from 'mongoose'

const MONGODB_URI = process.env.MONGODB_URI
const MEETING_OBJECT_ID = '69de415c7059fdb4660fc4e9'

if (!MONGODB_URI) {
  console.error('Missing MONGODB_URI environment variable')
  process.exit(1)
}

// Minimal schema definitions — mirror the real models
const ZoomLogSchema = new mongoose.Schema({
  meetingId:    String,
  occurredAt:   Date,
  participants: [{ type: String }],
  name:         String,
}, { collection: 'zoomLogs' })

const DashBoardLogSchema = new mongoose.Schema({
  userId:     { type: String, ref: 'DiscordUser' },
  occurredAt: Date,
  logType:    [String],
  zoomLogId:  { type: mongoose.Schema.Types.ObjectId, ref: 'ZoomLog' },
  count:      { type: Number, default: 1 },
})

const ZoomLog      = mongoose.model('ZoomLog',      ZoomLogSchema)
const DashBoardLog = mongoose.model('DashBoardLog', DashBoardLogSchema)

await mongoose.connect(MONGODB_URI)
console.log('Connected to MongoDB')

const meeting = await ZoomLog.findById(MEETING_OBJECT_ID)

if (!meeting) {
  console.error(`No ZoomLog found with _id: ${MEETING_OBJECT_ID}`)
  await mongoose.disconnect()
  process.exit(1)
}

console.log(`Found meeting: "${meeting.name}" (${meeting.meetingId}) — ${meeting.occurredAt}`)
console.log(`Participants: ${meeting.participants.length}`)

if (meeting.participants.length === 0) {
  console.log('No participants on this meeting — nothing to do.')
  await mongoose.disconnect()
  process.exit(0)
}

let created = 0
let skipped = 0

for (const userId of meeting.participants) {
  const result = await DashBoardLog.findOneAndUpdate(
    { userId, zoomLogId: meeting._id, logType: ['zoom-register'] },
    {
      $setOnInsert: {
        userId,
        zoomLogId:  meeting._id,
        logType:    ['zoom-register'],
        occurredAt: meeting.occurredAt,
        count:      1,
      }
    },
    { upsert: true, new: false }
  )

  if (result === null) {
    console.log(`  Created log for user: ${userId}`)
    created++
  } else {
    console.log(`  Already exists for user: ${userId} — skipped`)
    skipped++
  }
}

console.log(`\nDone. Created: ${created} | Skipped (already existed): ${skipped}`)
await mongoose.disconnect()
