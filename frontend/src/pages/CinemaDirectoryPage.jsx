import React, { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  fetchCinemaDirectoryAttractions,
  fetchCinemaDirectoryMovieShowtimes,
  fetchCinemaDirectoryMovies,
  fetchCinemaDirectoryVenue,
  fetchCinemaDirectoryVenues,
} from "../services/theatreApi";

const INITIAL_FILTERS = {
  q: "",
  city: "",
  area: "",
  postalCode: "",
  venueType: "",
  date: "",
  movie: "",
  language: "",
  format: "",
};

function formatDate(value) {
  const date = new Date(`${value}T12:00:00+05:30`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "long",
  }).format(date);
}

function directoryTitle(showtime) {
  return showtime.movie?.listingTitle ||
    showtime.movie?.tmdbTitle ||
    showtime.attraction?.name ||
    "Unlisted title";
}

function useDirectoryLoad(loadCallback, dependencies) {
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);

  useEffect(() => {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError("");
    loadCallback()
      .then((value) => {
        if (currentRequest === requestId.current) setResult(value);
      })
      .catch((loadError) => {
        if (currentRequest === requestId.current) setError(loadError.message);
      })
      .finally(() => {
        if (currentRequest === requestId.current) setLoading(false);
      });
    return () => { requestId.current += 1; };
  }, dependencies);

  return { result, loading, error };
}

function DirectoryDisclaimer() {
  return (
    <aside className="directory-disclaimer" role="note">
      <strong>Owner-supplied · unverified · not bookable</strong>
      <span>
        Venue names, addresses and schedules were manually provided and have not been independently confirmed.
        No screen, seat, price or availability data was supplied.
      </span>
    </aside>
  );
}

