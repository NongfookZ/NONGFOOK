# Draft review ↔ DaVinci Resolve: design (approved)

Editable original (Thai): https://claude.ai/artifact/TvtNjMGSYTYrpRdjXrCh95

## Intent
A go-between for sending draft cuts in post production. Clients comment through a link;
comments appear as markers in DaVinci Resolve Studio. Separate from Paddy. First version
is for one editor and their clients.

## Success
- Client opens the link on a phone and comments without signup or install.
- A new comment reaches the timeline within about 30 s while the panel is open.
- The marker sits on the frame the client paused on.

## Not in v1
Drawing on frames; LINE/email notifications; uploading from Resolve; multiple users or
billing; server-side transcoding.

## Failure
Marker in the wrong place, duplicate markers, or the panel touching the editor's own markers.

## Behaviour
- Owner: log in, create a job, upload Draft N (MP4 H.264), copy link; reply to and delete
  comments, close the link, delete clips. A new draft keeps the same link.
- Client: enter a name once, pause, type; click a comment to seek; see what is resolved;
  latest draft opens first. UI is Thai and works on phones.
- Panel (Workspace > Workflow Integrations): paste the connection code once, choose job and
  draft matching the open timeline, start sync. Click a comment to move the playhead, tick
  resolved, reply, copy link, remove this draft's markers.

## Marker rules
- Stored as a clip frame number, counted from the timeline start (timecode may start at 01:00:00:00).
- The export must be the whole timeline at the same frame rate; warn before adding markers if lengths differ.
- Red = open, green = resolved. Name = author; note = comment and replies.
- Each marker carries the comment id; repeated syncs never duplicate.
- Comments on the same frame share one marker.
- Deleted comment removes its marker. The editor's own markers are never touched; if one
  occupies the frame, use the next free frame.
- A ripple edit moves markers with the picture (Resolve 21.2.2). Sync leaves a placed marker where
  it is and only updates its text and colour. A new comment joins the marker already holding a
  comment from the same clip frame; otherwise it goes to its clip frame, which may be off after
  an edit (the length warning covers this).

## Structure
Cloudflare Workers (pages + API), D1 (comments), R2 (clips). Panel polls every 15 s.
Links are unguessable; anyone holding one can view until it is closed.
Resolve Studio on macOS or Windows.

## Approaches considered
Panel inside Resolve (chosen); separate desktop app (extra app to maintain); EDL download
(markers not automatic); Frame.io / Dropbox Replay (wanted their own go-between).

## Left to the builder
Product name, visual design, database schema, owner login method.
