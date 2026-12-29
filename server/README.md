# Watershed report

NestJS and React implementation of the watershed report. It reads the local population shapefile, building FlatGeobuf, ward GeoJSON, and land-cover GeoTIFFs using GDAL. Results include population, building count, administrative units, land cover and a map overlay.

## Server logging

`LoggerMiddleware` logs every completed HTTP request through Nest's logger: responses below 400 use `LOG`, 4xx use `WARN`, and 5xx use `ERROR`. Interrupted responses use `WARN` with an `aborted` outcome. Each JSON log includes the method, route template, status code and elapsed milliseconds. It runs before JSON parsing and request-header verification, so their rejections are logged too.

Request logs exclude query strings, route parameter values, headers, cookies, request/response bodies and uploaded files. Requests without a matched route use `[unmatched]` rather than logging their raw URL. Middleware records HTTP outcomes; existing service and Nest logs continue to report internal errors, warnings, startup and background-job activity, including errors in otherwise successful HTTP responses.

`FileLogger` writes Nest logs as newline-delimited JSON to both console/container output and `logs/server.log`, relative to the server working directory. The file is appended to across restarts and ignored by Git. Development Compose already bind-mounts the server directory, so `/app/logs/server.log` appears on the host as `server/logs/server.log`. Production containers need a persistent mount for `/app/logs`. The file is not served by HTTP.

Writes are synchronous so each record is appended immediately; log-file creation failure prevents startup, and later write failures are reported to the console without stopping request handling. Sensitive structured fields are redacted, but never include secrets or complete verification links in string messages or stack traces. There is no automatic rotation yet; monitor disk usage and archive logs as needed.

To follow the file from the server directory in PowerShell:

```powershell
Get-Content .\logs\server.log -Tail 50 -Wait
```

## Local setup

Use Node.js 24, PostgreSQL and pnpm. Create the PostgreSQL database and configure `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD` and `DB_NAME` in `server\.env` before starting the server. Do not commit this file. Open two PowerShell terminals:

```powershell
cd "D:\1 ML project\DamageAssesment\server"
pnpm install
pnpm run start:dev
```

```powershell
cd "D:\1 ML project\DamageAssesment\client"
pnpm install
pnpm dev
```

Open the address printed by Vite. The server defaults to port 3000. The GDAL dependency downloads a platform-specific native binary during installation; the pnpm workspace permits its installation script.

Set `ALLOWED_ORIGINS` in `server\.env` to a comma-separated list of exact browser origins, for example `http://localhost:5173,https://example.com`. Only those origins receive CORS permission, including for credentialed requests. Missing or empty configuration disables cross-origin access; malformed entries prevent startup. Set `COOKIE_SAME_SITE` to `strict`, `lax`, or `none` in `server\.env` (default: `strict`); invalid values prevent startup. `none` requires a secure cookie, which the server enables when `NODE_ENV=production`. CORS alone does not permit cross-site cookies with `strict` or `lax`; use a same-site deployment or the Vite proxy.

When started from the server directory, the default data directory is `D:\1 ML project\upload\DamageAssesment\data`. Both analysis and river streams use `WATERSHED_DATA_DIR` first, then `DATA_PATH`, then this default. Docker sets `WATERSHED_DATA_DIR=/data/watershed` so a Windows `DATA_PATH` in `.env` does not override the container mount. The directory must contain:

- `Population\nepal_polygon.shp` and its shapefile companions;
- `buildings\Nepal-building-footprint.fgb`, created from `Nepal-building-footprint.parquet` in the same folder by running `pnpm buildings:convert` in `server` (again whenever the parquet changes; the first run downloads DuckDB's spatial extension). `start`, `start:dev` and `start:debug` create it automatically only when it is missing; `start:prod` and Docker do not, so provide the file there;
- `river_stream\waterways.fgb` (WGS84);
- `nepal_wards\npl_admin4.geojson`;
- `lulc\44R_20250101-20251231.tif` and `lulc\45R_20250101-20251231.tif`.

The map uses OpenStreetMap tiles, so displaying it requires an internet connection and sends the viewed map area to the tile provider. Boundary uploads support GeoJSON and zipped shapefiles, limited to 20 MB compressed and 100 MB unpacked.

`POST /api/watershed/boundary` accepts one multipart `file` and returns `{ geometries }`, one WGS84 Polygon or MultiPolygon per GeoJSON or Shapefile feature (maximum three). MultiPolygon features count as one selection. `POST /api/watershed/analyze` accepts the existing `{ geometry, name }`, `{ geometries, name }` with one to three geometries, or a multipart `file`. For multiple selections, it validates each, then analyzes their common polygonal intersection. Disjoint or edge-only overlaps return HTTP 400. The response and any saved report contain the resulting geometry; original selections are not stored. Invalid geometries are repaired where possible as in single-boundary analysis. Multi-feature Shapefiles are now intersected rather than unioned, and all GeoJSON features are considered rather than just the first.

New watershed analysis geometries include a GeoJSON `metadata` foreign member with the specified data sources, provider, description and methodology. It is saved in the report's geometry JSON and returned with analysis and report details. Existing reports are unchanged.

Printed reports include a regional location map with a marker for the analysis area, as well as the detailed land-cover map. The location map also loads OpenStreetMap tiles when a report is shown.

## Docker

From the server directory in PowerShell:

```powershell
docker build -t server .
docker run --rm -p 3000:3000 --name watershed-server `
  --env-file .env `
  -e DB_HOST=host.docker.internal `
  -e WATERSHED_DATA_DIR=/datasets `
  --mount "type=bind,source=D:\1 ML project\upload\DamageAssesment\data,target=/datasets,readonly" `
  --mount "type=bind,source=$((Get-Location).Path)\data,target=/app/data" `
  server
```

Create the local `data` directory first if it does not exist, and adjust the dataset source path as needed. The data mount is available for runtime data; accounts, sessions, reports, and DHM station metadata and observations are stored in PostgreSQL.

The example connects to PostgreSQL on the Windows host using `host.docker.internal`. For a remote database, use that host instead. The development Compose service also loads `.env` and defaults to `host.docker.internal`; set `DOCKER_DB_HOST` before `docker compose up --build` to override it. It mounts the datasets read-only at `/data/watershed` (and sets `WATERSHED_DATA_DIR`) from `../../upload/DamageAssesment/data` relative to the server directory; set `WATERSHED_DATA_HOST_DIR` to use another host folder. Without this mount, analyses fail with "No such file or directory" dataset errors.

Compose reuses its anonymous `/app/node_modules` volume. After changing dependencies, run `docker compose up --detach --build --renew-anon-volumes nest-app` to populate a fresh dependency volume from the new image; rebuilding the image alone does not refresh an existing dependency volume. The source bind mount and PostgreSQL data are unchanged.

The image uses Node.js 24 on Debian because GDAL's prebuilt Linux binary requires glibc (Alpine uses musl). Both dependency stages copy `pnpm-workspace.yaml` and use a pnpm version that supports its `allowBuilds` policy, so GDAL's native install script runs. Each stage verifies that the binding loads.

Do not mount the entire server directory onto `/app` when running this production image: that hides the image's compiled application and can introduce Windows-built files. Old `/app/node_modules` volumes can also retain the missing or incompatible binding after rebuilding. Use a fresh container without that volume; the image already contains its Linux dependencies.

## Hydrology stations

`StationModule` owns hydrological station collection, snapshots and observations, exposed publicly at `GET /api/station/hydrology-stations` with `Cache-Control: no-store`. The former `/api/watershed/hydrology-stations` endpoint has moved; update external callers. `WatershedModule` retains reports, polygon-based analysis, river streams and river buffers under `/api/watershed`.

PostgreSQL stores station configuration in `dhm_hydrology_station`: DHM station ID, station and river names, coordinates, admin-entered river-bed elevation, district, description, active status, and metadata/creation timestamps. Observation values and times are not stored in this table. If the table is empty on first startup, station metadata and `river_bed_elevation` are imported from the CSV. The CSV's `elevation` column is not imported as river-bed elevation because it may be a DHM observation.

Redis caches all station configurations, including inactive stations, at `hydrology:stations` for two hours by default. Set `HYDROLOGY_STATION_CACHE_TTL_SECONDS` to a positive integer to change the TTL. Configuration reads use Redis first, fall back to PostgreSQL on cache miss/error, and repopulate the cache; concurrent misses are coalesced. Redis failures do not stop monitoring. Every 11 minutes the monitor loads configurations from Redis, filters active stations, then GETs each DHM station page for the CSRF/session form and POSTs for its latest observation. The DHM metadata parser runs when an admin adds a station, not on each monitoring cycle.

The CSV retains observation values and the existing columns. The admin-entered river-bed elevation is stored separately in `river_bed_elevation`; existing CSV files gain this column when rows are synchronized. For a DHM table headed `Point`, the observation is stored in `point_value` and `elevation` is cleared; for a table headed `Elevation`, the value is stored in `elevation` and `point_value` is cleared. `point_observed_at` records the observation time for either type. No depth is calculated from these values, and the river-bed elevation is not included in the public observation snapshot. Existing observation values are left unchanged until a successful observation refresh; if a legacy row has both values, the snapshot prefers its point value. Metadata changes update only the matching row identified by its DHM station ID (`id` in the CSV), preserving observations. A metadata change does not create a CSV row when one is absent. A row is created only when the monitoring workflow has a real observation to write. Writes are serialized and atomically replaced; failed synchronizations are logged and retried on later cycles. The path defaults to `server/data/hydrology-stations.csv` and can be changed with `HYDROLOGY_STATIONS_CSV`.

Admins and superadmins can list records, including inactive stations, at `GET /api/stations/:page/:limit`. The response contains `stations`, `page`, `limit`, `total`, and `totalPages`; each station includes `river_bed_elevation`, an alias for its admin-entered `elevation`. Pages start at 1 and the limit must be between 1 and 100. The existing unpaginated `GET /api/stations` remains available. `POST /api/stations` accepts `{ "station_id": 5047, "elevation": 1316 }` (base elevation is optional), fetches that station's metadata from DHM, and rejects duplicates. `PATCH /api/stations/:station_id` accepts metadata fields including `{ "elevation": 1316 }`; base elevation must be a finite JSON number in meters. `PATCH /api/stations/:station_id/status` accepts `{ "is_active": boolean }` to pause or resume monitoring without deleting data. `DELETE /api/stations/:station_id` permanently removes the station from PostgreSQL and removes its CSV row, including its recorded observation.

Station request pipes validate and normalize these inputs before the service runs. Creation ignores other fields; use PATCH to change station metadata.

Admins and superadmins can filter station configurations using `GET /api/stations/status/active/:page/:limit` or `GET /api/stations/status/inactive/:page/:limit`. The response uses the existing station pagination format (`stations`, `page`, `limit`, `total`, `totalPages`), with totals calculated after filtering and stations ordered by station ID. Pages start at 1 and limits are 1–100. Other status values return HTTP 400; no matches return an empty page with `total: 0` and `totalPages: 0`.

Station creation retries DHM metadata retrieval up to three times, waiting 500 ms and then 1 second between attempts. This handles intermittent HTTP 200 pages containing empty station metadata (`var river = '[]'`), network failures, HTTP 429 and server errors. HTTP 404 and other non-retryable HTTP errors fail immediately. Each attempt has a 15-second timeout; metadata must still match the requested station and pass validation before any database insert. Failed attempts log the underlying reason.

Admins and superadmins can search using `GET /api/stations/search/:page/:limit?q=<term>`. A numeric term matches the exact station ID; station names are matched case-insensitively by substring. Results use the same fields, ordering, and pagination as the station list. `DELETE /api/stations/many` accepts `{ "ids": [5047, 5080] }` and returns `{ "success": true, "deleted": 2 }`. IDs must be unique positive 32-bit integers. If any ID is missing, the database transaction is rolled back and no station is deleted. CSV changes are restored if the transaction fails; restoration failures are reported explicitly. If cache synchronization fails after the database commit, the error explicitly says the stations were deleted.

Both station PATCH endpoints return HTTP 400 with `cannot be same as existing` when all supplied values already match the stored record.

The public map GET and SSE endpoints keep their existing response shape. The current observation remains in memory and in CSV, not in PostgreSQL; after restart, the last observation is restored from CSV. If a refresh fails, the previous CSV/in-memory value remains and the station is reported as unavailable. SSE connections receive the current station snapshot and subsequent refreshes; named `heartbeat` events every 25 seconds keep idle connections active. Browsers reconnect automatically. Browsers do not scrape DHM; internet access is required for collection.

Reverse proxies must allow long-lived SSE responses and disable buffering for the stream route (`X-Accel-Buffering: no` is sent). Use the same allowed browser origins as other API requests. Broadcasts are local to each server process; each replica runs its own DHM refresh and serves its own connected clients.

River streams are not loaded on initial map display. Enable **River Stream** in the map layers legend at zoom level 5 or higher. The server queries the FlatGeobuf spatial index for the visible WGS84 bounding box; recently loaded extents are cached in the browser. At low zoom levels a large extent can return many complete geometries and take time to load. Click streams to select or deselect them. The panel creates a buffer from 10 m to 1 km around all selected streams. The server buffers each stream in meters using a local equidistant projection and unions the results (`POST /api/watershed/river-streams/buffer` with `{"stream_ids":[1,2],"distance":500}`). The single-stream endpoint remains available (`GET /api/watershed/river-streams/:id/buffer?distance=500`). Choose **Use as boundary** to make the combined buffer the analysis boundary. Printed reports show the analysis boundary and land-cover overlay; river streams and buffer previews are hidden.

## Analysis map layers

`POST /api/watershed/analyze` also returns `layers`: the building footprints (one MultiPolygon, coordinates rounded to 6 decimals) and ward boundaries (a FeatureCollection, rounded to 5 decimals) intersecting the boundary. Each ward feature has `district`, `municipality`, `ward_number`, and `area_km2`, `buildings` and `population` for the ward's overlap with the analysis boundary. Area is calculated from that overlap; counts include whole footprints and population cells that intersect it, so a feature crossing wards can be counted in more than one ward. A statistic that cannot be calculated contains `{ error }`. Each layer has `limit`, `exceeded` and its geometry. Above 30,000 buildings or 300 wards, `exceeded` is true and the geometry is `null`; building and ward statistics in `results` remain complete. A failed layer returns `{ error }`. Layers are not stored with reports; owners reload them from the datasets with `GET /api/watershed/report/:id/layers` (401 when signed out, 404 for another user's report).

