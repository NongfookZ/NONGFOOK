# Draft Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Clients comment on a draft cut through a link, and the comments appear as markers in DaVinci Resolve Studio.

**Architecture:** One Cloudflare Worker serves a JSON API and static Thai pages, with D1 for data and R2 for clips. A Resolve Workflow Integration (Electron) panel polls the API and applies a pure, unit-tested marker diff to the current timeline.

**Tech Stack:** JavaScript (ES modules), Cloudflare Workers, D1, R2 multipart, plain HTML/CSS/JS, Vitest with `@cloudflare/vitest-pool-workers`, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-27-draft-review-design.md`

## Global Constraints
- Everything lives in `draft-review/`; do not touch the existing site or Paddy. All paths below are relative to it.
- Uploads: MP4 (H.264) only. Upload part size 50 MiB (under the Worker request body limit).
- Resolve Studio, macOS or Windows. Panel poll interval 15 s. Marker colours `Red` (open), `Green` (resolved).
- UI copy is Thai. Comment text is rendered with `textContent`, never as HTML.
- Secrets `OWNER_PASSWORD`, `SESSION_SECRET`, `PANEL_TOKEN` are Worker secrets, never committed (the repo is public).
- fps is one of 23.976, 24, 25, 29.97, 30, 50, 59.94, 60, chosen by the owner at upload.

## Review Focus
1. A `.mov`, HEVC or ProRes file is uploaded: refused with a clear Thai message (Task 6).
2. An upload is interrupted: the unfinished draft is never shown to the client (Task 3).
3. The panel loses the network or gets an error: existing markers stay (Task 7).
4. The editor switches timeline during sync: nothing is written to the other timeline (Task 7).
5. Comments with Thai text, newlines or `<script>`: shown as written (Task 6).

---

### Task 1: Prove the Resolve behaviour (needs the editor's machine)
Tasks 2-6 do not depend on this and may go first. Tasks 7-8 do.

**Files:** Create `plugin/spike/`, `plugin/FINDINGS.md`

- [ ] **Step 1:** On the editor's machine, copy `Examples/SamplePlugin` from Resolve's developer folder (Help > Documentation > Developer) into `plugin/spike/`. Take `manifest.xml`, the preload pattern and `WorkflowIntegration.node` loading from it. Do not commit the `.node` binary.
- [ ] **Step 2:** Add a button calling `timeline.AddMarker(frameId, 'Red', 'ทดสอบ', 'บรรทัด 1\nบรรทัด 2', 1, 'dr:spike:1')`, install under `Workflow Integration Plugins/`, restart Resolve.
- [ ] **Step 3:** Record in `FINDINGS.md`, each with the observed result: Resolve version and OS; whether `frameId` 0 is the timeline start when the start timecode is 01:00:00:00; a second marker on the same frame; `GetMarkers()` returns `customData`; `SetCurrentTimecode` moves the playhead (also on a drop-frame timeline); markers after a ripple delete; whether API calls return promises.
- [ ] **Step 4:** If a result contradicts the spec's marker rules, stop and tell the editor. Otherwise commit.

### Task 2: Scaffold, schema and frame maths
**Files:** Create `package.json`, `wrangler.toml`, `vitest.config.js`, `migrations/0001_init.sql`, `shared/frames.js`, `test/frames.test.js`

**Interfaces — Produces:**
- `secondsToFrame(seconds, fps): number`, `frameToSeconds(frame, fps): number` (middle of the frame), `frameToTimecode(frame, fps, dropFrame): string`
- Tables: `jobs(id, title, share_token UNIQUE, link_open, created_at)`, `drafts(id, job_id, number, r2_key, upload_id, fps, duration_seconds, status 'uploading'|'ready', created_at)`, `comments(id, draft_id, parent_id NULL, frame, author, body, resolved, created_at)`; bindings `DB`, `CLIPS`.

- [ ] **Step 1:** Write the failing tests
```js
expect(secondsToFrame(42, 25)).toBe(1050)
expect(secondsToFrame(frameToSeconds(1001, 23.976), 23.976)).toBe(1001)
expect(frameToTimecode(90000 + 1050, 25, false)).toBe('01:00:42:00')
expect(frameToTimecode(1800, 29.97, true)).toBe('00:01:00;02')
```
- [ ] **Step 2:** `npx vitest run test/frames.test.js` → FAIL
- [ ] **Step 3:** Implement. `secondsToFrame` floors with a 0.001 frame tolerance.
- [ ] **Step 4:** Re-run → PASS. **Step 5:** Commit.

### Task 3: Auth, jobs, upload and playback API
**Files:** Create `worker/index.js`, `worker/auth.js`, `worker/jobs.js`, `worker/uploads.js`, `worker/video.js`, `test/api.test.js`

**Interfaces — Produces:**
- `POST /api/login {password}` → signed HttpOnly cookie. Owner routes accept the cookie or `Authorization: Bearer <PANEL_TOKEN>`.
- `GET|POST /api/jobs`, `PATCH /api/jobs/:id {linkOpen}`; job JSON `{id,title,shareToken,linkOpen,drafts:[{id,number,fps,durationSeconds,status}]}`
- `POST /api/jobs/:id/drafts {fps,durationSeconds}` → `{draftId,partSize}`; `PUT /api/drafts/:id/parts/:n` → `{partNumber,etag}`; `POST /api/drafts/:id/complete {parts}`; `DELETE /api/drafts/:id` (also deletes the R2 object and comments)
- `GET /api/r/:token` → `{title,drafts}` (ready only, newest first); `GET /api/r/:token/drafts/:id/video` with `Range` support
- `GET /api/panel-token` (cookie only) → `{token}`, the connection code shown on the owner page
- `share_token`: 128 random bits, base64url.

- [ ] **Step 1:** Write failing tests: `owner routes reject a missing or wrong token (401)`; `second draft is number 2 and the share token is unchanged`; `uploading draft is absent from /api/r/:token`; `range request returns 206 with Content-Range`; `closed link returns 404 for page data and video`; `another job's draft id under this token returns 404`.
- [ ] **Step 2:** `npx vitest run test/api.test.js` → FAIL
- [ ] **Step 3:** Implement with R2 `createMultipartUpload` / `resumeMultipartUpload` through the binding.
- [ ] **Step 4:** PASS. **Step 5:** Commit.

