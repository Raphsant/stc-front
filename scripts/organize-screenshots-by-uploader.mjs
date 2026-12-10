import mongoose from 'mongoose'
import { promises as fs } from 'node:fs'
import path from 'node:path'

// Reorganizes the screenshots already downloaded into ./bitacora-screenshots/
// (laid out as <clientDiscordId>/<file>) into ./bitacora-by-uploader/
// (laid out as <uploaderUsername>/<file>), using the bitacoras collection to
// map each S3 key (stored in `content`) to who uploaded it (`adminUsername`).

const MONGODB_URI = process.env.NUXT_MONGODB_URI || process.env.MONGODB_URI
if (!MONGODB_URI) {
  console.error('Missing NUXT_MONGODB_URI environment variable')
  process.exit(1)
}

const SRC_DIR = path.resolve('./bitacora-screenshots')
const OUT_DIR = path.resolve('./bitacora-by-uploader')

const BitacoraSchema = new mongoose.Schema({
  discordUserId: String,
  type: String,
  content: String,
  adminId: String,
  adminUsername: String,
}, { collection: 'bitacoras' })

const Bitacora = mongoose.model('Bitacora', BitacoraSchema)

// Make a username safe to use as a folder name.
function safeName(name) {
  const cleaned = String(name || '').trim().replace(/[\/\\:*?"<>|]/g, '_')
  return cleaned || '_unknown-uploader'
}

await mongoose.connect(MONGODB_URI)

const entries = await Bitacora.find({ type: 'image' }).lean()
// Map basename (the UUID filename, unique) -> uploader username.
const byFile = new Map()
for (const e of entries) {
  if (!e.content) continue
  byFile.set(path.basename(e.content), safeName(e.adminUsername))
}

await fs.rm(OUT_DIR, { recursive: true, force: true })

let copied = 0
const unknown = []
const counts = new Map()

// Walk every downloaded file regardless of its client subfolder.
const clientDirs = await fs.readdir(SRC_DIR, { withFileTypes: true })
for (const d of clientDirs) {
  if (!d.isDirectory()) continue
  const files = await fs.readdir(path.join(SRC_DIR, d.name))
  for (const file of files) {
    const uploader = byFile.get(file) || '_unknown-uploader'
    if (!byFile.has(file)) unknown.push(`${d.name}/${file}`)
    const destDir = path.join(OUT_DIR, uploader)
    await fs.mkdir(destDir, { recursive: true })
    await fs.copyFile(path.join(SRC_DIR, d.name, file), path.join(destDir, file))
    counts.set(uploader, (counts.get(uploader) || 0) + 1)
    copied++
  }
}

await mongoose.disconnect()

console.log(`\nCopied ${copied} screenshots into ${OUT_DIR}\n`)
console.log('Per uploader:')
for (const [uploader, n] of [...counts.entries()].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${n.toString().padStart(4)}  ${uploader}`)
}
if (unknown.length) {
  console.log(`\n${unknown.length} file(s) had no matching DB entry (likely deleted journal entries) -> _unknown-uploader`)
}
