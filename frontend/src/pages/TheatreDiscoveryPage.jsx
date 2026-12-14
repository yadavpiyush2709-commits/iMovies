import React, { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  fetchVerifiedTheatre,
  fetchVerifiedTheatres,
  searchDiscoveredTheatres,
} from "../services/theatreApi";

const EMPTY_FILTERS = { city: "", area: "", postalCode: "" };

function formatAddress(address = {}) {
  return [
    address.street,
    address.area,
    address.city,
    address.state,
    address.postalCode,
    address.country,
  ].filter(Boolean).join(", ");
}

function formatIndiaDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const dateParts = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
}

function getLocationMapUrl(location) {
  const { latitude, longitude } = location || {};
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) return "";
  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=16/${latitude}/${longitude}`;
}

function getBookingUrl(show, city) {
  const params = new URLSearchParams({ showId: String(show._id) });
  const date = formatIndiaDate(show.startTime);
  if (date) params.set("date", date);
  if (city) params.set("city", city);
  return `/book/${encodeURIComponent(show.movie._id)}?${params.toString()}`;
}

function VerifiedTheatreCard({ theatre }) {
  return (
    <article className="theatre-directory-card">
      {theatre.images?.[0] && (
        <img className="theatre-directory-image" src={theatre.images[0]} alt="" loading="lazy" />
      )}
      <div className="theatre-directory-card-copy">
        <span className="theatre-status-badge is-verified">Verified partner</span>
        <h3>{theatre.name}</h3>
        <p>{formatAddress(theatre.address)}</p>
        {theatre.bookable && <span className="theatre-booking-badge">Upcoming bookable shows</span>}
        <Link className="button button-subtle" to={`/theatres/${theatre._id}`}>
          Theatre details and showtimes
        </Link>
      </div>
    </article>
  );
}

function DiscoveredTheatreCard({ theatre }) {
  return (
    <article className="theatre-directory-card is-discovered">
      <div className="theatre-directory-card-copy">
        <span className="theatre-status-badge">Discovered · unverified</span>
        <h3>{theatre.name}</h3>
        <p>{theatre.address || "Address details were not provided by OpenStreetMap."}</p>
        {theatre.location && (
          <p className="theatre-coordinates">
            {theatre.location.latitude}, {theatre.location.longitude}
          </p>
        )}
        {theatre.sourceUrl && (
          <a
            className="text-button"
            href={theatre.sourceUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            View OpenStreetMap record
          </a>
        )}
        <span className="theatre-unbookable-note">Discovery results are not verified partners and cannot be booked.</span>
      </div>
    </article>
  );
}

export function TheatreDiscoveryPage() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [verifiedTheatres, setVerifiedTheatres] = useState([]);
  const [verifiedLoading, setVerifiedLoading] = useState(true);
  const [verifiedError, setVerifiedError] = useState("");
  const [discoveredTheatres, setDiscoveredTheatres] = useState([]);
  const [discoveryLoading, setDiscoveryLoading] = useState(false);
  const [discoveryError, setDiscoveryError] = useState("");
  const [searched, setSearched] = useState(false);
  const verifiedRequest = useRef(0);
  const discoveryRequest = useRef(0);

  async function loadVerified(searchFilters = EMPTY_FILTERS) {
    const requestId = ++verifiedRequest.current;
    setVerifiedLoading(true);
    setVerifiedError("");
    try {
      const theatres = await fetchVerifiedTheatres(searchFilters);
      if (requestId === verifiedRequest.current) setVerifiedTheatres(theatres);
    } catch (error) {
      if (requestId === verifiedRequest.current) setVerifiedError(error.message);
    } finally {
      if (requestId === verifiedRequest.current) setVerifiedLoading(false);
    }
  }

  useEffect(() => {
    loadVerified();
  }, []);

  function updateFilter(event) {
    const { name, value } = event.target;
    setFilters((current) => ({ ...current, [name]: value }));
  }

  async function search(event) {
    event.preventDefault();
    if (!filters.city.trim() && !filters.area.trim() && !filters.postalCode.trim()) {
      setDiscoveryError("Enter a city, area or six-digit PIN code.");
      return;
    }
    if (filters.postalCode && !/^\d{6}$/.test(filters.postalCode.trim())) {
      setDiscoveryError("PIN code must contain six digits.");
      return;
    }

    setSearched(true);
    const requestId = ++discoveryRequest.current;
    setDiscoveryLoading(true);
    setDiscoveryError("");
    setDiscoveredTheatres([]);
    await Promise.all([
      loadVerified(filters),
      searchDiscoveredTheatres(filters)
        .then((result) => {
          if (requestId === discoveryRequest.current) setDiscoveredTheatres(result.theatres);
        })
        .catch((error) => {
          if (requestId === discoveryRequest.current) setDiscoveryError(error.message);
        }),
    ]);
    if (requestId === discoveryRequest.current) setDiscoveryLoading(false);
  }

  return (
    <main className="theatre-page">
      <header className="theatre-page-heading">
        <span className="section-kicker">CINEMAS ACROSS INDIA</span>
        <h1>Find your <em>theatre.</em></h1>
        <p>Search verified partners for real showtimes, or browse OpenStreetMap discoveries that still need partner verification.</p>
        <Link className="text-button" to="/cinema-directory">Browse owner-supplied cinema schedules (unverified)</Link>
      </header>

      <form className="theatre-search-form" onSubmit={search}>
        <label>
          City
          <input name="city" value={filters.city} onChange={updateFilter} placeholder="Pune" autoComplete="address-level2" />
        </label>
        <label>
          Area
          <input name="area" value={filters.area} onChange={updateFilter} placeholder="Koregaon Park" />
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
            placeholder="411001"
            inputMode="numeric"
            autoComplete="postal-code"
          />
        </label>
        <button className="button button-primary" type="submit" disabled={discoveryLoading}>
          {discoveryLoading ? "Searching..." : "Search theatres"}
        </button>
      </form>

      {discoveryError && <p className="theatre-service-error" role="alert">{discoveryError}</p>}

      <section className="theatre-directory-section">
        <div className="theatre-section-heading">
          <div>
            <span className="section-kicker">BOOKING PARTNERS</span>
            <h2>Verified theatres</h2>
          </div>
          <span>Only real partner records and showtimes are bookable.</span>
        </div>
        {verifiedLoading ? (
          <p className="theatre-state" role="status">Loading verified theatres...</p>
        ) : verifiedError ? (
          <div className="theatre-state is-error" role="alert">
            <p>{verifiedError}</p>
            <button type="button" className="text-button" onClick={() => loadVerified(searched ? filters : EMPTY_FILTERS)}>Try again</button>
          </div>
        ) : verifiedTheatres.length ? (
          <div className="theatre-directory-grid">
            {verifiedTheatres.map((theatre) => <VerifiedTheatreCard key={theatre._id} theatre={theatre} />)}
          </div>
        ) : (
          <div className="theatre-state">No verified partner theatres match this search.</div>
        )}
      </section>

      {searched && (
        <section className="theatre-directory-section discovered-section">
          <div className="theatre-section-heading">
            <div>
              <span className="section-kicker">OPENSTREETMAP CONTRIBUTORS</span>
              <h2>Discovered locations</h2>
            </div>
            <span>Third-party listings are not verified or bookable.</span>
          </div>
          <p className="theatre-provider-limitation">
            OpenStreetMap coverage varies by city and may be incomplete. Results are not a complete theatre directory.
          </p>
          {discoveryLoading ? (
            <p className="theatre-state" role="status">Searching OpenStreetMap...</p>
          ) : discoveredTheatres.length ? (
            <>
              <div className="theatre-directory-grid">
                {discoveredTheatres.map((theatre) => <DiscoveredTheatreCard key={theatre.id} theatre={theatre} />)}
              </div>
              <p className="theatre-attribution">© OpenStreetMap contributors</p>
            </>
          ) : !discoveryError ? (
            <div className="theatre-state">No cinema locations were returned for this search.</div>
          ) : null}
        </section>
      )}
    </main>
  );
}

export function TheatreDetailsPage() {
  const { theatreId } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const detailsRequest = useRef(0);

  async function load() {
    const requestId = ++detailsRequest.current;
    setLoading(true);
    setError("");
    try {
      const details = await fetchVerifiedTheatre(theatreId);
      if (requestId === detailsRequest.current) setData(details);
    } catch (loadError) {
      if (requestId === detailsRequest.current) setError(loadError.message);
    } finally {
      if (requestId === detailsRequest.current) setLoading(false);
    }
  }

  useEffect(() => {
    load();
    return () => { detailsRequest.current += 1; };
  }, [theatreId]);

  if (loading) {
    return <main className="theatre-page"><p className="theatre-state" role="status">Loading theatre details...</p></main>;
  }
  if (error || !data?.theatre) {
    return (
      <main className="theatre-page">
        <div className="theatre-state is-error" role="alert">
          <p>{error || "Verified theatre details are unavailable."}</p>
          <button type="button" className="text-button" onClick={load}>Try again</button>
        </div>
      </main>
    );
  }

  const { theatre, screens, shows } = data;
  const locationMapUrl = getLocationMapUrl(theatre.location);
  return (
    <main className="theatre-page theatre-details-page">
      <Link className="text-button" to="/theatres">← All theatres</Link>
      <header className="theatre-page-heading">
        <span className="theatre-status-badge is-verified">Verified partner</span>
        <h1>{theatre.name}</h1>
        <p>{formatAddress(theatre.address)}</p>
        {locationMapUrl && (
          <a className="text-button" href={locationMapUrl} target="_blank" rel="noopener noreferrer">
            Open theatre location map
          </a>
        )}
        {theatre.description && <p>{theatre.description}</p>}
        {theatre.contactPhone && <p>Contact: {theatre.contactPhone}</p>}
      </header>

      <section className="theatre-directory-section">
        <div className="theatre-section-heading">
          <div><span className="section-kicker">THEATRE LAYOUT</span><h2>Screens</h2></div>
        </div>
        {screens.length ? (
          <div className="theatre-screen-list">
            {screens.map((screen) => (
              <article className="theatre-screen-card" key={screen._id}>
                <strong>{screen.name}</strong>
                <span>
                  {screen.screenType.replaceAll("_", " ")} · {screen.totalRows} rows
                  {Number.isInteger(screen.totalSeats)
                    ? ` · ${screen.totalSeats} active seats configured`
                    : ` · up to ${screen.seatsPerRow} seats per row`}
                </span>
              </article>
            ))}
          </div>
        ) : <p className="theatre-state">No active screens are listed.</p>}
      </section>

      <section className="theatre-directory-section">
        <div className="theatre-section-heading">
          <div><span className="section-kicker">LIVE PARTNER AVAILABILITY</span><h2>Upcoming showtimes</h2></div>
        </div>
        {shows.length ? (
          <div className="theatre-show-list">
            {shows.map((show) => (
              <article className="theatre-show-card" key={show._id}>
                <div>
                  <strong>{show.movie?.title || "Movie title unavailable"}</strong>
                  <span>{show.screen?.name} · {show.format} · {show.language}</span>
                  <span>{new Intl.DateTimeFormat("en-IN", {
                    timeZone: "Asia/Kolkata",
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(show.startTime))}</span>
                  <span>
                    Regular ₹{show.seatPricing.regular} · Premium ₹{show.seatPricing.premium} · Recliner ₹{show.seatPricing.recliner}
                  </span>
                </div>
                {show.movie?._id && (
                  <Link
                    className="button button-primary"
                    to={getBookingUrl(show, theatre.address?.city)}
                  >
                    Choose seats
                  </Link>
                )}
              </article>
            ))}
          </div>
        ) : (
          <p className="theatre-state">No upcoming bookable shows are scheduled at this verified theatre.</p>
        )}
      </section>
    </main>
  );
}
