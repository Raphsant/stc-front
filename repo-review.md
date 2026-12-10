# Repo review — stc-front

Date: 2026-05-26

A scan of the repo with concrete things I'd improve, grouped by category. File
references use `path:line`. Ordered loosely by impact within each section.

---

## Functionality (security & correctness first)

### The API is effectively wide-open — top priority

- `server/middleware/auth.ts:1-3` is empty (`// Auth protection disabled`). The
  only guard is `app/middleware/auth.global.ts`, which only protects **page
  navigation**. Anyone can `curl /api/discord-users`, `/api/logs`,
  `/api/meetings`, `/api/discord-users/mass-create`, `/api/auth/register`, etc.
  and get/modify data without a session. Only the journal endpoints actually
  call `getUserSession`.
  - Fix: add a real `requireUserSession(event)` check in the server middleware,
    with an allowlist for `/api/auth/login` and the bot webhook routes.
- `server/api/discord-users/mass-create.post.ts` is the worst offender — does an
  upsert with `{ $set: user }` on an unvalidated body. With no auth, anyone can
  rewrite arbitrary `DiscordUser` documents. Needs a shared HMAC/secret with
  stcbot, or to live behind a bot-only route prefix.
- `server/api/auth/register.post.ts` is unauthenticated. Anyone on the internet
  can create an admin account. Either gate it behind an env-flag bootstrap, or
  require an existing logged-in user.
- No login rate-limiting in `login.post.ts` → brute-force friendly.

### Smaller correctness things

- `console.log(payload)` in `server/api/discord-users/mass-create.post.ts:3` and
  `console.log('Transaction committed')` in `server/api/logs/meeting.post.ts:83`
  leak data into prod logs.
- `server/api/discord-users/index.get.ts:90-91` computes `lastMeeting` /
  `lastMeetingAt` from the unfiltered `$meetings`, but `meetingCount` uses the
  date-filtered array. Filtering by date should also filter `lastMeetingAt`.
- `server/api/discord-users/[id].get.ts` populates meetings then projects them
  out — wasted load.
- 8+ `//@ts-ignore` comments around mongoose calls in
  `server/api/logs/meeting.post.ts` and `server/api/meetings/[id].patch.ts`.
  Fixable with `mongoose.HydratedDocument<T>` typing.
- `vue-router` pinned at `^5.0.4` in `package.json` looks wrong — Vue 3 + Nuxt 4
  use `vue-router@^4.x`. Nuxt brings its own router so it likely still works,
  but the explicit dep is suspect.

---

## Performance

- **Server-side pagination for `/api/discord-users`.** Right now it aggregates
  the *entire* user collection on every request, runs 3 `$lookups`, and the
  client paginates 10 at a time in memory. Add `page` / `limit` / `q` and push
  the search + sort into the aggregation.
- **Dashboard quick stats over-fetches.** `app/pages/index.vue:49` does
  `useFetch('/api/meetings')` just to read `meetings.value?.length`. That pulls
  every meeting + populated participants to render a number. Add
  `/api/meetings/count` (or a stats endpoint that returns just the totals).
- **No HTTP cache headers** on any GET. `setHeader(event, 'cache-control',
  'public, max-age=30')` on slowly-changing things like bot-info / quick stats
  would help.
- **`server/api/discord-users/[id]/activity.get.ts`** runs 5 separate
  `MessageActivity.aggregate` calls in parallel. Consolidate into one `$facet`
  pipeline — one round-trip to Mongo instead of five.
- **Bot endpoint hardcoded** to `https://stc.snuuy.com/...` in three places
  (`app/pages/index.vue:24`, `app/pages/status.vue:11`,
  `app/composables/useBotStatus.ts:5`). Move to runtime config and reuse a
  single composable.
- Chart.js ships in the main dashboard bundle. `defineAsyncComponent` the
  `Line` chart and lazy-load it.

---

## Features to add

- **Audit log for admin actions.** Removing a participant or clearing a meeting
  (`server/api/meetings/[id].patch.ts`) leaves no trace. The `DashBoardLog`
  model is perfect — just add `admin-action` to the enum.
- **Real Discord avatars.** Right now every user is a `UAvatar` initial
  placeholder. The bot already has `GuildMember.displayAvatarURL()` — push it
  through mass-create and store the URL on `DiscordUser`. Huge visual upgrade
  for almost no work.
- **Journal entry edit/delete.** Currently entries are write-once forever — no
  way to fix a typo or remove a misclick.
- **CSV export** on the users + meetings + logs pages. People will ask
  eventually.
- **Membership-at-time-T view.** The handout calls this out — with `joinedAt` +
  `removedAt` you can reconstruct who was in the server on any given date.
  Useful for retros.
- **Global cmd-K palette** (Nuxt UI has `UCommandPalette`): jump-to-user,
  jump-to-meeting, run common actions.
- **The bell icon does nothing** (`app/layouts/default.vue:111`). Either wire
  it to a notifications dropdown (e.g. bot-offline alerts) or remove it.
- **Password reset / 2FA** for the admin login.
- **Role / permission tiers** on the local `User` model. Right now every admin
  can do everything.

---

## UI / UX

- **`app/pages/status.vue` uses stale Nuxt UI 3 color names** (`color="gray"`,
  `red`, `green` on lines 47, 61, 73, 132). Nuxt UI 4 uses `neutral` / `error` /
  `success`. Those badges/buttons likely render unstyled.
- **`status.vue` is half English** ("System Status", "Refresh", "Bot Offline",
  "Return to Dashboard") while the rest of the app is Spanish.
- **Loading state on `app/pages/index.vue:221-223`** shows literal `loading...`
  text instead of a skeleton like the other pages.
- **Role color map duplicated** in `app/pages/discord-users/index.vue`,
  `app/pages/discord-users/[id].vue`, and `app/pages/meetings/[id].vue`. Move
  to a composable next to `useBadgeVariant`.
- **No `aria-label`s** on icon-only buttons (logout, bell, menu open,
  pagination arrows). Easy a11y win.
- **No theme toggle on mobile.** `UColorModeButton` is in the desktop top bar
  only.
- **Dashboard quick stats** could include an "Activos / 7 días" metric that
  uses the engagement state — more useful than "Meetings Registrados" raw
  count.
- **State-dot + activity-badge + Eliminado badge** on the user row is getting
  noisy. Could collapse to a single status pill (Activo / Bajando / Inactivo /
  Dormido / Eliminado).
- **Heatmap timezone alignment** in `app/pages/discord-users/[id].vue:182` uses
  UTC days; users in PE/MX will see today's column slightly off when the local
  day rolls over.
- **Journal uploader** lacks drag-and-drop and clipboard-paste — easy upgrades
  on top of the existing flow.
- **`pageTransition` / `layoutTransition`** declared in `nuxt.config.ts:19-20`
  but there are no `page-enter-active` / `layout-enter-active` styles in
  `main.css` — the transitions don't actually animate.

---

## Suggested order of attack

1. Fix server-side auth (`server/middleware/auth.ts` + lock down mass-create
   and register).
2. Strip the `console.log`s and `@ts-ignore`s.
3. Server-paginate `/api/discord-users` and add `/api/meetings/count` so the
   dashboard stops over-fetching.
4. Wire real Discord avatars through the bot → mass-create → UI.
5. Then move on to the audit log and the cmd-K palette.
