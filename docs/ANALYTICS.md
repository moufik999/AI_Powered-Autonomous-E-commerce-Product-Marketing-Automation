# Analytics dashboard

Menu → **Dashboard** (`/dashboard`; `/analytics` redirects there). Analytics is merged into the Dashboard home page, below the Facebook Pages panel. Everything is scoped to the logged-in user; pick one Page or "All Pages", and a 7 / 30 / 90 day range.

| Section | Source |
|---|---|
| KPI tiles (posts, reactions, comments, shares, avg engagement, change vs previous period) | Stored post records |
| Engagement by publish day (stacked bars + table view) | Stored post records |
| Page insights: followers, daily views, new followers / unfollows | Facebook Page Insights API (`read_insights`) |
| Best time to post (weekday × hour heatmap, user's local time) | Stored post records |
| Post status, top categories, top 5 posts | Stored post records |

**Refresh stats** (`POST /api/analytics/refresh`) pulls the latest reactions / comments / shares (and post views when allowed) for the 40 most recent published posts.

## API

- `GET /api/analytics/overview?pageId=&days=30&tz=<getTimezoneOffset()>`
- `GET /api/analytics/page-insights?pageId=&days=30`
- `POST /api/analytics/refresh` body `{ pageId }`

## Meta permissions

`read_insights` is now in the default OAuth scopes (with `pages_read_engagement`). Users who connected Facebook before this change must **reconnect Facebook** once to grant it. Without it the dashboard still works; only the Page insights section shows a notice.

Meta removed `page_impressions*` / `page_fans*` in Nov 2025, so this uses `page_media_view`, `page_total_media_view_unique`, `page_daily_follows_unique`, `page_daily_unfollows_unique`, `followers_count`, and `post_media_view` / `post_total_media_view_unique` / `post_clicks`. Each metric is requested separately, so one unavailable metric does not break the page.

## AI period report

`GET /api/analytics/ai-report?days=7|30|90&pageId=&tz=&lang=en|bn[&fresh=1]`

Compares the selected period with the period of the same length before it and asks Gemini
(`GEMINI_API_KEY`, `GEMINI_MODEL`) to write a short report: a headline (better / worse / same),
a summary of what changed and why, before-vs-now highlights and suggestions. Reports are cached
in memory for 30 minutes while the numbers are unchanged; `fresh=1` forces a new one. When Gemini
is not configured or fails, a rule-based report is returned with `source: "rules"`.
The dashboard shows it under the KPI tiles with an English / Bangla switch.