Saved-report layer calculations run in a separate process so they do not block session checks and other server requests. Each server process runs one layer calculation at a time and queues up to 19 more; additional requests receive HTTP 503. New analysis requests still run their calculations in the main server process.

## Accounts and reports

Auth request bodies and report input parameters are validated and normalized by Nest pipes before controller services run. Authentication decisions, verification-token checks, report ownership and geometry validation remain in their respective services. Existing API validation rules and response formats are unchanged.

Accounts are new and separate from Django; existing Django users and reports are not migrated. Registration requires `username`, `email`, `password` and matching `confirmPassword`. Usernames are trimmed, must be 3-50 characters and may contain ASCII letters, numbers, underscores and ordinary spaces (not tabs or newlines); different accounts may share a username. Emails are trimmed, normalized to lowercase, limited to 254 characters and must be unique. New passwords must be 8-256 characters, contain uppercase and lowercase letters and a number, and contain no whitespace. Duplicate emails return HTTP 409. The username uniqueness migration preserves existing accounts; reverting it requires resolving duplicate usernames first.

Login requires email and password, not username. Email is normalized identically to registration. Passwords are verified exactly as submitted, without trimming or applying registration strength rules. Malformed input returns HTTP 400; unknown emails and incorrect passwords return HTTP 401 unless a rate limit is reached. Correct credentials for an unverified account return HTTP 403 with `EMAIL_UNVERIFIED`.

