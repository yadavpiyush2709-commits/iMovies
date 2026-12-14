import React, { useEffect, useMemo, useState } from "react";
import {
  cancelAdminDirectoryBooking,
  cancelAdminDirectoryShowtime,
  createAdminDirectoryShowtime,
  createAdminDirectoryVenue,
  fetchAdminDirectoryShowtimes,
  deleteAdminDirectoryPricing,
  fetchAdminDirectoryPricing,
  fetchAdminDirectoryBookings,
  fetchAdminDirectoryLayout,
  fetchAdminDirectoryVenues,
  fetchCinemaDirectoryAttractions,
  fetchCinemaDirectoryMovies,
  fetchCinemaDirectoryVenues,
  saveAdminDirectoryPricing,
  saveAdminDirectoryLayout,
  resetAdminDirectoryLayout,
  setAdminDirectoryVenueStatus,
  updateAdminDirectoryShowtime,
  updateAdminDirectoryVenue,
} from "../services/theatreApi";

const EMPTY_VENUE = {
  slug: "",
  name: "",
  venueType: "cinema",
  area: "",
  addressLine: "",
  city: "",
  state: "",
  postalCode: "",
  images: "",
  latitude: "",
  longitude: "",
};

const EMPTY_SHOWTIME = {
  targetType: "movie",
  targetId: "",
  scheduleDate: "",
  timeOfDay: "",
  language: "",
  format: "",
  displayFormat: "",
  screeningTechnology: "",
};
const EMPTY_PRICING = {
  venueSlug: "*",
  movieTmdbId: "*",
  scheduleDate: "",
  format: "*",
  seatCategory: "regular",
  price: "220",
  convenienceFeeFlat: "18",
  convenienceFeeRate: "0",
  taxRate: "0",
};
const DEFAULT_LAYOUT = { rows: "8", seatsPerRow: "12", regularRows: "3", premiumRows: "3" };

function showtimeTitle(showtime) {
  return showtime.movie?.listingTitle ||
    showtime.movie?.tmdbTitle ||
    showtime.attraction?.name ||
    "Unlisted title";
}

function venueDraftFrom(venue) {
  return {
    name: venue.name || "",
    area: venue.area || "",
    addressLine: venue.addressLine || "",
    city: venue.city || "",
    state: venue.state || "",
    postalCode: venue.postalCode || "",
    images: (venue.images || []).join(", "),
    latitude: venue.location?.latitude ?? "",
    longitude: venue.location?.longitude ?? "",
  };
}

function showtimeDraftFrom(showtime) {
  return {
    scheduleDate: showtime.scheduleDate,
    timeOfDay: showtime.timeOfDay,
    language: showtime.language,
    format: showtime.format,
    displayFormat: showtime.displayFormat,
    screeningTechnology: (showtime.screeningTechnology || []).join(", "),
  };
}