### Task 4: Comments API
**Files:** Create `worker/comments.js`, `test/comments.test.js`; modify `worker/index.js`

**Interfaces — Produces:**
- Comment JSON `{id,parentId,frame,author,body,resolved,createdAt}`
- Client: `GET|POST /api/r/:token/drafts/:id/comments {frame,author,body}`
- Owner/panel: `GET|POST /api/drafts/:id/comments` (`parentId` for replies), `PATCH /api/comments/:id {resolved}`, `DELETE /api/comments/:id` (removes replies too)

- [ ] **Step 1:** Write failing tests: `client comment round-trips Thai text and newlines unchanged`; `negative or past-the-end frame is rejected (400)`; `empty body, or over 2000 characters, is rejected`; `reply inherits the parent's frame`; `client cannot patch or delete`; `deleting a comment removes its replies`.
- [ ] **Step 2:** `npx vitest run test/comments.test.js` → FAIL. **Step 3:** Implement. **Step 4:** PASS. **Step 5:** Commit.

### Task 5: Owner page
**Files:** Create `public/admin.html`, `public/admin.js`, `public/style.css`, `public/upload.js`, `test/upload.test.js`

**Interfaces — Consumes:** Task 3 routes. **Produces:** `splitParts(sizeBytes, partSize): {start,end}[]`

- [ ] **Step 1:** Write failing tests: `splitParts(120 MiB, 50 MiB)` gives 3 parts ending at the file size; a failed part is retried 3 times and `complete` is not called if it still fails.
- [ ] **Step 2:** FAIL. **Step 3:** Implement the page: login, job list, create job, upload with fps choice and progress, copy link, close link, delete clip, show the panel connection code, comments with reply and delete.
- [ ] **Step 4:** PASS, then `npx wrangler dev` and upload a real MP4 in the browser. **Step 5:** Commit.