`POST /api/auth/login/admin` accepts the same credentials but creates a session only for verified admins or superadmins; other roles receive HTTP 403. Its response includes `role` as `admin` or `superadmin`. The role is checked while the user row is locked during session creation. Admins may also use the normal login endpoint, and protected routes enforce roles independently.

Normal login sets the `damage_assessment_session` cookie; admin login sets `damage_assessment_session_admin`. Both may coexist for different accounts. Ordinary routes and `GET /api/user/me` use the normal cookie; admin- and superadmin-only routes use the admin cookie. `GET /api/user/me/admin` returns the admin identity and role, or null fields when no eligible admin session exists. `POST /api/auth/logout` revokes only the normal session; `POST /api/auth/logout/admin` revokes only the admin session. Admin-only routes now require an admin login even if an administrator already signed in through the normal endpoint. Cookies have the same security settings; roles are loaded from PostgreSQL on session-cache misses.

Each account has a database-generated, unique UUID `public_id`. The migration assigns public IDs to existing users without changing their internal IDs, passwords, sessions or report ownership. Login returns `{ public_id, username, email, remainingAttempts }`; `/api/user/me` returns `{ id, username, email }`, with `id` containing the public UUID and all three fields null when signed out. Report details expose `user_public_id` instead of the internal `user_id`. Internal user IDs remain server-only and are still used for foreign keys and ownership checks. Public IDs are identifiers, not authentication credentials.

`GET /api/user/me` requires a valid session and returns `{ id, username, email }` for that user, with the public UUID as `id`. Missing, invalid or expired sessions receive HTTP 401.

### User management

Authentication lookups (including `/api/auth/me` and tool guards) check Redis for a cached session before querying PostgreSQL. The key uses the SHA-256 hash of the session cookie, and the cached value contains the user ID and authentication identity, never the raw cookie token. Cache entries expire after the earlier of 900 seconds or the database session's expiration. On a cache miss, one PostgreSQL query validates the session, expiry and account verification and retrieves the profile and role. Cache reads do not extend the TTL.

Logout removes that session's cached entry; password changes/resets, profile or role updates, verification changes and account deletion invalidate that user's cached sessions. The next request reloads the profile and role from PostgreSQL. Invalidation occurs after the database change commits; failures return HTTP 503 and cached entries may remain until their TTL expires. Redis errors are logged. No passwords or raw session tokens are cached.

All `/api/user` routes require a valid session. `PUT /api/user/update-profile` accepts `{ username }`; submitting the current username returns HTTP 400 without consuming a profile update when the account is not locked. `PUT /api/user/update-password` accepts `{ currentPassword, newPassword, confirmPassword }`. Password changes verify the current password, reject reuse, revoke all sessions and clear the current session cookie. Sign in again afterward. The admin panel uses `PUT /api/user/update-profile/admin` and `PUT /api/user/update-password/admin` with the same bodies, authenticated by the admin cookie and restricted to admin/superadmin roles. The admin password route clears both session cookies after success. All self-service routes act on the authenticated account, never an ID supplied by the client. The existing per-account Redis limiter applies to self-service updates for all roles: 10 successful profile updates (three-hour lock), five incorrect current-password attempts (15-minute lock), and four successful password changes (24-hour lock). The fifth incorrect password returns HTTP 429; the tenth profile update and fourth password change succeed but lock subsequent attempts. Locked attempts return HTTP 429 with `retryAfterSeconds`. Successful password changes clear the failed-password counter. Windows are renewed by each recorded action.

Admins and superadmins can use `GET /api/user/list/:page/:limit`, `GET /api/user/role/:role/:page/:limit`, `GET /api/user/email?email=...`, `GET /api/user/verified/:page/:limit`, and `GET /api/user/unverified/:page/:limit`. The list endpoints return `{ users, page, limit, total, totalPages }`, where `total` counts all matching users visible to the caller, not just the current page. Pages start at 1; limits are 1-100. Invalid values or unsafe offsets return HTTP 400; pages past the end return an empty array, and empty results have `totalPages: 0`. Roles are `user`, `admin`, and `superadmin`. Admin list results exclude superadmins and omit roles; superadmin list results include roles. User records expose `{ id, username, email, email_verified }` and, for superadmin lists, `role`; `id` is the public UUID. An unknown email returns 404.

Admins and superadmins can call `GET /api/admin/dashboard/counts` with their admin session. It returns `{ user, detection_results, roles }`: visible accounts (including unverified accounts), currently saved reports (including unowned reports), and defined roles. Admins' account and report totals exclude superadmins and their owned reports, matching the corresponding list endpoints. Superadmins also receive `admin`, the number of accounts with the `admin` role. Counts reflect current records, not all analyses ever run.

List queries apply visibility, role and verification filters and pagination in PostgreSQL. They select response fields plus the internal user ID used for ordering; that ID is not returned. Count and page queries can observe concurrent account changes between queries.

Only superadmins can call `PUT /api/user/:id` with `{ username, role }` (either field may be omitted), `PUT /api/user/:id/verify`, `DELETE /api/user/:id`, or `DELETE /api/user/many` with `{ "ids": ["uuid", "uuid"] }`. IDs must be unique public UUIDs; the batch must be nonempty. Bulk deletion is atomic: a missing user returns 404 and the configured bootstrap superadmin returns 403, with no users deleted. Both deletion routes remove sessions and verification tokens but preserve reports by setting their `user_id` to null; those reports are no longer available through user history. The configured bootstrap superadmin cannot be deleted or demoted, because startup depends on that account. Role changes take effect on the next authenticated request.