export default function AdminCinemaDirectoryManagement({ token }) {
  const [venues, setVenues] = useState([]);
  const [movies, setMovies] = useState([]);
  const [attractions, setAttractions] = useState([]);
  const [showtimes, setShowtimes] = useState([]);
  const [publicVenues, setPublicVenues] = useState([]);
  const [pricingRules, setPricingRules] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [selectedVenueId, setSelectedVenueId] = useState("");
  const [venueDraft, setVenueDraft] = useState(EMPTY_VENUE);
  const [isNewVenue, setIsNewVenue] = useState(false);
  const [showtimeDraft, setShowtimeDraft] = useState(EMPTY_SHOWTIME);
  const [pricingDraft, setPricingDraft] = useState(EMPTY_PRICING);
  const [layoutVenueSlug, setLayoutVenueSlug] = useState("");
  const [layoutDraft, setLayoutDraft] = useState(DEFAULT_LAYOUT);
  const [layoutIsCustom, setLayoutIsCustom] = useState(false);
  const [editingShowtimeId, setEditingShowtimeId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const selectedVenue = useMemo(
    () => venues.find((venue) => venue._id === selectedVenueId) || null,
    [venues, selectedVenueId],
  );
  const showtimeTargets = showtimeDraft.targetType === "movie" ? movies : attractions;

  async function loadShowtimes(venueId) {
    if (!venueId) {
      setShowtimes([]);
      return;
    }
    const records = await fetchAdminDirectoryShowtimes(token, venueId);
    setShowtimes(records);
  }

  async function loadAll() {
    setLoading(true);
    setError("");
    try {
      const [venueList, movieResult, attractionList, publicVenueResult, pricingList, bookingList] = await Promise.all([
        fetchAdminDirectoryVenues(token),
        fetchCinemaDirectoryMovies(),
        fetchCinemaDirectoryAttractions(),
        fetchCinemaDirectoryVenues(),
        fetchAdminDirectoryPricing(token),
        fetchAdminDirectoryBookings(token),
      ]);
      setVenues(venueList);
      setMovies(movieResult.movies);
      setAttractions(attractionList);
      setPublicVenues(publicVenueResult.venues);
      setPricingRules(pricingList);
      setBookings(bookingList);
      const firstCinema = publicVenueResult.venues.find((venue) => venue.venueType === "cinema");
      if (firstCinema && !layoutVenueSlug) {
        setLayoutVenueSlug(firstCinema.slug);
        const layout = await fetchAdminDirectoryLayout(token, firstCinema.slug);
        setLayoutDraft({
          rows: String(layout.rows),
          seatsPerRow: String(layout.seatsPerRow),
          regularRows: String(layout.regularRows),
          premiumRows: String(layout.premiumRows),
        });
        setLayoutIsCustom(!layout.estimated);
      }
      const selectedId = venueList.find((venue) => venue._id === selectedVenueId)?._id ||
        venueList[0]?._id || "";
      setSelectedVenueId(selectedId);
      const selected = venueList.find((venue) => venue._id === selectedId);
      if (selected && !isNewVenue) setVenueDraft(venueDraftFrom(selected));
      await loadShowtimes(selectedId);
    } catch (loadError) {
      setError(loadError.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [token]);

  async function selectVenue(event) {
    const venueId = event.target.value;
    const venue = venues.find((item) => item._id === venueId);
    setSelectedVenueId(venueId);
    setIsNewVenue(false);
    setVenueDraft(venue ? venueDraftFrom(venue) : EMPTY_VENUE);
    setEditingShowtimeId("");
    setShowtimeDraft(EMPTY_SHOWTIME);
    setError("");
    try {
      await loadShowtimes(venueId);
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  function updateVenueDraft(event) {
    const { name, value } = event.target;
    setVenueDraft((current) => ({ ...current, [name]: value }));
  }

  function updateShowtimeDraft(event) {
    const { name, value } = event.target;
    setShowtimeDraft((current) => ({
      ...current,
      [name]: value,
      ...(name === "targetType" ? { targetId: "" } : {}),
    }));
  }

  async function runAction(action, successMessage) {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(successMessage);
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setSaving(false);
    }
  }

  function venuePayload() {
    const payload = {
      name: venueDraft.name.trim(),
      area: venueDraft.area.trim(),
      addressLine: venueDraft.addressLine.trim(),
      city: venueDraft.city.trim(),
      state: venueDraft.state.trim(),
      postalCode: venueDraft.postalCode.trim(),
      images: venueDraft.images.split(",").map((image) => image.trim()).filter(Boolean),
      location: {
        latitude: venueDraft.latitude === "" ? null : Number(venueDraft.latitude),
        longitude: venueDraft.longitude === "" ? null : Number(venueDraft.longitude),
      },
    };
    if (isNewVenue) {
      payload.slug = venueDraft.slug.trim().toLowerCase();
      payload.venueType = venueDraft.venueType;
    }
    return payload;
  }

  async function saveVenue(event) {
    event.preventDefault();
    await runAction(async () => {
      if (isNewVenue) {
        const response = await createAdminDirectoryVenue(token, venuePayload());
        const list = await fetchAdminDirectoryVenues(token);
        setVenues(list);
        setSelectedVenueId(response.venue._id);
        setVenueDraft(venueDraftFrom(response.venue));
        setIsNewVenue(false);
        await loadShowtimes(response.venue._id);
      } else if (selectedVenue) {
        const response = await updateAdminDirectoryVenue(token, selectedVenue._id, venuePayload());
        setVenues((current) => current.map((venue) =>
          venue._id === response.venue._id ? response.venue : venue));
      }
    }, isNewVenue ? "Directory venue added as unverified." : "Directory venue updated.");
  }

  function startNewVenue() {
    setIsNewVenue(true);
    setVenueDraft(EMPTY_VENUE);
    setSelectedVenueId("");
    setShowtimes([]);
    setEditingShowtimeId("");
    setError("");
    setNotice("");
  }

  async function toggleVenueStatus() {
    if (!selectedVenue) return;
    await runAction(async () => {
      const response = await setAdminDirectoryVenueStatus(token, selectedVenue._id, {
        isActive: !selectedVenue.isActive,
      });
      setVenues((current) => current.map((venue) =>
        venue._id === response.venue._id ? response.venue : venue));
    }, selectedVenue.isActive ? "Directory venue deactivated." : "Directory venue activated.");
  }

  function showtimePayload() {
    const payload = {
      scheduleDate: showtimeDraft.scheduleDate,
      timeOfDay: showtimeDraft.timeOfDay,
      language: showtimeDraft.language.trim(),
      format: showtimeDraft.format.trim(),
      displayFormat: showtimeDraft.displayFormat.trim() || showtimeDraft.format.trim(),
      screeningTechnology: showtimeDraft.screeningTechnology
        .split(",").map((item) => item.trim()).filter(Boolean),
    };
    if (!editingShowtimeId) {
      payload.venueId = selectedVenueId;
      payload.targetType = showtimeDraft.targetType;
      payload.targetId = showtimeDraft.targetId;
    }
    return payload;
  }

  async function saveShowtime(event) {
    event.preventDefault();
    await runAction(async () => {
      if (editingShowtimeId) {
        await updateAdminDirectoryShowtime(token, editingShowtimeId, showtimePayload());
      } else {
        await createAdminDirectoryShowtime(token, showtimePayload());
      }
      await loadShowtimes(selectedVenueId);
      setEditingShowtimeId("");
      setShowtimeDraft(EMPTY_SHOWTIME);
    }, editingShowtimeId ? "Unverified schedule entry updated." : "Unverified schedule entry added.");
  }

  async function cancelShowtime(showtimeId) {
    if (!window.confirm("Cancel this unverified directory entry? It will not affect booking inventory.")) return;
    await runAction(async () => {
      await cancelAdminDirectoryShowtime(token, showtimeId);
      await loadShowtimes(selectedVenueId);
    }, "Directory schedule entry cancelled.");
  }

  function updatePricingDraft(event) {
    const { name, value } = event.target;
    setPricingDraft((current) => ({ ...current, [name]: value }));
  }

  async function savePricingRule(event) {
    event.preventDefault();
    await runAction(async () => {
      const body = {
        ...pricingDraft,
        scheduleDate: pricingDraft.scheduleDate || "*",
        price: Number(pricingDraft.price),
        convenienceFeeFlat: Number(pricingDraft.convenienceFeeFlat),
        convenienceFeeRate: Number(pricingDraft.convenienceFeeRate) / 100,
        taxRate: Number(pricingDraft.taxRate) / 100,
      };
      await saveAdminDirectoryPricing(token, body);
      setPricingRules(await fetchAdminDirectoryPricing(token));
    }, "Estimated pricing rule saved.");
  }

  async function removePricingRule(scopeKey) {
    await runAction(async () => {
      await deleteAdminDirectoryPricing(token, scopeKey);
      setPricingRules(await fetchAdminDirectoryPricing(token));
    }, "Pricing rule removed.");
  }

  async function changeLayoutVenue(event) {
    const slug = event.target.value;
    setLayoutVenueSlug(slug);
    setError("");
    try {
      const layout = await fetchAdminDirectoryLayout(token, slug);
      setLayoutDraft({
        rows: String(layout.rows),
        seatsPerRow: String(layout.seatsPerRow),
        regularRows: String(layout.regularRows),
        premiumRows: String(layout.premiumRows),
      });
      setLayoutIsCustom(!layout.estimated);
    } catch (loadError) {
      setError(loadError.message);
    }
  }

  async function saveLayout(event) {
    event.preventDefault();
    await runAction(async () => {
      const response = await saveAdminDirectoryLayout(token, {
        venueSlug: layoutVenueSlug,
        rows: Number(layoutDraft.rows),
        seatsPerRow: Number(layoutDraft.seatsPerRow),
        regularRows: Number(layoutDraft.regularRows),
        premiumRows: Number(layoutDraft.premiumRows),
      });
      setLayoutDraft({
        rows: String(response.layout.rows),
        seatsPerRow: String(response.layout.seatsPerRow),
        regularRows: String(response.layout.regularRows),
        premiumRows: String(response.layout.premiumRows),
      });
      setLayoutIsCustom(true);
    }, "Application seat layout updated.");
  }

  async function resetLayout() {
    await runAction(async () => {
      await resetAdminDirectoryLayout(token, layoutVenueSlug);
      setLayoutDraft(DEFAULT_LAYOUT);
      setLayoutIsCustom(false);
    }, "Application seat layout reset to defaults.");
  }

  async function cancelBooking(bookingNumber) {
    if (!window.confirm("Cancel this application booking? No external cinema reservation or payment is affected.")) return;
    await runAction(async () => {
      await cancelAdminDirectoryBooking(token, bookingNumber);
      setBookings(await fetchAdminDirectoryBookings(token));
    }, "Application booking cancelled.");
  }

  if (loading) {
    return <main className="admin-page"><p className="theatre-state" role="status">Loading directory management...</p></main>;
  }

  return (
    <main className="admin-page theatre-admin-page cinema-directory-admin">
      <header className="admin-heading">
        <div>
          <span className="section-kicker">ADMINISTRATION · DIRECTORY ONLY</span>
          <h1>Cinema directory <em>management.</em></h1>
          <p>These owner-supplied records remain unverified and cannot create bookable shows, screens, seats or prices.</p>
        </div>
      </header>
      <aside className="directory-disclaimer" role="note">
        <strong>Separate from verified theatre inventory</strong>
        <span>Changes here never create or modify a verified theatre, screen, seat, booking or ticket price.</span>
      </aside>
      {notice && <p className="inline-notice" role="status">{notice}</p>}
      {error && <p className="theatre-service-error" role="alert">{error}</p>}

      <section className="admin-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">APPLICATION SEAT MAPS</span><h2>Generated layout settings</h2></div>
          <span>Generated layout only; not a cinema-supplied seating plan.</span>
        </div>
        <form className="theatre-admin-form" onSubmit={saveLayout}>
          <div className="theatre-admin-form-grid">
            <label>
              Cinema
              <select value={layoutVenueSlug} onChange={changeLayoutVenue}>
                {publicVenues.filter((venue) => venue.venueType === "cinema").map((venue) => (
                  <option value={venue.slug} key={venue.slug}>{venue.name}</option>
                ))}
              </select>
            </label>
            {[
              ["rows", "Total rows (4–20)"],
              ["seatsPerRow", "Seats per row (4–24)"],
              ["regularRows", "Front regular rows"],
              ["premiumRows", "Middle premium rows"],
            ].map(([name, label]) => (
              <label key={name}>{label}<input type="number" min="1" name={name} value={layoutDraft[name]} onChange={(event) => setLayoutDraft((current) => ({ ...current, [name]: event.target.value }))} required /></label>
            ))}
          </div>
          <button type="submit" className="button button-primary" disabled={saving || !layoutVenueSlug}>Save layout</button>
          {layoutIsCustom && <button type="button" className="button button-subtle" disabled={saving} onClick={resetLayout}>Reset defaults</button>}
        </form>
      </section>

      <section className="admin-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">UNVERIFIED RECORDS</span><h2>Directory venues</h2></div>
          <button type="button" className="button button-subtle" onClick={startNewVenue}>Add venue</button>
        </div>
        <div className="theatre-admin-selected">
          <label>
            Select venue
            <select value={selectedVenueId} onChange={selectVenue}>
              <option value="">Select a venue</option>
              {venues.map((venue) => (
                <option value={venue._id} key={venue._id}>
                  {venue.name} · {venue.city}{venue.isActive ? "" : " · inactive"}
                </option>
              ))}
            </select>
          </label>
          {selectedVenue && (
            <div className="theatre-admin-status-actions">
              <span className="theatre-status-badge">Unverified</span>
              <button type="button" className="button button-subtle" disabled={saving} onClick={toggleVenueStatus}>
                {selectedVenue.isActive ? "Deactivate" : "Activate"}
              </button>
            </div>
          )}
        </div>
        <form className="theatre-admin-form" onSubmit={saveVenue}>
          <div className="theatre-admin-form-grid">
            {isNewVenue && (
              <>
                <label>Slug<input name="slug" value={venueDraft.slug} onChange={updateVenueDraft} required /></label>
                <label>
                  Venue type
                  <select name="venueType" value={venueDraft.venueType} onChange={updateVenueDraft}>
                    <option value="cinema">Cinema</option><option value="entertainment">Entertainment</option>
                  </select>
                </label>
              </>
            )}
            {[
              ["name", "Venue name"], ["area", "Area"], ["city", "City"], ["state", "State"],
              ["postalCode", "Six-digit PIN"], ["addressLine", "Full address"],
              ["images", "Image URLs (comma separated)"], ["latitude", "Latitude"],
              ["longitude", "Longitude"],
            ].map(([name, label]) => (
              <label className={name === "addressLine" || name === "images" ? "theatre-admin-wide" : ""} key={name}>
                {label}
                <input
                  name={name}
                  value={venueDraft[name]}
                  onChange={updateVenueDraft}
                  required={["name", "area", "city", "state", "postalCode", "addressLine"].includes(name)}
                  inputMode={name === "postalCode" ? "numeric" : name === "latitude" || name === "longitude" ? "decimal" : undefined}
                />
              </label>
            ))}
          </div>
          <button className="button button-primary" type="submit" disabled={saving || !isNewVenue && !selectedVenue}>
            {saving ? "Saving..." : isNewVenue ? "Add unverified venue" : "Save venue"}
          </button>
          {isNewVenue && <button className="button button-subtle" type="button" onClick={() => {
            setIsNewVenue(false);
            setSelectedVenueId(venues[0]?._id || "");
            setVenueDraft(venues[0] ? venueDraftFrom(venues[0]) : EMPTY_VENUE);
          }}>Cancel</button>}
        </form>
      </section>

      <section className="admin-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">APPLICATION RESERVATIONS</span><h2>Booking records</h2></div>
          <span>Separate from verified partner bookings.</span>
        </div>
        <div className="directory-pricing-rules">
          {bookings.map((booking) => (
            <article key={booking.bookingNumber}>
              <div>
                <strong>{booking.bookingNumber} · {booking.movie.title}</strong>
                <span>{booking.venue.name} · {booking.scheduleDate} {booking.timeOfDay} · {booking.seats.map((seat) => seat.code).join(", ")} · ₹{booking.totalAmount.toFixed(2)} estimated · {booking.bookingStatus}</span>
              </div>
              {booking.bookingStatus === "confirmed" && (
                <button type="button" className="text-button" disabled={saving} onClick={() => cancelBooking(booking.bookingNumber)}>
                  Cancel
                </button>
              )}
            </article>
          ))}
          {!bookings.length && <p className="directory-empty">No application booking records.</p>}
        </div>
      </section>

      <section className="admin-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">ESTIMATED TICKETS</span><h2>Pricing rules</h2></div>
          <span>Never represented as official cinema pricing.</span>
        </div>
        <form className="theatre-admin-form" onSubmit={savePricingRule}>
          <div className="theatre-admin-form-grid">
            <label>
              Cinema
              <select name="venueSlug" value={pricingDraft.venueSlug} onChange={updatePricingDraft}>
                <option value="*">All directory cinemas</option>
                {publicVenues.filter((venue) => venue.venueType === "cinema").map((venue) => (
                  <option value={venue.slug} key={venue.slug}>{venue.name}</option>
                ))}
              </select>
            </label>
            <label>
              Movie
              <select name="movieTmdbId" value={pricingDraft.movieTmdbId} onChange={updatePricingDraft}>
                <option value="*">All directory movies</option>
                {movies.map((movie) => <option value={movie.tmdbId} key={movie.tmdbId}>{movie.listingTitle}</option>)}
              </select>
            </label>
            <label>Show date (optional)<input type="date" name="scheduleDate" value={pricingDraft.scheduleDate} onChange={updatePricingDraft} /></label>
            <label>
              Format
              <select name="format" value={pricingDraft.format} onChange={updatePricingDraft}>
                {["*", "2D", "3D", "IMAX", "IMAX 2D", "4DX", "4DX 3D", "7D"].map((format) => (
                  <option value={format} key={format}>{format === "*" ? "All formats" : format}</option>
                ))}
              </select>
            </label>
            <label>
              Seat category
              <select name="seatCategory" value={pricingDraft.seatCategory} onChange={updatePricingDraft}>
                <option value="regular">Regular</option><option value="premium">Premium</option><option value="recliner">Recliner</option>
              </select>
            </label>
            {[
              ["price", "Estimated base fare (₹)"],
              ["convenienceFeeFlat", "Flat convenience fee (₹)"],
              ["convenienceFeeRate", "Convenience fee (%)"],
              ["taxRate", "Tax rate (%)"],
            ].map(([name, label]) => (
              <label key={name}>{label}<input type="number" min="0" step="0.01" name={name} value={pricingDraft[name]} onChange={updatePricingDraft} required /></label>
            ))}
          </div>
          <button type="submit" className="button button-primary" disabled={saving}>Save estimated pricing</button>
        </form>
        <div className="directory-pricing-rules">
          {pricingRules.map((rule) => (
            <article key={rule.scopeKey}>
              <div><strong>{rule.seatCategory} · {rule.format} · {rule.venueSlug} · {rule.movieTmdbId} · {rule.scheduleDate}</strong>
                <span>₹{rule.price} + ₹{rule.convenienceFeeFlat} fee · {((rule.taxRate || 0) * 100).toFixed(2)}% tax</span></div>
              <button type="button" className="text-button" disabled={saving} onClick={() => removePricingRule(rule.scopeKey)}>Remove</button>
            </article>
          ))}
          {!pricingRules.length && <p className="directory-empty">Default values are estimates; configure scoped rules here.</p>}
        </div>
      </section>

      <section className="admin-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">NON-BOOKABLE SCHEDULES</span><h2>Schedule entries</h2></div>
          <span>{showtimes.length} records · no price or seat inventory</span>
        </div>
        {!selectedVenue ? (
          <p className="directory-empty">Select or add a venue to manage its owner-supplied schedule.</p>
        ) : (
          <>
            <form className="theatre-admin-form" onSubmit={saveShowtime}>
              <div className="theatre-admin-form-grid">
                {!editingShowtimeId && (
                  <>
                    <label>
                      Listing type
                      <select name="targetType" value={showtimeDraft.targetType} onChange={updateShowtimeDraft}>
                        <option value="movie">Movie</option><option value="attraction">Attraction</option>
                      </select>
                    </label>
                    <label className="theatre-admin-wide">
                      Movie / attraction
                      <select name="targetId" value={showtimeDraft.targetId} onChange={updateShowtimeDraft} required>
                        <option value="">Choose a listing</option>
                        {showtimeTargets.map((target) => (
                          <option value={target._id} key={target._id}>
                            {target.listingTitle || target.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                )}
                <label>Local date<input type="date" name="scheduleDate" value={showtimeDraft.scheduleDate} onChange={updateShowtimeDraft} required /></label>
                <label>Local time (IST)<input type="time" name="timeOfDay" value={showtimeDraft.timeOfDay} onChange={updateShowtimeDraft} required /></label>
                <label>Language<input name="language" value={showtimeDraft.language} onChange={updateShowtimeDraft} required maxLength={50} /></label>
                <label>Format<input name="format" value={showtimeDraft.format} onChange={updateShowtimeDraft} required maxLength={50} /></label>
                <label>Display label<input name="displayFormat" value={showtimeDraft.displayFormat} onChange={updateShowtimeDraft} maxLength={120} /></label>
                <label>Technology notes<input name="screeningTechnology" value={showtimeDraft.screeningTechnology} onChange={updateShowtimeDraft} placeholder="Dolby Atmos, comma separated" /></label>
              </div>
              <button className="button button-primary" type="submit" disabled={saving}>
                {saving ? "Saving..." : editingShowtimeId ? "Save schedule edit" : "Add unverified schedule"}
              </button>
              {editingShowtimeId && (
                <button className="button button-subtle" type="button" onClick={() => {
                  setEditingShowtimeId("");
                  setShowtimeDraft(EMPTY_SHOWTIME);
                }}>Stop editing</button>
              )}
            </form>
            <div className="theatre-admin-show-list">
              {showtimes.map((showtime) => (
                <article className="theatre-admin-show directory-admin-show" key={showtime._id}>
                  <div>
                    <strong>{showtimeTitle(showtime)}</strong>
                    <span>{showtime.scheduleDate} · {showtime.timeOfDay} IST · {showtime.language} · {showtime.displayFormat}</span>
                    <span>{showtime.status === "cancelled" ? "Cancelled" : "Unverified · not bookable"}</span>
                  </div>
                  <div className="directory-admin-actions">
                    <button
                      type="button"
                      className="button button-subtle"
                      disabled={saving || showtime.status === "cancelled"}
                      onClick={() => {
                        setEditingShowtimeId(showtime._id);
                        setShowtimeDraft(showtimeDraftFrom(showtime));
                      }}
                    >Edit</button>
                    <button
                      type="button"
                      className="button button-subtle"
                      disabled={saving || showtime.status === "cancelled"}
                      onClick={() => cancelShowtime(showtime._id)}
                    >Cancel listing</button>
                  </div>
                </article>
              ))}
              {!showtimes.length && <p className="directory-empty">No directory schedule entries for this venue.</p>}
            </div>
          </>
        )}
      </section>
    </main>
  );
}
