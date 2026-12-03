# Multi-user Facebook Login & Page Posting

Each user can sign in with Facebook (or connect Facebook to an email/password account),
pick one of the Facebook Pages they manage, and every AI caption + photocard they publish
goes to **their** selected Page. Email/password login and register are still available and
work as before.

## How the flow works

```
"Continue with Facebook"
  → GET  /api/auth/facebook/url?returnTo=<app>/oauth-callback      (frontend gets dialog URL)
  → https://www.facebook.com/<ver>/dialog/oauth?...&state=<signed>  (user approves)
  → GET  /api/auth/facebook/callback?code&state                    (backend)
        code → short-lived token → long-lived user token (~60 days)
        GET /me              → name, avatar, Facebook user id
        GET /me/accounts     → all Pages + Page Access Tokens
        tokens encrypted (AES-256-GCM) and saved on the user
  → 302 <app>/oauth-callback?oauth_code=<one-time, 2 min>
  → POST /api/auth/oauth/exchange { code }  → JWT session + profile + pages
  → /dashboard
```

The access tokens never reach the browser. The one-time `oauth_code` can be used only once.

### API (all need `Authorization: Bearer <jwt>`)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/auth/me` | Profile (name, avatar, facebookId) + pages + selected page |
| GET | `/api/auth/facebook/url?mode=link` | Connect Facebook to the logged-in account |
| GET | `/api/facebook/pages` | List the user's Pages (no tokens) |
| POST | `/api/facebook/pages/refresh` | Re-fetch Pages from `/me/accounts` |
| PUT | `/api/facebook/pages/selected` | `{ pageId }` choose the publishing Page |
| DELETE | `/api/facebook/connection` | Remove stored tokens/pages |
| POST | `/api/facebook/pages/:pageId/subscribe` | (Re)subscribe a Page to webhooks |
| GET/PUT | `/api/facebook/auto-reply-rules?pageId=` | Per-Page auto reply toggles + texts (default: selected Page) |
| POST | `/api/facebook/test-webhook` | Preview the replies for a Page (nothing is sent) |
| POST | `/api/facebook/publish`, `/api/ai/publish` | Publish to the user's selected Page |

`/api/posts/*` (history, count, insights) is now scoped to the logged-in user.

## Environment variables (backend)

| Variable | Required | Notes |
| --- | --- | --- |
| `FB_APP_ID`, `FB_APP_SECRET` | yes | Meta app → Settings → Basic |
| `FB_CALLBACK_URL` | yes in production | e.g. `https://<backend-domain>/api/auth/facebook/callback`. Must exactly match a Valid OAuth Redirect URI |
| `CLIENT_URL` | yes | Frontend origin, e.g. `https://ai-powered-autonomous-client.vercel.app` (also used for the allow-list) |
| `TOKEN_ENCRYPTION_KEY` | strongly recommended | 64 hex chars. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. If missing, a key is derived from `JWT_SECRET` |
| `JWT_SECRET` | yes | Long random string |
| `FB_GRAPH_API_VERSION` | no | Default `v23.0`. Use a version Meta still supports |
| `FB_OAUTH_SCOPES` | no | Default `public_profile,pages_show_list,pages_manage_posts,pages_read_engagement,pages_manage_metadata,pages_manage_engagement,pages_messaging,read_insights` |
| `FB_VERIFY_TOKEN` | yes for webhooks | Any random string. Paste the same value as the Verify Token in Meta → Webhooks |
| `FB_LOGIN_CONFIG_ID` | no | Only for "Facebook Login for Business" configurations |
| `ALLOW_GLOBAL_PAGE_FALLBACK` | no | `true` re-enables the old single-page `FB_PAGE_ID`/`FB_PAGE_ACCESS_TOKEN` mode for users without a selected Page. Default `false` |

Frontend: `VITE_API_URL=https://<backend-domain>/api`.

Never commit `.env` files. Set these in Vercel → Project → Settings → Environment Variables.

## Meta (Facebook) app setup

1. developers.facebook.com → **My Apps → Create App** → use case **"Authenticate and request data from users with Facebook Login"** (type *Business* works best for Pages permissions).
2. Add the **Facebook Login** product → **Settings**:
   - Client OAuth login: **On**, Web OAuth login: **On**, Enforce HTTPS: **On**
   - **Valid OAuth Redirect URIs**: add the exact value of `FB_CALLBACK_URL`
     (one per environment, e.g. `http://localhost:5000/api/auth/facebook/callback` and the production URL).
3. **Settings → Basic**: set App Domains (frontend + backend domains), Privacy Policy URL,
   Terms URL, a User Data Deletion URL or instructions, category and icon.