Reports also have a database-generated unique UUID `public_id`; the migration assigns one to each existing report without changing its numeric ID or owner. Analysis returns `report_public_id` alongside `report_id` (both null for anonymous analyses). History and detail return the public UUID as `id`; detail also returns `public_id`. Report detail, layers, rename and delete routes accept UUIDs, not numeric IDs. Invalid UUIDs return HTTP 400; valid UUIDs belonging to another user return HTTP 404.

New accounts always receive the `user` role, regardless of submitted `role` or `role_id`; only superadmins can assign `admin` or `superadmin` through user management. Owner report routes remain restricted to the owner. Anonymous analyses are stored with a null `user_id`, but are not attached to any account or accessible through owner report history or routes. Anonymous users must sign in to preview or print reports; choose **Save report** to rerun an analysis and save it to the account. Signed-in analyses are saved automatically. Owned reports can be opened, renamed, deleted and printed.

The anonymous-report migration makes `reports.user_id` nullable without changing existing ownership. Rolling it back fails while anonymous records remain; back up and resolve those records before reverting.

Private report routes use `AuthGuard` to validate the `damage_assessment_session` cookie through `AuthService` and attach the authenticated user to the request. Missing, invalid, expired or logged-out sessions receive HTTP 401. Analysis and map data routes remain public. Existing users must sign in again after the cookie rename; stored accounts and reports are unaffected.

Report history uses `GET /api/watershed/history/:page/:limit` with 1-based pages and positive safe-integer parameters. The client sets `limit` to 10 and changes `page` to navigate. Results are newest first and restricted to the authenticated account, returning `{ reports, page, limit, total, totalPages }`. Empty accounts have `totalPages: 0`; a page past the end returns an empty `reports` array. Invalid parameters or unsafe offsets return HTTP 400. The former unpaginated `/api/watershed/history` route has been replaced.

Admins and superadmins can list report metadata using `GET /api/watershed/admin/reports/:page/:limit` or filter by owner using `GET /api/watershed/admin/reports/by-email/:page/:limit?email=...`. Pages start at 1 and limits are 1-100. Results include the report UUID, `user_username` and `user_email` (both null for unowned reports, including reports whose owner was deleted), name, area and creation time, with pagination metadata. `GET /api/watershed/admin/report/:id` returns these fields together with geometry and analysis results. Admins cannot see superadmin-owned reports, including through the detail endpoint; superadmins see all reports. Count and page queries can observe concurrent changes.

Only superadmins can rename any report using `POST /api/watershed/admin/report/:id/rename` with `{ "name": "New name" }`, delete selected reports using `DELETE /api/watershed/admin/reports/many` with `{ "ids": ["uuid", "uuid"] }`, or delete every report globally using `DELETE /api/watershed/admin/reports/all`. Selected IDs must be unique UUIDs and the batch nonempty; if any report is missing, none are deleted and the request returns 404. Deletion returns `{ success, deleted }`.

`AuthRepository` owns authentication database queries; `EmailVerificationRepository` creates users and verification tokens transactionally. `AuthService` handles credentials, password hashing and authentication decisions. `SessionService` handles session creation, token validation, revocation and cookies. Sessions expire after seven days; expired tokens are rejected immediately.

Session creation uses insert-only persistence so a token-hash collision cannot overwrite another user's session. Login retries collisions with fresh random tokens, up to three total attempts; exhausting those attempts returns HTTP 503 without setting a session cookie. Other database errors are not retried.

`SessionCleanupService` uses `@nestjs/schedule` to delete expired sessions every six hours, at 00:00, 06:00, 12:00 and 18:00 UTC. Cleanup does not delete active sessions and no longer runs during each login or registration. Overlapping cleanup runs are skipped within an application instance, and the Nest scheduler logs failures.

Authentication also requires the existing lowercase `.env` keys `pepper`, `super_admin_username`, `super_admin_email` and `super_admin_password`. Startup identifies the superadmin by email and creates it if absent, without starting a session; its username may be shared with other users. Subsequent startups never reset its password or promote an existing regular account; a configured email belonging to a non-superadmin fails startup. Changing the configured password does not reset an existing account.

New passwords, including newly provisioned superadmin passwords, use HMAC-SHA-256 keyed by the server-only pepper before Argon2id. Hashing and verification are asynchronous. Argon2id uses a random 16-byte salt, 19 MiB of memory, two iterations, parallelism one and a 32-byte hash. Its encoded hash contains the salt and parameters; the existing `salt` column also retains the salt as hex. Encoded hashes fit the existing 128-character `password_hash` column, so no schema change is needed.

Only Argon2id passwords can be verified. Existing scrypt accounts, including an already-provisioned superadmin, must use the password-reset flow before signing in again; startup does not silently reset their credentials. Unsupported hashes are not verified, including for unchanged-password comparisons during a reset. There is no password-version field or legacy hashing fallback. The pepper is never stored in PostgreSQL or sent to the client. Use a high-entropy pepper (for example, 32 random bytes) and keep a secure backup separately from the database. Do not change or lose it: password resets would be required. The historical metadata-removal migration preserves peppered hashes and refuses to proceed if any unpeppered accounts still need password resets. Missing authentication configuration fails startup rather than falling back to unpeppered hashing.

