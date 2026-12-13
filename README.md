# Tesseract Films - Cinema Booking System

Full-stack MERN cinema booking application for browsing movies, choosing shows and seats, making bookings, and managing theatre operations.

## Frontend Experience

The React/Vite frontend includes a responsive cinema storefront, TMDB-powered movie discovery, searchable movie categories, movie details, real theatre/showtime and seat-lock APIs, booking history, account pages, and a management dashboard. The TMDB catalogue is read-only and separate from MongoDB show inventory; imported discovery titles do not create or imply bookable shows.

Movie records served by MongoDB retain their existing IDs and show relationships. TMDB records use client-side `tmdb-<id>` identifiers unless a matching local movie exists; no TMDB discovery request writes movie or show records. Unmatched local records remain stored and are shown in the public catalogue only when an actual available show references them. Ticket actions are enabled only for actual show records returned by the theatre API. Online payment and booking confirmation remain disabled.

The theatre directory separates public location discovery from bookable partner inventory. OpenStreetMap results are unverified and never create MongoDB records or booking options. Only active, approved MongoDB theatres with active screens, real seat records, and scheduled shows are eligible for bookings. `/admin` is restricted to the configured owner account and its enrolled laptop. Theatre removal archives the record and show removal cancels it, preserving historical bookings.

## Administration Security

Every `/api/admin` route requires an active admin-role account whose normalized email exactly matches the backend-only `OWNER_EMAIL`, a Google Personal-mode identity token, a single-device WebAuthn credential, and a fresh per-request signature from a non-exportable browser key. The backend verifies challenges, token claims, credential backup flags, request signatures, and nonce replay state; frontend visibility is not the security boundary. Public registration always assigns `customer` and refuses the configured owner email. `backend/scripts/createAdmin.js` provisions only the configured owner; no HTTP role-promotion or public device-enrollment endpoint exists.

The configured Google account must create the Google Auth Platform project in **Personal mode**; Google limits that app to its creator account. Use only `openid`, `email`, and `profile`. Set the same owner email in backend `OWNER_EMAIL`, backend `GOOGLE_CLIENT_ID`, and frontend build variable `VITE_GOOGLE_CLIENT_ID`. The client ID is public; do not put a client secret or `OWNER_EMAIL` in frontend variables. Add the exact frontend origin to the Google web-client configuration and set backend `CLIENT_URL` to that origin. Personal-mode configuration is one-way.

The owner must first use the private CLI bootstrap, then generate an enrollment code from the owner workstation and register Windows Hello from the frontend. The code expires after 15 minutes and is stored hashed:

```powershell
npm --prefix backend run admin:create-owner
npm --prefix backend run admin:enroll-device
```

For laptop replacement, the owner uses the CLI recovery process to revoke the existing device and issue a new one-time code:

```powershell
npm --prefix backend run admin:enroll-device -- --revoke-existing
```

This is deliberately not self-service. Secure `MONGODB_URI`, `JWT_SECRET`, `OWNER_EMAIL`, and `GOOGLE_CLIENT_ID` in the backend environment. Set `VITE_GOOGLE_CLIENT_ID` only for the frontend build. WebAuthn is tied to the exact frontend hostname configured in `CLIENT_URL`; changing that hostname requires controlled device re-enrollment. Use Windows Hello on the owner laptop and reject synchronizing credentials. This provides strong practical browser/laptop binding, not hardware attestation against malware, remote control, a stolen unlocked laptop, or compromise of the Render/MongoDB owner accounts. The backend uses Node.js 20 or newer.

Administrative API actions are audited without request bodies or tokens. The former theatre-owner write routes remain unavailable; customer booking/payment endpoints remain limited to the authenticated customer's own seat holds and payment orders. There are currently no admin booking-management or website-settings mutation endpoints; any future administrative endpoints must be added under `/api/admin`. Login, owner sign-in, device enrollment, and device-proof challenge endpoints are rate limited.

The previously exposed local JWT signing secret must not be reused. Before deployment, generate a fresh random `JWT_SECRET` and configure it privately in each backend environment; rotating it invalidates existing login sessions and pending OTP hashes. Do not paste it into source files, commits, chat, or frontend variables.

Start the frontend from the `frontend` folder with `npm run dev`. Routes include `/`, `/movies`, `/movies/:movieId`, `/book/:movieId`, `/my-bookings`, `/sign-in`, and `/admin`.

Theatre discovery and partner routes are `/theatres` and `/theatres/:theatreId`.

## TMDB Movie Discovery

The backend fetches movie discovery data from TMDB and caches the combined catalogue and paginated collection/search responses in memory. It retrieves multiple Discover pages, de-duplicates TMDB IDs, and provides Trending, Popular, Top Rated, Now Playing, Upcoming, Bollywood, Hollywood, Indian Cinema, and Recently Released collections. Homepage Now Showing and Coming Soon rails request their own paginated TMDB collections, use the selected release region, and never imply local showtime availability. TMDB discovery is not synchronized to MongoDB.

Set a TMDB API v4 Read Access Token in `backend/.env`:

```env
TMDB_ACCESS_TOKEN=your_tmdb_read_access_token
TMDB_REGION=IN
TMDB_LANGUAGE=en-US
```

