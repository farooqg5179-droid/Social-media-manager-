# Social account OAuth setup

The app uses one Supabase Edge Function named `social-oauth` for Meta (Facebook Pages + linked Instagram professional accounts) and TikTok OAuth. Provider access tokens are encrypted with AES-256-GCM before they are stored in the database. Do not put provider secrets or tokens in Vite/Vercel browser environment variables.

## Callback URL

Register this exact callback URL in both provider developer consoles:

`https://ekvzjlpwcsrzsfalcbwm.supabase.co/functions/v1/social-oauth`

Use the same URL as `META_REDIRECT_URI` and `TIKTOK_REDIRECT_URI`.

## Supabase Edge Function secrets

In Supabase Dashboard → Edge Functions → Secrets, add:

- `APP_ORIGIN` = `https://social-media-manager-farooq-shahzad.vercel.app`
- `META_APP_ID` = Meta App ID
- `META_APP_SECRET` = Meta App Secret
- `META_REDIRECT_URI` = callback URL above
- `META_GRAPH_VERSION` = current Graph API version enabled for your Meta app (for example `v23.0`)
- `TIKTOK_CLIENT_KEY` = TikTok app Client Key
- `TIKTOK_CLIENT_SECRET` = TikTok app Client Secret
- `TIKTOK_REDIRECT_URI` = callback URL above
- `SOCIAL_TOKEN_ENCRYPTION_KEY` = a newly generated 32-byte key encoded as 64 hexadecimal characters

Supabase provides `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` to Edge Functions automatically. Never expose the service-role key.

## Meta developer app

Create a Meta app at https://developers.facebook.com/ and add Facebook Login plus the Instagram Graph API / Instagram API product needed for Facebook Login. Configure the callback URL above under Valid OAuth Redirect URIs. Request these permissions:

- `pages_show_list`
- `pages_read_engagement`
- `pages_manage_posts`
- `instagram_basic`
- `instagram_content_publish`
- `instagram_manage_insights`

For Instagram via this flow, the Instagram account must be Professional (Business or Creator) and linked to a Facebook Page the user can manage. Meta App Review / Advanced Access may be required for other users beyond app roles and testing.

## TikTok developer app

Create an app at https://developers.tiktok.com/, add Login Kit and Content Posting API, set the callback URL above, and request:

- `user.info.basic`
- `user.info.profile`
- `user.info.stats`
- `video.publish`
- `video.upload`

TikTok must approve the requested scopes and Direct Post product. Until the app passes TikTok's audit, direct posts may be restricted to private visibility. TikTok also requires a creator-info check and user-visible privacy choices before publishing.

## Current scope

OAuth connection is implemented. This version saves encrypted provider tokens and imports Facebook Pages, linked Instagram professional accounts, and TikTok profile identity. Actual media publishing, token refresh jobs, and analytics sync are separate next steps and must be completed before the UI should claim a post was published or show live metrics.