### Email verification

Set `FRONTEND_URL` in the ignored server `.env` to the frontend origin, for example `http://localhost:5173` locally. It must be an HTTPS origin in production and must not contain a path, query, credentials or fragment. Configure the Redis and email variables described below. The verification email uses the same Nodemailer transport as password reset.

TypeORM applies the email-verification migration automatically at startup (`migrationsRun: true`, `synchronize: false`); back up the database before deploying. It marks existing users verified to preserve their logins and sessions; new users default to unverified. Trusted bootstrap superadmins are verified. The token table contains only SHA-256 hashes, expiration, creation and usage times, with a foreign key to the user. Tokens expire after 30 minutes. Verification and token consumption are transactional and single-use; resending invalidates earlier unused tokens. Successful email-link or superadmin verification deletes all verification tokens for that user in the same transaction. Existing verified users' tokens are not automatically removed. Do not log full verification URLs or tokens in application, proxy, access or analytics logs.

| Endpoint | JSON body | Behavior |
| --- | --- | --- |
| `POST /api/auth/register` | `{ username, email, password, confirmPassword }` | Creates an unverified account and emails a link; returns HTTP 201 without a session. Existing emails return HTTP 409; an unverified account receives `EMAIL_UNVERIFIED` and can request a new link. |
| `POST /api/auth/verify-email` | `{ token }` | Confirms a valid link (HTTP 200); expired and invalid/used links return HTTP 400 with `VERIFICATION_EXPIRED` or `VERIFICATION_INVALID`. |
| `POST /api/auth/resend-verification` | `{ email }` | Returns the same HTTP 200 response for eligible, unknown and verified addresses; only eligible accounts receive a new link. |

Registration and resend share a 60-second cooldown and per-email rate limit, including after the initial email. Requests during cooldown return HTTP 429 with `Retry-After`; the existing IP limits also apply. If registration email delivery fails, HTTP 503 asks the user to request a new link later. Resend delivery failures are logged without the link and return the same generic response; retry later. Redis failures return HTTP 503.

To test end to end, start PostgreSQL, Redis, the server and client with working mail configuration. Register with an accessible email address and confirm that no session is created and login requests verification. Open the received link: loading it must not verify the account. Click **Confirm email**, then sign in. Reusing the link must fail. Request a new link for another unverified account and confirm that the old link no longer works; links expire after 30 minutes. For development, run the focused integration suite with `pnpm exec vitest run --config vitest.config.e2e.ts test/email-verification.e2e-spec.ts` from the server directory; it uses an isolated PostgreSQL schema and a fake mail transport.

### Forgotten passwords

The backend supports the following unauthenticated POST endpoints (successful responses use HTTP 200):

| Endpoint | JSON body | Behavior |
| --- | --- | --- |
| `/api/auth/forgetPassword` | `{ email }` | Sends a six-digit email OTP if eligible. |
| `/api/auth/resendOTP` | `{ email }` | Uses the same request flow; does not replace an unexpired OTP or reset grant. |
| `/api/auth/verifyOTP` | `{ email, otp }` | Consumes a valid OTP and returns `{ success: true, resetToken, expiresIn: 300 }`. |
| `/api/auth/resetPassword` | `{ email, resetToken, newPassword, confirmPassword }` | Consumes the token, updates the password and revokes all of that user's sessions. |

Configure `REDIS_HOST`, `REDIS_PORT`, optional `REDIS_PASSWORD`, `EMAIL_SERVICE`, `EMAIL_USER` and `EMAIL_PASSWORD` in the ignored `.env`. Email uses Nodemailer's named provider (for example `gmail`, with an app password if required). Redis must be reachable at startup; connection/operation failures are explicit, not treated as invalid OTPs. Redis uses a five-second connection timeout and fails rather than endlessly retrying; restart the application after restoring a lost Redis connection.

`src/config/redis.config.ts` exports `REDIS_CONFIG`, `RedisConfig` and `redisConfig()` for the shared Redis and email settings. `RedisStore` in `src/config/redis.store.ts` manages the Redis connection used by password resets and rate limiting, and retains the password-reset storage operations.

`docker compose up --build` starts a dedicated Redis service and waits for its health check before starting Nest. Nest connects to `redis:6379` inside Compose; `DOCKER_REDIS_HOST` and `DOCKER_REDIS_PORT` can override that for an external instance. Redis is also bound to `127.0.0.1:${REDIS_PORT:-6379}` on the host for local development (use `REDIS_HOST=127.0.0.1` outside Docker). The service uses the existing `.env` `REDIS_PASSWORD` when set; an empty password is supported only for local development. Reset state is ephemeral: restarting Redis invalidates pending OTPs and reset tokens but does not affect PostgreSQL sessions/accounts. Do not expose Redis publicly without deployment-specific authentication/network controls.

Codes expire after 150 seconds and lock after five incorrect attempts until their original expiry; HTTP 429 includes `Retry-After`. Request/resend responses are identical for unknown accounts, existing accounts and pending requests. Concurrent requests cannot overwrite challenges or send duplicate OTPs. A successful verification atomically creates a five-minute, email-bound reset grant; clients must keep the returned token private, not put it in URLs or logs. Redis stores keyed OTP digests and hashes of reset tokens, never raw OTPs/tokens or passwords. Unknown accounts receive no email.

