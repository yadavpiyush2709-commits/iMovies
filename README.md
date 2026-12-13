# Tesseract Films - Cinema Booking System

Full-stack MERN cinema booking application for browsing movies, choosing shows and seats, making bookings, and managing theatre operations.

## Frontend Experience

The React/Vite frontend includes a responsive cinema storefront, TMDB-powered movie discovery, searchable movie categories, movie details, real theatre/showtime and seat-lock APIs, booking history, account pages, and a management dashboard. The TMDB catalogue is read-only and separate from MongoDB show inventory; imported discovery titles do not create or imply bookable shows.

Movie records served by MongoDB retain their existing IDs and show relationships. TMDB records use client-side `tmdb-<id>` identifiers unless a matching local movie exists; no TMDB discovery request writes movie or show records. Unmatched local records remain stored and are shown in the public catalogue only when an actual available show references them. Ticket actions are enabled only for actual show records returned by the theatre API. Online payment and booking confirmation remain disabled. The management dashboard must not be used to manage live cinema data unless its server-side authorization and data integrations have been verified.

Start the frontend from the `frontend` folder with `npm run dev`. Routes include `/`, `/movies`, `/movies/:movieId`, `/book/:movieId`, `/my-bookings`, `/sign-in`, and `/admin`.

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

Set `MONGODB_URI` in `backend/.env` to your MongoDB Atlas connection string before starting the backend. No demo movie seed is provided; TMDB discovery is read-only and does not create, update, or delete MongoDB movies or show records.

## Frontend Setup

```powershell
cd frontend
npm install
Copy-Item .env.example .env
npm run dev
```

## Render Deployment

Deploy the backend and frontend as separate Render services:

1. **Backend Web Service:** set the repository root directory to `backend`, build command to `npm install`, and start command to `npm start`. Configure `MONGODB_URI`, `JWT_SECRET`, `CLIENT_URL`, and `TMDB_ACCESS_TOKEN` in Render's environment settings. Set `TMDB_REGION` and `TMDB_LANGUAGE` if the defaults (`IN` and `en-US`) should differ. Set `NODE_ENV=production`; let Render provide `PORT`. Add email/SMS provider variables only if those account flows are enabled.
2. **Frontend Static Site:** set the root directory to `frontend`, build command to `npm install && npm run build`, and publish directory to `dist`. Set `VITE_API_URL` to the backend URL with `/api` appended (for example, `https://your-api.onrender.com/api`) before building.
3. Set backend `CLIENT_URL` to the deployed frontend's exact origin (scheme and hostname, no path), then redeploy the backend and frontend. Do not put `TMDB_ACCESS_TOKEN`, MongoDB credentials, or JWT secrets in frontend variables.