4. **App Roles → Roles**: while the app is in *Development* mode only people listed here
   (Administrators/Developers/Testers) can log in and grant Page permissions. Add your team
   and test accounts here first.
5. **Permissions** used: `public_profile`, `pages_show_list`, `pages_manage_posts`,
   `pages_read_engagement`. `email` is not requested by default because Facebook rejects it
   ("Invalid Scopes: email") unless the app's use case has the email permission added. To use
   real emails, add `email` under **Use cases → Authentication → Permissions**, then set
   `FB_OAUTH_SCOPES=public_profile,email,pages_show_list,pages_manage_posts,pages_read_engagement`.
   Without it, Facebook users get an internal placeholder email. If a user's Pages are owned through a Business Manager and
   `/me/accounts` comes back empty, also add `business_management` via `FB_OAUTH_SCOPES`.

## Comment → Inbox automation and Messenger welcome (webhooks)

Every connected Page gets its own settings (stored in `AutoReplyRule`, one document per Page),
edited on the Dashboard under **Auto Reply & Auto Message**:

- **Comment auto reply**: public reply under each new comment (`POST /{comment-id}/comments`).
- **Comment to inbox**: private Messenger message to the commenter
  (`POST /{page-id}/messages` with `recipient.comment_id`). Facebook allows one per comment, within 7 days.
- **Welcome message**: sent on the **Get Started** button or the first message from a person (once per person).
- **Inbox auto reply** (optional, off by default): replies to later Messenger messages.

`{name}` in comment texts is replaced with the commenter's name. The Page's own comments and message
echoes are ignored, and each event is processed once even if Meta retries it.

When a user connects Facebook (or clicks Refresh Pages / Subscribe now), the backend calls
`POST /{page-id}/subscribed_apps` with `feed,messages,messaging_postbacks` using that Page's token and
sets the Get Started button via `/me/messenger_profile`. The result is shown on the Dashboard.

### One-time Meta app setup for webhooks

1. Meta app → **Add product → Webhooks** (and **Messenger**).
2. Webhooks → object **Page** → **Subscribe to this object**:
   - Callback URL: `https://<backend-domain>/webhook`
   - Verify token: the value of `FB_VERIFY_TOKEN`
   - Subscribe the fields **feed**, **messages**, **messaging_postbacks**.
3. Messenger → **Settings**: nothing else is needed; Pages are subscribed by the app when users connect them.
4. Every POST from Meta must carry a valid `X-Hub-Signature-256`; the backend verifies it with `FB_APP_SECRET`.
5. Existing users must click **Reconnect Facebook** once so the new permissions are granted.

Permissions needed: `pages_manage_metadata` (subscribe), `pages_read_engagement` (read comments),
`pages_manage_engagement` (reply to comments), `pages_messaging` (private replies and Messenger).
In Development mode they work only for people with a role on the app; request **Advanced Access**
for all four in App Review before going live.

### App Review (needed before real users can use it)

Standard Access only works for people with a role on the app. To let **any** Facebook user
connect their Pages you must:

1. Complete **Business Verification** (Meta Business Suite → Security Center).
2. Request **Advanced Access** for `pages_show_list`, `pages_manage_posts`,
   `pages_read_engagement`, `pages_manage_metadata`, `pages_manage_engagement`, `pages_messaging`
   (and `business_management` if used) in **App Review → Permissions and Features**.
3. For each permission provide a screencast showing: Continue with Facebook → granting Pages →
   selecting a Page on the dashboard → generating a post → the post appearing on the Page.
4. Switch the app to **Live** mode.

## Why "Connect with Facebook" used to land on facebook.com

The old button sent the browser to `/api/auth/facebook`, which built the dialog URL with only
`public_profile`, no `state`, a hardcoded old API version (`v18.0`), and returned to
`CLIENT_URL` (falling back to `http://localhost:3000`). When the redirect URI is not
whitelisted, the app has no Facebook Login product, or the user is not a tester of a
Development-mode app, Facebook shows its own page/news feed instead of returning to the app.
The new flow fixes the code side (single callback, signed state, correct return origin,
error messages shown on the login page). The Meta app settings above must also be correct.

## Security notes

- User and Page access tokens are encrypted at rest with AES-256-GCM (`backend/utils/tokenCrypto.js`)
  and are never returned by any API.
- OAuth `state` is a signed, 10-minute JWT; return URLs are allow-listed.
- The OAuth exchange code is single-use and expires after 2 minutes.
- Graph calls include `appsecret_proof`, so you can enable **Require App Secret** in the Meta app.
- Long-lived user tokens expire after ~60 days. Page tokens derived from them do not expire,
  but if a user changes their password or removes the app they must click **Reconnect Facebook**.