Reset passwords use the same validation and salt-plus-pepper algorithm as registration, with a fresh salt. Password updates and session revocation run in one PostgreSQL transaction. Login session creation checks that credentials have not changed under the same user-row lock, preventing an in-flight old-password login from surviving a reset. Grants are also bound to the password state at OTP issuance, so a later password change invalidates outstanding grants.

Invalid input returns HTTP 400 before consuming a token. Once an authorized reset token is consumed, it cannot be reused, including after unchanged-password rejection or a database failure; request a new OTP in those cases. Invalid, expired, wrong-email and reused codes/tokens return HTTP 401. Email/Redis availability failures return HTTP 503. Failed OTP email delivery releases the reservation for retry. If only the post-reset confirmation email fails, the committed reset remains successful and the response explicitly includes `notificationSent: false`; otherwise it is true. A successful reset clears the current session cookie and does not automatically sign in. The client authentication modal provides the OTP/reset-token flow.

### User rate limits

`RateLimitMiddleware` uses Express middleware with Redis-backed IP counters, sharing the existing Redis connection with password reset. Only the user account flow is configured; there are no separate admin limiters, JWTs or account roles introduced by this change.

| Limiter | Limit |
| --- | --- |
| `userLoginRateLimiter` | 15 failed requests/IP in a fixed 10-minute window. Successful responses are removed from the counter; in-flight requests temporarily count. |
| `userRegisterRateLimiter` | 15 requests/IP in a fixed 30-minute window, including successful registration. |
| `userForgetPasswordRateLimiter` | 15 requests/IP in one shared 30-minute bucket across `forgetPassword`, `resendOTP`, `verifyOTP` and `resetPassword`. |
| `userVerifyEmailRateLimiter` | 15 verification requests/IP per 30 minutes. |
| `userResendVerificationRateLimiter` | 15 resend requests/IP per 30 minutes. |
| `verificationResendRateLimiter` | Registration and resend requests share a 60-second cooldown and a per-normalized-email limit; the sixth attempt locks requests for 30 minutes. Resend requests for unknown and verified addresses count identically. |
| `accountRateLimiter` | Five incorrect logins for a normalized email lock login for 10 minutes. Unknown emails follow the same counting behavior. Before locking, the failure counter expires after 10 minutes of inactivity; successful login clears it. |

IP limits reject request 16; account login locks on failure five. Active account locks cannot be cleared by a concurrent successful-login request or extended by further blocked attempts. Redis increments and lock decisions are atomic and shared across application instances. HTTP 429 includes `Retry-After` in seconds; IP limiters also send standard `RateLimit`/`RateLimit-Policy` headers, not legacy `X-RateLimit-*` headers. Redis failures return HTTP 503 instead of disabling protection.

Login responses include `remainingAttempts` for the normalized email's account limit: invalid credentials return HTTP 401 with 4, 3, 2 or 1 remaining; the fifth failure and subsequent account-locked responses return HTTP 429 with 0. Successful login returns `{ public_id, username, email, remainingAttempts: 5 }` after clearing pre-lock failures. Unknown emails follow the same failure behavior. This field does not describe the separate IP quota and is not included in input-validation, infrastructure-error or IP-blocked responses.

IPv4-mapped socket addresses are normalized to IPv4, and IPv6 clients are grouped by /56. Proxy headers are not trusted by default; configure only your actual trusted proxy topology in Express before using forwarded client IPs. Arbitrary `X-Forwarded-For` headers must not be trusted.

`RateLimitService.userAccountActionRateLimiter` exposes typed helpers for future authenticated profile/password-change routes: `isProfileUpdateLocked`/`recordProfileUpdateSuccess` (10 updates, then a three-hour lock), `isPasswordFailureLocked`/`recordPasswordFailure`/`clearPasswordFailures` (five failures, then a 15-minute lock), and `isPasswordSuccessLocked`/`recordPasswordSuccess` (four changes, then a 24-hour lock). These counters expire after their respective duration of inactivity before locking; blocked records do not extend a lock. Supply the authenticated user's ID, check locks before executing an action, and record its outcome afterward. The action reaching a success limit is recorded, then subsequent actions are locked. Helpers are exported through `AuthModule`; no new profile/password-change endpoints are added and these helper limits are not applied to the forgotten-password flow.

Redis keys use application-specific prefixes and keyed digests instead of raw emails/IPs. Registration, reset and login IP buckets are independent. Rate-limit counter resets do not revoke sessions or affect PostgreSQL accounts/reports.

PostgreSQL stores the `users`, `roles`, `sessions` and `reports` tables. The `roles` table has `role_id` and unique `name` columns, seeded with `user`, `admin` and `superadmin`. Each user's required `role_id` references `roles.role_id`; roles assigned to users cannot be deleted. The roles migration preserves existing user/admin assignments and replaces the former text `users.role` column. Reverting that migration requires reassigning any superadmin users first. TypeORM applies versioned migrations on startup; automatic schema synchronization is disabled. Configure the connection with the five `DB_*` variables above and back up PostgreSQL to preserve accounts and reports. The old SQLite database is untouched and its accounts, sessions and reports are not copied; users must register again. `WATERSHED_DB_PATH` is no longer used.

