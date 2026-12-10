# SOVA Content Studio

The Content Studio workspace of the SOVA hub: a private tool for producing on-brand Instagram Reels.

- **Library**: your original photos and videos. Frames are pulled from videos in the browser so Claude can see them.
- **Creative Studio**: Claude, acting as Executive Creative Director, drafts structured briefs. You edit and approve them, then send them to Higgsfield after confirming the cost.
- **Review queue**: finished videos with a pre-approval checklist. Rejection reasons are fed back to Claude.
- **Performance**: Instagram results entered by hand at 24 hours, 72 hours and 7 days, with Claude's recommendations.
- **Brand settings**: the brand profile, AI usage rules, budgets and model prices.

Stack: Next.js 16 (App Router), Supabase (Auth, Postgres with RLS, Storage), Claude API, Higgsfield API, Vercel.

Nothing posts to Instagram. Publishing stays manual.

---

## 1. Supabase

1. Create a project at supabase.com.
2. In **SQL Editor**, run `supabase/migrations/0001_init.sql`. It creates:
   - the tables, row-level security and the private `media` storage bucket;
   - the SOVA brand profile;
   - four Higgsfield models (Seedance 2.5 reference-to-video, Kling 2.5 Turbo Pro image-to-video and text-to-video, Hailuo 2.3 image-to-video).
3. In **Authentication → Providers**, keep Email on. Turn **off** "Allow new users to sign up", since there's no public registration.
4. In **Authentication → Users → Add user**, create yourself and your creator, with passwords and "Auto confirm" checked.
5. Make yourself admin in the SQL Editor:
   ```sql
   update profiles set role = 'admin' where email = 'you@sova-aromatics.ca';
   ```
   Everyone else stays `creator`. Creators can do everything except edit brand settings, model prices and confirmed costs.
6. **Storage → Settings**: raise the upload size limit if your source videos are over 50 MB. The free plan caps it at 50 MB; Pro allows more.
7. From **Project Settings → API**, copy:
   - the URL;
   - the `anon` key;
   - the `service_role` key (server only).

## 2. API keys

- **Claude**: create a key at console.anthropic.com → `ANTHROPIC_API_KEY`. `ANTHROPIC_MODEL` defaults to `claude-sonnet-5-5`.
- **Higgsfield**: at cloud.higgsfield.ai → API keys, create a key. You get an ID and a secret → `HF_API_KEY_ID` and `HF_API_KEY_SECRET`. Copy the webhook signing secret (starts `whsec_`) → `HF_WEBHOOK_SECRET`.
- **CRON_SECRET**: any long random string (for example from `openssl rand -hex 32`).

## 3. Run locally

```bash
cp .env.example .env.local   # fill in the values; never commit this file
npm install
npm run dev                  # http://localhost:3000
```

Locally, Higgsfield can't reach your webhook. Use **Refresh status** on the Creative Studio page to pull finished videos.

## 4. Deploy to Vercel

1. Push this folder to your GitHub repo, then **Import Project** in Vercel.
2. Add every variable from `.env.example` in **Settings → Environment Variables**.
   - Set `APP_URL` to your production URL, e.g. `https://studio.sova-aromatics.ca`.
   - Set `NEXT_PUBLIC_HUB_URL` to the Strategy & Growth hub link.
3. Deploy. Higgsfield then calls `APP_URL/api/webhooks/higgsfield` when each video finishes. The signature is verified, and duplicates are ignored.
4. `vercel.json` runs a daily backup check at 06:00 UTC, since Vercel's Hobby plan allows only daily crons. The webhook and the Refresh button cover the rest.
5. Long requests: drafting 20 briefs can take a couple of minutes. The routes set `maxDuration` up to 300 s, which needs Fluid Compute (on by default for new Vercel projects).

## 5. Before the first paid batch

- **Brand settings → Video models and prices**: enter each model's price from your Higgsfield console. Higgsfield's API doesn't return costs, so every figure in the app is either:
  - an **estimate** from these prices, or
  - a **confirmed** cost an admin types in from the console (on the jobs table).
- Set a monthly budget and a default batch limit.
- Endpoints and allowed durations were checked against Higgsfield's docs in December 2026. If a request is rejected, check the model page on docs.higgsfield.ai and adjust the endpoint here.

### Adding a model

Insert a row in `gen_models`:
- `kind`:
  - `reference`: sends `image_urls[]`;
  - `image`: sends one `image_url`;
  - `text`: sends the prompt only.
- `durations`: allowed second values.
- `aspect_ratios`: leave empty if the model has no aspect-ratio field.
- `supports_negative`: whether it accepts `negative_prompt`.
- `extra`: any fixed fields, e.g. `{"resolution":"1080p"}`.

## How the safeguards work

- Sending to Higgsfield requires a confirmation in the UI. The server rejects requests without it.
- The database allows **one live job per concept** (unique index), so double clicks and repeated submits can't create duplicate paid jobs. Each request also carries an Idempotency-Key.
- Failed jobs are **never retried automatically**. Regenerating is always a manual choice.
- Batch and monthly budgets are checked before sending. Models with no price need an explicit acknowledgement.
- Higgsfield deletes output files after 7 days, so finished videos are copied into your Supabase storage immediately.
- API keys live only in server environment variables. The browser uses the anon key, and row-level security limits it to signed-in team members.
- Files upload straight from the browser to Supabase Storage, never through a server function.

## Instagram and the AI label

Reels are published by hand. The review screen records the post type (Trial Reel or regular), status, URL and whether the AI label was added. Instagram requires the label on realistic AI-generated video. A read-only Instagram Insights import (no posting permission) can be added later.

## Project layout

```
app/studio/*            pages (dashboard, library, create, review, performance, brand)
app/api/concepts/*      Claude briefs (generate, regenerate)
app/api/jobs/*          Higgsfield submit, refresh, cancel
app/api/webhooks/*      Higgsfield webhook
app/api/cron/*          daily backup poll
lib/claude.ts           Claude API (structured output via tool use)
lib/higgsfield.ts       Higgsfield client, webhook verification, job completion
supabase/migrations     schema, RLS, storage, seed data
```
