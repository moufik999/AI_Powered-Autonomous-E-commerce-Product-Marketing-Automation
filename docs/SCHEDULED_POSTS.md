# Scheduled posts: how they get published

The backend runs on Vercel (serverless), so there is no always-on process that can run
`node-cron` or a `setInterval` loop. Scheduled posts therefore use two paths:

1. **Facebook's own scheduler (default, most posts).** When a post is scheduled between
   10 minutes and 29 days ahead and its photocard has a public URL (Cloudinary), it is sent to
   Facebook with `published=false` + `scheduled_publish_time`. Facebook publishes it on time even
   if our backend is asleep. Editing or cancelling deletes that Facebook object and re-creates it.
   Turn this off with `FB_NATIVE_SCHEDULING=false`.
2. **Our own scheduler (everything else).** Posts saved with `scheduleMode: 'server'` are published by
   `scheduledPostService.processDuePosts()`, which picks posts with `status: 'scheduled'` and
   `scheduledAt <= now`, publishes them to the chosen Page and sets `status: 'published'`.
   It runs from:
   - `GET /api/cron/publish-scheduled` with header `Authorization: Bearer <CRON_SECRET>`
   - a per-minute worker in `server.js` when the backend runs as a normal Node server (local dev, Render, VPS)
   - a catch-up run each time a user opens their Scheduled Posts list

## Setup on Vercel

1. Add `CRON_SECRET` (any long random string) to the backend project's environment variables.
2. `vercel.json` registers a **daily** Vercel Cron, because the Hobby plan only allows daily crons.
   - On Vercel **Pro**, change the schedule to `* * * * *` for minute-level publishing.
   - On **Hobby**, point a free external cron (for example cron-job.org) at
     `https://<backend>/api/cron/publish-scheduled` every minute with the header
     `Authorization: Bearer <CRON_SECRET>`.

Page Access Tokens are not copied into scheduled posts. They stay encrypted on the user record and are
decrypted at publish time, which also re-checks that the Page still belongs to that user.