The `flood_extents` table is created by a migration at startup. Flood analysis requires a signed-in user and saves the result, generated GeoJSON, and input file paths (`input_sources`) with that user's ID. `resulting_image` is a JSON object containing absolute file paths: `preview_img`, `shapefile` (ZIP), `masktif`, and `geojson`. Older records retain their original path as `legacy_path` and their previous preview URL as `legacy_preview_url`; unavailable output paths are null. Older records cannot be recalculated if their inputs were not retained. API links remain in `results.files`. The response's `jobId` is also the saved record's public ID. The `config` JSON may contain an optional non-blank `name` of up to 200 characters; otherwise a name is generated. Reverting the original table migration drops the table and its data.

Flood analysis uploads input TIFFs and the optional AOI directly into `UPLOADS_PATH/<jobId>/inputs`, retaining the required files for recalculation. It writes a mask TIFF, WGS84 GeoJSON, native-CRS shapefile ZIP, and preview PNG under a revision directory. `UPLOADS_PATH` must be an absolute path. If unset, it defaults to the server's `uploads` directory. Docker Compose mounts the host's `UPLOADS_PATH` at `/data/uploads` inside the container; recreate the container after changing the path. Unused uploads are removed after processing, and failed jobs are removed. Inputs are not exposed by the result-file API. Results are served through the flood-extent API, not through `UPLOADS_URL`.

The multipart `config` JSON selects `index` (`NDVI`, `NDWI`, `MNDWI`, or the additional `NDWI_GAO`) and `mode` (`bands` or `stack`); stack mode also needs a 1-based `bandMap`. Upload the appropriate named bands or `stack`, plus an optional GeoJSON `aoi` fully inside the imagery. Supply both `threshold` (from -1 to 1) and `minPixels` (a nonnegative integer); the latter removes smaller four-connected flood patches. The response's `files` contains URLs for `maskTif`, `geojson`, `shapefile`, and `preview`. The preview shows the index with flooded pixels filled blue.

To adjust a saved analysis without re-uploading, send authenticated `POST /api/flood-extent/<jobId>/recalculate` with JSON such as `{"threshold":0.1,"minPixels":20}`. Only the owner can recalculate. The same record is updated with new output URLs; previous output files remain available at their original URLs. Keep the uploads directory and PostgreSQL backups together.

Owners can list their reports newest first with `GET /api/flood-extent/history/<page>/<limit>` (maximum limit 100) and retrieve saved geometry, results and input metadata with `GET /api/flood-extent/report/<jobId>`. Details do not expose server file paths. Owners can rename a report with `PUT /api/flood-extent/report/<jobId>/rename` and `{"name":"New name"}`, or delete it with `DELETE /api/flood-extent/report/<jobId>`. Admins and superadmins can list reports at `GET /api/flood-extent/admin/reports/<page>/<limit>`, filter by email at `GET /api/flood-extent/admin/reports/by-email/<page>/<limit>?email=...`, and view `GET /api/flood-extent/admin/report/<jobId>`. Admins cannot see superadmin-owned reports. Only superadmins can rename using `PUT /api/flood-extent/admin/report/<jobId>/rename` or delete using `DELETE /api/flood-extent/admin/reports/many` with `{"ids":["<jobId>"]}` or `DELETE /api/flood-extent/admin/reports/all`. Bulk deletion rejects missing IDs without deleting any reports.

Admin list entries contain the stored result's `files` object as `results`, or `null` if it is missing or invalid. The result URLs, including `files.preview`, are accessible to the owner and to administrators who can view the report; non-owner administrators can access only its currently saved result files.

Deletion removes each record and its job directory under `UPLOADS_PATH`, including inputs and output revisions; legacy files outside that directory are not removed. Recalculation and deletion of the same report are serialized. File removal occurs after the database deletion; if cleanup fails, the API reports an error and logs the affected IDs for manual cleanup.

The analysis config must be a JSON object encoded in the multipart `config` field. Invalid configs and invalid recalculation settings or job IDs return HTTP 400; uploaded files from rejected analysis requests are removed.

Flood result-file URLs require the owner's valid `damage_assessment_session` cookie. Missing, invalid, expired or revoked sessions receive HTTP 401; another user's or unavailable results return 404. The same outputs are also accessible at `/uploads/<jobId>/<revision>/<filename>` (or `/uploads/<jobId>/<filename>` for legacy results). Only preview PNG, GeoJSON, shapefile ZIP, and mask TIFF outputs are served; inputs and unowned files are not exposed. Browser requests across origins must include credentials. No `/uploads/public` directory is publicly served. Do not expose the uploads directory directly through a web server or Docker mount; Apache `.htaccess` does not protect Express or other servers.

This is intended for local development. Before public deployment, add deployment-specific protections including HTTPS, trusted-proxy configuration, operational monitoring, additional infrastructure-level abuse controls and appropriate resource limits for large spatial analyses. Large analyses run synchronously and may block other requests.

## Checks

Integration tests require the configured PostgreSQL connection and permission to create schemas. Each suite creates and removes its own randomly named test schema; it does not clear application tables.

Password-reset tests also require Redis. They use fake email delivery and uniquely namespaced test keys, removing only their own keys. Set `RESET_TEST_REDIS_PORT` to use a separate passwordless Redis instance on `127.0.0.1`; otherwise they use the configured `REDIS_*` connection. No real emails are sent by these tests.

```powershell
pnpm run build
pnpm test
pnpm run test:e2e
pnpm run lint
```
