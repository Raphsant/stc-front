# Handoff — `joinedAt` & `removedAt` on `DiscordUser`

Context for picking this up in **stc-front**. The bot side (stcbot) is done; this
doc captures what changed and what the front end may want to do with it.

## Schema changes (already mirrored in both repos)

Two new fields on `DiscordUser`:

| Field        | Type     | Default | Meaning                                                                 |
|--------------|----------|---------|-------------------------------------------------------------------------|
| `joinedAt`   | `Date`   | unset   | When the member joined the Discord guild.                               |
| `removedAt`  | `Date`   | `null`  | When the member was removed/left. `null` while they're still in guild.  |

**stcbot:** `models/DiscordUser.js`
**stc-front:** `server/models/DiscordUser.schema.ts`

Both files were edited byte-for-byte equivalent per the CLAUDE.md sync rule. No
further schema work needed on the front end unless you want to expose these
fields through API endpoints.

## Semantics

- `removedAt == null` → user is currently in the Discord server.
- `removedAt != null` → user has been removed (kicked, banned, or left voluntarily — Discord doesn't distinguish these in `guildMemberRemove`).
- `joinedAt` is the Discord join date (`GuildMember.joinedAt`), not the date the DB record was created.

## How the fields get populated

### `joinedAt`

- **Historical backfill:** `scripts/backfill-joined-at.js` (bot side) — already exists; runs `guild.members.fetch()` and writes `joinedAt` for every DB user still present in the guild.
- **Going forward:** `guildMemberAdd` listener in `index.js` writes `joinedAt` on every new join (also handles rejoins by clearing `removedAt`).

### `removedAt`

- **Historical backfill:** `scripts/backfill-removed-at.js` (bot side) — diffs DB users against current guild members and sets `removedAt: new Date()` on the missing ones.
- **Going forward:** `guildMemberRemove` listener in `index.js` sets `removedAt` accurately at the moment of departure.

## ⚠️ Important caveat about historical `removedAt`

Discord does **not** expose historical leave/kick dates. The backfill script
sets `removedAt: new Date()` for every previously-removed user, so all of those
records will cluster around whatever timestamp the script was run at.

**Implication for the front end:** filtering by `removedAt` date range is only
reliable for events captured by the live listener. Treat any `removedAt` value
clustered around the backfill run time as "unknown — discovered then." If the
UI shows leave dates, you may want to label pre-backfill ones as approximate
(e.g. dim/italic them or compare to a known cutoff date).

## Query patterns

```js
// Currently active users
DiscordUser.find({ removedAt: null })

// Removed users
DiscordUser.find({ removedAt: { $ne: null } })

// Joined in the last 30 days
const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
DiscordUser.find({ joinedAt: { $gte: cutoff } })

// Removed since the bot started tracking live (only reliable after the
// backfill date — anything older than that is the backfill timestamp).
DiscordUser.find({ removedAt: { $gte: liveTrackingStartDate } })
```

## Suggested front-end work (open-ended — not done yet)

- Surface a "left/removed" indicator on user rows in the dashboard.
- Show `joinedAt` as a tenure column.
- Possibly a filter toggle: All / Active only / Removed only.
- If aggregations like "members at time T" matter, both fields together let you reconstruct membership at any point in time (with the caveat above).

## Related files

**stcbot (already edited):**
- `models/DiscordUser.js` — schema source of truth
- `index.js` — `guildMemberAdd` / `guildMemberRemove` listeners (search for them; they're right after `messageCreate`)
- `scripts/backfill-joined-at.js`
- `scripts/backfill-removed-at.js`

**stc-front (needs your attention):**
- `server/models/DiscordUser.schema.ts` — schema mirror (already updated)
- Wherever the dashboard reads `DiscordUser` — that's where you'll want to start if exposing the new fields.