function DirectoryShowtimeList({ showtimes }) {
  if (!showtimes.length) {
    return <p className="directory-empty">No supplied schedule entries match these filters.</p>;
  }
  const groupedByDate = new Map();
  for (const showtime of showtimes) {
    if (!groupedByDate.has(showtime.scheduleDate)) groupedByDate.set(showtime.scheduleDate, []);
    groupedByDate.get(showtime.scheduleDate).push(showtime);
  }
  return (
    <div className="directory-schedule">
      {[...groupedByDate.entries()].map(([date, entries]) => (
        <section className="directory-date-group" key={date}>
          <h3>{formatDate(date)}</h3>
          <div className="directory-showtime-grid">
            {entries.map((showtime) => (
              <article className="directory-showtime-card" key={showtime._id}>
                <div>
                  <strong>{directoryTitle(showtime)}</strong>
                  <span>{showtime.timeOfDay} IST · {showtime.language} · {showtime.displayFormat}</span>
                  {showtime.screeningTechnology?.length > 0 && (
                    <small>{showtime.screeningTechnology.join(" · ")}</small>
                  )}
                  {showtime.venue?.name && (
                    <Link to={`/cinema-directory/${showtime.venue.slug}`}>{showtime.venue.name}</Link>
                  )}
                </div>
                <span className="directory-not-bookable">Not bookable</span>
                {showtime.targetType === "movie" && showtime.venue?.venueType === "cinema" && (
                  <Link
                    className="button button-subtle directory-seat-link"
                    to={`/cinema-directory/book/${encodeURIComponent(showtime.key || showtime.recordKey || showtime._id)}`}
                  >
                    Select application seats
                  </Link>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

export function CinemaDirectoryPage() {
  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [venues, setVenues] = useState([]);
  const [movies, setMovies] = useState([]);
  const [attractions, setAttractions] = useState([]);
  const [pageData, setPageData] = useState({ page: 1, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searched, setSearched] = useState(false);
  const requestId = useRef(0);

  async function loadOptions() {
    try {
      const [movieData, attractionData] = await Promise.all([
        fetchCinemaDirectoryMovies(),
        fetchCinemaDirectoryAttractions(),
      ]);
      setMovies(movieData.movies);
      setAttractions(attractionData);
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  async function loadVenues(nextFilters = INITIAL_FILTERS) {
    const currentRequest = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const data = await fetchCinemaDirectoryVenues(nextFilters);
      if (currentRequest === requestId.current) {
        setVenues(data.venues);
        setPageData({ page: data.page, totalPages: data.totalPages });
      }
    } catch (loadError) {
      if (currentRequest === requestId.current) setError(loadError.message);
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }

  useEffect(() => {
    loadOptions();
    loadVenues();
    return () => { requestId.current += 1; };
  }, []);

  function updateFilter(event) {
    const { name, value } = event.target;
    setFilters((current) => ({ ...current, [name]: value }));
  }

  async function submit(event) {
    event.preventDefault();
    if (filters.postalCode && !/^\d{6}$/.test(filters.postalCode)) {
      setError("PIN code must contain six digits.");
      return;
    }
    setSearched(true);
    await loadVenues({ ...filters, page: 1 });
  }

  async function changePage(page) {
    await loadVenues({ ...filters, page });
  }

  return (
    <main className="theatre-page cinema-directory-page">
      <header className="theatre-page-heading">
        <span className="section-kicker">JAIPUR CINEMA DIRECTORY</span>
        <h1>Local cinema, <em>clearly listed.</em></h1>
        <p>Search the supplied venue directory and dated schedules. Results are separate from verified booking partners.</p>
      </header>
      <DirectoryDisclaimer />

      <form className="theatre-search-form directory-search-form" onSubmit={submit}>
        <label>
          Search cinema or movie
          <input name="q" value={filters.q} onChange={updateFilter} placeholder="Rajmandir, Dune..." />
        </label>
        <label>
          City
          <input name="city" value={filters.city} onChange={updateFilter} placeholder="Jaipur" />
        </label>
        <label>
          Area
          <input name="area" value={filters.area} onChange={updateFilter} placeholder="C Scheme" />
        </label>
        <label>
          PIN code
          <input
            name="postalCode"
            value={filters.postalCode}
            onChange={(event) => setFilters((current) => ({
              ...current,
              postalCode: event.target.value.replace(/\D/g, "").slice(0, 6),
            }))}
            placeholder="302001"
            inputMode="numeric"
            autoComplete="postal-code"
          />
        </label>
        <label>
          Schedule date
          <input type="date" name="date" value={filters.date} onChange={updateFilter} />
        </label>
        <label>
          Movie
          <select name="movie" value={filters.movie} onChange={updateFilter}>
            <option value="">All listed movies</option>
            {movies.map((movie) => (
              <option value={movie.tmdbId} key={movie.tmdbId}>{movie.listingTitle}</option>
            ))}
          </select>
        </label>
        <label>
          Venue type
          <select name="venueType" value={filters.venueType} onChange={updateFilter}>
            <option value="">All venues</option>
            <option value="cinema">Cinema</option>
            <option value="entertainment">Entertainment</option>
          </select>
        </label>
        <label>
          Language
          <input name="language" value={filters.language} onChange={updateFilter} placeholder="Hindi" />
        </label>
        <label>
          Format
          <input name="format" value={filters.format} onChange={updateFilter} placeholder="IMAX 2D" />
        </label>
        <button className="button button-primary" type="submit" disabled={loading}>
          {loading ? "Searching..." : "Search directory"}
        </button>
      </form>

      {error && <p className="theatre-service-error" role="alert">{error}</p>}
      <section className="theatre-directory-section">
        <div className="theatre-section-heading">
          <div><span className="section-kicker">OWNER-SUPPLIED LOCATIONS</span><h2>Cinemas and venues</h2></div>
          <span>{venues.length} shown · unverified and not bookable</span>
        </div>
        {loading ? (
          <p className="theatre-state" role="status">Loading directory...</p>
        ) : venues.length ? (
          <div className="theatre-directory-grid">
            {venues.map((venue) => (
              <article className="theatre-directory-card" key={venue._id}>
                {venue.images?.[0] && <img className="theatre-directory-image" src={venue.images[0]} alt="" loading="lazy" />}
                <div className="theatre-directory-card-copy">
                  <span className="theatre-status-badge">Unverified · not bookable</span>
                  <h3>{venue.name}</h3>
                  <p>{venue.addressLine}, {venue.area}, {venue.city}, {venue.state} {venue.postalCode}</p>
                  <p>{venue.showtimeCount || 0} supplied schedule entries · {[...(venue.languages || [])].join(", ") || "No language data"}</p>
                  <Link className="button button-subtle" to={`/cinema-directory/${venue.slug}`}>
                    Venue details and schedule
                  </Link>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="theatre-state">
            {searched ? "No owner-supplied locations match these filters." : "No directory locations are available."}
          </div>
        )}
        {pageData.totalPages > 1 && (
          <nav className="directory-pagination" aria-label="Directory pages">
            <button type="button" className="button button-subtle" disabled={loading || pageData.page <= 1} onClick={() => changePage(pageData.page - 1)}>
              Previous
            </button>
            <span>Page {pageData.page} of {pageData.totalPages}</span>
            <button type="button" className="button button-subtle" disabled={loading || pageData.page >= pageData.totalPages} onClick={() => changePage(pageData.page + 1)}>
              Next
            </button>
          </nav>
        )}
      </section>

      <section className="theatre-directory-section">
        <div className="theatre-section-heading">
          <div><span className="section-kicker">MOVIES IN THIS DIRECTORY</span><h2>Movie schedules</h2></div>
          <span>TMDB identities do not verify local showtimes.</span>
        </div>
        <div className="directory-movie-grid">
          {movies.map((movie) => (
            <Link className="directory-movie-card" to={`/cinema-directory/movies/${movie.tmdbId}`} key={movie.tmdbId}>
              {movie.posterUrl && <img src={movie.posterUrl} alt="" loading="lazy" />}
              <span><strong>{movie.listingTitle}</strong><small>{movie.showtimeCount} supplied schedule entries</small></span>
            </Link>
          ))}
          {!movies.length && <p className="directory-empty">No owner-supplied movie schedules are available.</p>}
        </div>
      </section>

      <section className="theatre-directory-section">
        <div className="theatre-section-heading">
          <div><span className="section-kicker">NON-CINEMA LISTINGS</span><h2>Entertainment attractions</h2></div>
          <span>Not included in movie booking.</span>
        </div>
        <div className="directory-attraction-grid">
          {attractions.map((attraction) => (
            <article className="directory-attraction-card" key={attraction.slug}>
              <span className="theatre-status-badge">Unverified · not bookable</span>
              <h3>{attraction.name}</h3>
              <p>{attraction.language} · {attraction.format}</p>
              {attraction.venue && <Link to={`/cinema-directory/${attraction.venue.slug}`}>{attraction.venue.name}</Link>}
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}

export function CinemaDirectoryVenuePage() {
  const { slug } = useParams();
  const { result, loading, error } = useDirectoryLoad(
    () => fetchCinemaDirectoryVenue(slug),
    [slug],
  );
  if (loading) return <main className="theatre-page"><p className="theatre-state">Loading venue details...</p></main>;
  if (error || !result?.venue) {
    return <main className="theatre-page"><p className="theatre-state is-error" role="alert">{error || "Directory venue not found."}</p></main>;
  }
  const { venue, showtimes } = result;
  const hasCoordinates = Number.isFinite(venue.location?.latitude) && Number.isFinite(venue.location?.longitude);
  const mapUrl = hasCoordinates
    ? `https://www.openstreetmap.org/?mlat=${venue.location.latitude}&mlon=${venue.location.longitude}#map=16/${venue.location.latitude}/${venue.location.longitude}`
    : "";
  return (
    <main className="theatre-page cinema-directory-page">
      <Link className="text-button" to="/cinema-directory">← All directory locations</Link>
      <header className="theatre-page-heading">
        <span className="theatre-status-badge">Owner-supplied · unverified</span>
        <h1>{venue.name}</h1>
        <p>{venue.addressLine}, {venue.area}, {venue.city}, {venue.state} {venue.postalCode}</p>
        {mapUrl && <a className="text-button" href={mapUrl} target="_blank" rel="noopener noreferrer">Open location map</a>}
      </header>
      <DirectoryDisclaimer />
      <section className="theatre-directory-section">
        <div className="theatre-section-heading">
          <div><span className="section-kicker">SUPPLIED LOCAL SCHEDULE</span><h2>Listed times</h2></div>
          <span>No screens, seats or prices were supplied.</span>
        </div>
        <DirectoryShowtimeList showtimes={showtimes} />
      </section>
    </main>
  );
}

export function CinemaDirectoryMoviePage() {
  const { tmdbId } = useParams();
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  useEffect(() => {
    let active = true;
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    fetchCinemaDirectoryMovieShowtimes(tmdbId)
      .then((data) => { if (active && id === requestId.current) setResult(data); })
      .catch((loadError) => { if (active && id === requestId.current) setError(loadError.message); })
      .finally(() => { if (active && id === requestId.current) setLoading(false); });
    return () => { active = false; };
  }, [tmdbId]);

  if (loading) return <main className="theatre-page"><p className="theatre-state">Loading movie schedule...</p></main>;
  if (error || !result?.movie) {
    return <main className="theatre-page"><p className="theatre-state is-error" role="alert">{error || "Directory movie not found."}</p></main>;
  }
  return (
    <main className="theatre-page cinema-directory-page">
      <Link className="text-button" to="/cinema-directory">← Cinema directory</Link>
      <header className="directory-movie-heading">
        {result.movie.posterUrl && <img src={result.movie.posterUrl} alt="" />}
        <div>
          <span className="theatre-status-badge">Schedule unverified · not bookable</span>
          <h1>{result.movie.listingTitle}</h1>
          <p>Movie identity from TMDB. Local showtimes are owner-supplied and have not been verified.</p>
          <span>{result.movie.originalLanguage?.toUpperCase()} · {result.movie.releaseDate}</span>
        </div>
      </header>
      <DirectoryDisclaimer />
      <section className="theatre-directory-section">
        <div className="theatre-section-heading">
          <div><span className="section-kicker">SUPPLIED LOCAL SCHEDULE</span><h2>Jaipur showtimes</h2></div>
          <span>No prices, seats or availability claims.</span>
        </div>
        <DirectoryShowtimeList showtimes={result.showtimes} />
      </section>
    </main>
  );
}