### Task 6: Client review page
**Files:** Create `public/review.html`, `public/review.js`, `public/render.js`, `public/check-file.js`, `test/review.test.js`; modify `public/admin.js`

**Interfaces — Consumes:** Task 2 frame functions, Task 4 routes. **Produces:** `checkFile(name, type, canPlay): string|null` (Thai error), `commentNode(document, comment)`

- [ ] **Step 1:** Write failing tests: `.mov` and `video/quicktime` return an error; an MP4 the browser cannot decode returns an error; `commentNode` with body `<script>x</script>` has that exact `textContent` and no `script` element.
- [ ] **Step 2:** FAIL. **Step 3:** Implement: `/r/:token`, name saved in `localStorage`, pause and comment, click to seek, draft picker (latest first), resolved state, refresh every 15 s. Use `checkFile` before upload in `admin.js`.
- [ ] **Step 4:** PASS; then Playwright at 390 px wide: comment at a paused time and see it listed with that time. **Step 5:** Commit.

### Task 7: Marker sync logic
**Files:** Create `plugin/lib/plan.js`, `plugin/lib/sync.js`, `plugin/test/sync.test.js`

**Interfaces — Produces:**
- `planMarkers(comments, existing, draftId): {remove: number[], add: {frame,color,name,note,duration:1,customData}[]}`; `existing` is the `GetMarkers()` object; `customData` is `dr:<draftId>:<rootId>,<rootId>`
- `syncOnce({fetchComments, timeline, getCurrentTimelineId, boundTimelineId, draftId}): Promise<{status:'ok'|'offline'|'wrong-timeline', added, removed}>`
- `checkMatch({durationSeconds,fps}, {startFrame,endFrame,fps}): string|null` (tolerance 2 frames)

- [ ] **Step 1:** Write failing tests with `node:test`
```js
test('second run with the same comments changes nothing')
test('two comments on frame 10 make one marker holding both')
test('editor marker on frame 10 is kept and ours goes to frame 11')
test('resolved comment becomes Green; deleted comment removes its marker')
test('markers without this draft prefix are never removed')
test('failed fetch returns offline and calls neither add nor delete')
test('changed timeline id returns wrong-timeline and writes nothing')
test('length or fps mismatch returns a Thai warning')
```
A grouped marker is Green only when every root in it is resolved.
- [ ] **Step 2:** `node --test plugin/test` → FAIL. **Step 3:** Implement, adjusted to `FINDINGS.md`. Re-check the timeline id before every write. **Step 4:** PASS. **Step 5:** Commit.

### Task 8: Panel
**Files:** Create `plugin/manifest.xml`, `plugin/main.js`, `plugin/preload.js`, `plugin/index.html`, `plugin/renderer.js`, `plugin/lib/api.js`, `plugin/install.md`

**Interfaces — Consumes:** Task 7, Task 4 routes, `frameToTimecode`. **Produces:** `createApi({baseUrl, token})` with `jobs()`, `comments(draftId)`, `resolve(id, bool)`, `reply(draftId, parentId, body)`; non-2xx or network failure rejects.

- [ ] **Step 1:** Build from the spike. HTTP runs in the main process (no CORS); server address and connection code are kept in the app's `userData`.
- [ ] **Step 2:** UI per the spec: job and draft pickers, start sync, comment list, click to seek, tick resolved, reply, copy link, remove this draft's markers. Show `checkMatch`'s warning and require confirmation before the first write.
- [ ] **Step 3:** On the editor's machine verify: comment on a phone → marker within 30 s on the right frame; tick → green and visible to the client; disconnect the network → markers stay; switch timeline → sync pauses.
- [ ] **Step 4:** Commit.

### Task 9: Deploy and trial
**Files:** Create `README.md` (Thai setup steps)

- [ ] **Step 1:** With the owner's approval and their Cloudflare account: create D1 and R2, apply the migration, set the three secrets, `npx wrangler deploy`.
- [ ] **Step 2:** Run one real job end to end; record problems.
- [ ] **Step 3:** Commit.