The token remains server-side. `TMDB_REGION` and `TMDB_LANGUAGE` configure default TMDB discovery behavior; the homepage and catalogue also let viewers select a release region. Paginated collection and search requests send the region and language to TMDB (for example, `GET /api/movies/now-playing?page=1&region=IN&language=en-IN`). The frontend also calls `GET /api/movies/discovery` and `GET /api/movies/tmdb/:tmdbId` for details. Details include credits, official YouTube trailers, artwork, recommendations, and similar movies when TMDB provides them. With no token, TMDB-backed views report a configuration error; existing MongoDB movie and show records are not modified.

TMDB discovery, collections, search pages, and details are cached in backend memory. Discovery and search requests are rate limited, movie images use TMDB's configured secure image base and responsive sizes, and cards load poster images lazily. Ratings use TMDB's valid `vote_average` and `vote_count` values.

The website includes the required attribution: “This product uses the TMDB API but is not endorsed or certified by TMDB.” See [TMDB API documentation](https://developer.themoviedb.org/docs) and [image basics](https://developer.themoviedb.org/docs/image-basics).

## Theatre Discovery and Management

The public theatre directory uses OpenStreetMap's Nominatim search service for non-bookable discoveries and MongoDB for verified partner theatres and real showtimes. Searches accept an Indian city, area, and/or six-digit PIN code. Nominatim results are explicitly marked discovered/unverified, are not exhaustive, and never become partners or booking records automatically. Requests are cached in backend memory for six hours and serialized to at most one upstream request per second per backend process; searches are rate-limited. This free public provider has variable coverage and availability. Production deployments scaled across multiple backend processes should use a shared rate limiter/cache or a contracted provider that supports the required volume.

No Nominatim API key is required. Set `NOMINATIM_USER_AGENT` to identify the application and optionally set `NOMINATIM_CONTACT_EMAIL` for provider contact. The `/admin` dashboard uses the existing JWT authentication and `admin` role to create, edit, verify/deactivate, and archive theatres; manage screens and actual seat categories; and schedule, edit, or cancel shows. New shows require a real TMDB movie ID and are linked to a MongoDB movie record. Scheduling is locked per screen and rejects overlapping shows. Seat, screen, and show changes are validated against existing bookings; historical theatre/show records are archived or cancelled rather than deleted.

## Project Structure

```text
teseractfilms/
|-- backend/
|   |-- src/
|   |   |-- config/
|   |   |-- constants/
|   |   |-- controllers/
|   |   |-- middlewares/
|   |   |-- models/
|   |   |-- routes/
|   |   |-- services/
|   |   |-- sockets/
|   |   |-- utils/
|   |   |-- validations/
|   |   |-- app.js
|   |   `-- server.js
|   |-- tests/
|   |   |-- integration/
|   |   `-- unit/
|   |-- uploads/movies/
|   |-- .env.example
|   `-- package.json
|-- frontend/
|   |-- public/
|   |-- src/
|   |   |-- assets/
|   |   |-- components/
|   |   |   |-- admin/
|   |   |   |-- booking/
|   |   |   |-- common/
|   |   |   |-- layout/
|   |   |   |-- movies/
|   |   |   `-- payment/
|   |   |-- hooks/
|   |   |-- pages/
|   |   |-- routes/
|   |   |-- services/
|   |   |-- store/slices/
|   |   `-- utils/
|   |-- tests/
|   |-- .env.example
|   |-- index.html
|   `-- package.json
|-- docs/
`-- scripts/
```

## Backend Setup

```powershell
cd backend
npm install
Copy-Item .env.example .env
cd ..
npm start
```

`npm start` from the repository root starts the backend. The frontend is started separately from `frontend` with `npm run dev`.

Set `MONGODB_URI` in `backend/.env` to your MongoDB Atlas connection string before starting the backend. No demo movie/theatre/show seed is provided; TMDB discovery is read-only and does not create or delete MongoDB movies or show records. Admin-created scheduled shows may create/update the referenced MongoDB movie from TMDB details.

## Frontend Setup

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

## Render Deployment

Deploy the backend and frontend as separate Render services:

1. **Backend Web Service:** set the repository root directory to `backend`, build command to `npm install`, and start command to `npm start`. Configure `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL`, `OWNER_EMAIL`, `GOOGLE_CLIENT_ID`, and `TMDB_ACCESS_TOKEN` in Render's environment settings. Set `TMDB_REGION` and `TMDB_LANGUAGE` if the defaults (`IN` and `en-US`) should differ. Set `NOMINATIM_USER_AGENT` to your deployed application identity and optionally `NOMINATIM_CONTACT_EMAIL`; no provider key is needed. Set `NODE_ENV=production`; let Render provide `PORT`. Add email/SMS provider variables only if those account flows are enabled.
2. **Frontend Static Site:** set the root directory to `frontend`, build command to `npm install && npm run build`, and publish directory to `dist`. Set `VITE_API_URL` to the backend URL with `/api` appended (for example, `https://your-api.onrender.com/api`) and `VITE_GOOGLE_CLIENT_ID` before building.
3. Set backend `CLIENT_URL` to the deployed frontend's exact origin (scheme and hostname, no path), then redeploy the backend and frontend. Do not put `TMDB_ACCESS_TOKEN`, MongoDB credentials, or JWT secrets in frontend variables.
