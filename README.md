# CrowdTune

A mobile-first music-sharing web app (PWA): upload and play songs, playlists, comments, likes, private and group chats with read receipts, online status and typing, sharing songs in chats, "listen together" sessions, blocking, and offline downloads.

**Stack:** plain HTML/CSS/JS (no build step) · [Supabase](https://supabase.com) (auth, database, realtime) · Cloudflare Pages (hosting) · Cloudflare Worker + R2 (audio/cover uploads).

## Run / deploy
1. Create a Supabase project and run `supabase-setup.sql` in the SQL Editor (safe to re-run after updates).
2. Edit `CONFIG` at the top of `app.js` with your Supabase URL, publishable (anon) key and upload-worker URL.
3. Serve the folder with any static host (e.g. `python3 -m http.server`, or connect the repo to Cloudflare Pages with no build command).
4. In Supabase → Authentication → URL configuration, add your site URL.

## Notes
- The Supabase *publishable* key in `app.js` is meant to be public; access is protected by the row-level-security policies in `supabase-setup.sql`. Never commit a `service_role` key.
- Bump the cache name in `sw.js` on each release so installed apps update.
