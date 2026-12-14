import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  cancelAdminShow,
  createAdminScreen,
  createAdminShow,
  createAdminTheatre,
  archiveAdminTheatre,
  fetchAdminScreenSeats,
  fetchAdminScreens,
  fetchAdminShows,
  fetchAdminTheatres,
  setAdminTheatreStatus,
  updateAdminSeat,
  updateAdminScreen,
  updateAdminShow,
  updateAdminTheatre,
} from "../services/theatreApi";
import { searchTmdbMovies } from "../services/movieApi";

const EMPTY_THEATRE = {
  name: "",
  description: "",
  street: "",
  area: "",
  city: "",
  state: "",
  postalCode: "",
  contactPhone: "",
  contactEmail: "",
  facilities: "",
  images: "",
  latitude: "",
  longitude: "",
};

const SCREEN_TYPES = [
  ["standard", "Standard"],
  ["imax", "IMAX"],
  ["4dx", "4DX"],
  ["dolby_cinema", "Dolby Cinema"],
  ["other", "Other"],
];
const SEAT_TYPES = ["regular", "premium", "recliner"];
const SHOW_FORMATS = ["2D", "3D", "IMAX", "4DX", "Other"];

function formFromTheatre(theatre) {
  return {
    name: theatre.name || "",
    description: theatre.description || "",
    street: theatre.address?.street || "",
    area: theatre.address?.area || "",
    city: theatre.address?.city || "",
    state: theatre.address?.state || "",
    postalCode: theatre.address?.postalCode || "",
    contactPhone: theatre.contactPhone || "",
    contactEmail: theatre.contactEmail || "",
    facilities: (theatre.facilities || []).join(", "),
    images: (theatre.images || []).join(", "),
    latitude: theatre.location?.latitude ?? "",
    longitude: theatre.location?.longitude ?? "",
  };
}

function theatrePayload(form) {
  return {
    name: form.name,
    description: form.description,
    address: {
      street: form.street,
      area: form.area,
      city: form.city,
      state: form.state,
      postalCode: form.postalCode,
    },
    contactPhone: form.contactPhone,
    contactEmail: form.contactEmail,
    facilities: form.facilities.split(",").map((item) => item.trim()).filter(Boolean),
    images: form.images.split(",").map((item) => item.trim()).filter(Boolean),
    location: {
      latitude: form.latitude === "" ? null : Number(form.latitude),
      longitude: form.longitude === "" ? null : Number(form.longitude),
    },
  };
}

function parseRowLayout(value, seatType) {
  if (!SEAT_TYPES.includes(seatType)) {
    throw new Error("Choose the actual initial seat category for this layout.");
  }
  const rows = value.split(",").map((entry) => entry.trim()).filter(Boolean);
  if (!rows.length) throw new Error("Enter the real rows and seat counts from the physical floor plan.");
  const seen = new Set();
  const seats = [];
  for (const row of rows) {
    const match = row.match(/^([A-Z0-9]{1,5})\s*:\s*(\d{1,2})$/i);
    if (!match) throw new Error("Use row label and seat count pairs, such as A:12, B:10.");
    const label = match[1].toUpperCase();
    const count = Number(match[2]);
    if (seen.has(label)) throw new Error(`Row ${label} is listed more than once.`);
    if (count < 1 || count > 100) throw new Error("Each physical row must contain 1–100 seats.");
    seen.add(label);
    for (let seatNumber = 1; seatNumber <= count; seatNumber += 1) {
      seats.push({ rowLabel: label, seatNumber, seatType });
    }
  }
  if (seats.length > 2500) throw new Error("A screen layout cannot exceed 2,500 seats.");
  return seats;
}

function toIndiaIso(localValue) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(localValue)) {
    throw new Error("Choose a valid date and time.");
  }
  const date = new Date(`${localValue}:00+05:30`);
  if (Number.isNaN(date.getTime())) throw new Error("Choose a valid date and time.");
  return date.toISOString();
}

function toIndiaLocal(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const valueByType = Object.fromEntries(parts.map(({ type, value: part }) => [type, part]));
  return `${valueByType.year}-${valueByType.month}-${valueByType.day}T${valueByType.hour}:${valueByType.minute}`;
}

function groupedSeats(seats) {
  return seats.reduce((groups, seat) => {
    (groups[seat.rowLabel] ||= []).push(seat);
    return groups;
  }, {});
}

function defaultShowDraft() {
  return {
    startTime: "",
    endTime: "",
    language: "",
    format: "",
    regular: "",
    premium: "",
    recliner: "",
  };
}

function showSchedulePayload(draft) {
  const seatPricing = {};
  for (const type of SEAT_TYPES) {
    if (!draft[type].trim() || !Number.isFinite(Number(draft[type]))) {
      throw new Error(`Enter the actual ${type} ticket price.`);
    }
    const amount = Number(draft[type]);
    if (amount < 0 || amount > 100000) {
      throw new Error(`${type} ticket price must be between ₹0 and ₹100,000.`);
    }
    seatPricing[type] = amount;
  }
  return {
    startTime: toIndiaIso(draft.startTime),
    endTime: toIndiaIso(draft.endTime),
    language: draft.language,
    format: draft.format,
    seatPricing,
  };
}

function TheatreFormFields({ value, onChange }) {
  const field = (name, label, props = {}) => (
    <label key={name}>
      {label}
      <input
        name={name}
        value={value[name]}
        onChange={onChange}
        {...props}
      />
    </label>
  );
  return (
    <div className="theatre-admin-form-grid">
      {field("name", "Theatre name", { required: true, maxLength: 150 })}
      {field("contactPhone", "Contact phone", { required: true, type: "tel" })}
      {field("street", "Street address", { required: true })}
      {field("area", "Area")}
      {field("city", "City", { required: true })}
      {field("state", "State", { required: true })}
      {field("postalCode", "PIN code", { required: true, inputMode: "numeric", maxLength: 6 })}
      {field("contactEmail", "Contact email", { type: "email" })}
      {field("latitude", "Latitude", { type: "number", min: -90, max: 90, step: "any" })}
      {field("longitude", "Longitude", { type: "number", min: -180, max: 180, step: "any" })}
      {field("images", "Image URLs (comma separated)")}
      {field("facilities", "Facilities (comma separated)")}
      <label className="theatre-admin-wide">
        Description
        <textarea name="description" rows="3" maxLength="2000" value={value.description} onChange={onChange} />
      </label>
    </div>
  );
}

export default function AdminTheatreManagement({ token }) {
  const [theatres, setTheatres] = useState([]);
  const [selectedTheatreId, setSelectedTheatreId] = useState("");
  const [theatreDraft, setTheatreDraft] = useState(EMPTY_THEATRE);
  const [editingTheatre, setEditingTheatre] = useState(false);
  const [screens, setScreens] = useState([]);
  const [selectedScreenId, setSelectedScreenId] = useState("");
  const [seats, setSeats] = useState([]);
  const [shows, setShows] = useState([]);
  const [screenDraft, setScreenDraft] = useState({
    name: "",
    screenType: "",
    rowLayout: "",
    seatType: "",
  });
  const [movieQuery, setMovieQuery] = useState("");
  const [movieResults, setMovieResults] = useState([]);
  const [selectedMovie, setSelectedMovie] = useState(null);
  const [showDraft, setShowDraft] = useState(defaultShowDraft);
  const [editingShow, setEditingShow] = useState("");
  const [editingShowDraft, setEditingShowDraft] = useState(defaultShowDraft);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [searchingMovies, setSearchingMovies] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const selectedTheatre = useMemo(
    () => theatres.find((item) => item._id === selectedTheatreId) || null,
    [theatres, selectedTheatreId],
  );
  const selectedScreen = useMemo(
    () => screens.find((item) => item._id === selectedScreenId) || null,
    [screens, selectedScreenId],
  );
  const seatRows = useMemo(() => groupedSeats(seats), [seats]);
  const eligibleScreens = screens.filter((screen) => screen.isActive && screen.totalSeats > 0);

  async function loadTheatres(preferredId = "") {
    const data = await fetchAdminTheatres(token);
    setTheatres(data.theatres);
    const nextId = preferredId || selectedTheatreId || data.theatres[0]?._id || "";
    setSelectedTheatreId(nextId);
    if (nextId) {
      const current = data.theatres.find((item) => item._id === nextId);
      if (current && !editingTheatre) setTheatreDraft(formFromTheatre(current));
    }
    return data.theatres;
  }

  async function loadInventory(theatreId, isCurrent = () => true) {
    if (!theatreId) {
      if (!isCurrent()) return;
      setScreens([]);
      setSelectedScreenId("");
      setSeats([]);
      setShows([]);
      return;
    }
    const [screenList, showList] = await Promise.all([
      fetchAdminScreens(token, theatreId),
      fetchAdminShows(token, theatreId),
    ]);
    if (!isCurrent()) return;
    setScreens(screenList.map((screen) => ({
      ...screen,
      totalSeats: screen.totalSeats ?? 0,
    })));
    setShows(showList);
    const activeScreenId = screenList.find((screen) => screen.isActive)?._id || "";
    setSelectedScreenId((current) =>
      screenList.some((screen) => screen._id === current) ? current : activeScreenId,
    );
  }

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchAdminTheatres(token)
      .then((data) => {
        if (!active) return;
        const list = data.theatres;
        setTheatres(list);
        const firstId = list[0]?._id || "";
        setSelectedTheatreId(firstId);
        if (firstId) setTheatreDraft(formFromTheatre(list[0]));
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    let active = true;
    loadInventory(selectedTheatreId, () => active)
      .catch((loadError) => {
        if (active) setError(loadError.message);
      });
    return () => { active = false; };
  }, [selectedTheatreId, token]);

  useEffect(() => {
    let active = true;
    setSeats([]);
    if (!selectedScreenId) return () => { active = false; };
    fetchAdminScreenSeats(token, selectedScreenId)
      .then((screenSeats) => {
        if (active) setSeats(screenSeats);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message);
      });
    return () => { active = false; };
  }, [selectedScreenId, token]);

  function updateTheatreDraft(event) {
    const { name, value } = event.target;
    setTheatreDraft((current) => ({ ...current, [name]: value }));
  }

  function updateScreenDraft(event) {
    const { name, value } = event.target;
    setScreenDraft((current) => ({ ...current, [name]: value }));
  }

  function updateShowDraft(setter) {
    return (event) => {
      const { name, value } = event.target;
      setter((current) => ({ ...current, [name]: value }));
    };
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

  function submitTheatre(event) {
    event.preventDefault();
    runAction(async () => {
      const payload = theatrePayload(theatreDraft);
      if (editingTheatre && selectedTheatreId) {
        await updateAdminTheatre(token, selectedTheatreId, payload);
        await loadTheatres(selectedTheatreId);
      } else {
        const response = await createAdminTheatre(token, payload);
        await loadTheatres(response.theatre._id);
      }
      setEditingTheatre(false);
    }, editingTheatre ? "Theatre details saved." : "Theatre created as pending verification.");
  }

  function changeSelectedTheatre(event) {
    const id = event.target.value;
    setSelectedTheatreId(id);
    const theatre = theatres.find((item) => item._id === id);
    setTheatreDraft(theatre ? formFromTheatre(theatre) : EMPTY_THEATRE);
    setEditingTheatre(false);
  }

  function toggleVerification() {
    if (!selectedTheatre) return;
    const approvalStatus = selectedTheatre.approvalStatus === "approved" ? "pending" : "approved";
    runAction(async () => {
      await setAdminTheatreStatus(token, selectedTheatreId, { approvalStatus });
      await loadTheatres(selectedTheatreId);
    }, `Theatre marked ${approvalStatus === "approved" ? "verified" : "pending"}.`);
  }

  function toggleTheatreActive() {
    if (!selectedTheatre) return;
    runAction(async () => {
      await setAdminTheatreStatus(token, selectedTheatreId, { isActive: !selectedTheatre.isActive });
      await loadTheatres(selectedTheatreId);
    }, selectedTheatre.isActive ? "Theatre deactivated." : "Theatre reactivated.");
  }

  function deleteTheatre() {
    if (!selectedTheatre || !window.confirm(
      "Archive this theatre? Existing show and booking history will be retained.",
    )) return;
    runAction(async () => {
      await archiveAdminTheatre(token, selectedTheatreId);
      await loadTheatres();
    }, "Theatre archived; existing show and booking history was preserved.");
  }

  function submitScreen(event) {
    event.preventDefault();
    runAction(async () => {
      const seats = parseRowLayout(screenDraft.rowLayout, screenDraft.seatType);
      const response = await createAdminScreen(token, selectedTheatreId, {
        name: screenDraft.name,
        screenType: screenDraft.screenType,
        seats,
      });
      await loadInventory(selectedTheatreId);
      setSelectedScreenId(response.screen._id);
      setScreenDraft((current) => ({ ...current, name: "" }));
    }, "Screen and configured seats saved.");
  }

  function updateScreen(screen, body) {
    runAction(async () => {
      await updateAdminScreen(token, screen._id, body);
      await loadInventory(selectedTheatreId);
    }, "Screen updated.");
  }

  function changeSeat(seatId, changes) {
    runAction(async () => {
      const response = await updateAdminSeat(token, selectedScreenId, seatId, changes);
      setSeats((current) => current.map((seat) => seat._id === seatId ? response.seat : seat));
    }, "Seat layout updated.");
  }

  async function searchMovies(event) {
    event.preventDefault();
    if (!movieQuery.trim()) return;
    setSearchingMovies(true);
    setError("");
    setMovieResults([]);
    try {
      const results = await searchTmdbMovies(movieQuery.trim());
      setMovieResults(results.movies);
      if (!results.movies.length) setNotice("TMDB returned no matching movie records.");
    } catch (searchError) {
      setError(searchError.message);
    } finally {
      setSearchingMovies(false);
    }
  }

  function submitShow(event) {
    event.preventDefault();
    if (!selectedMovie) {
      setError("Search TMDB and select a movie before scheduling.");
      return;
    }
    runAction(async () => {
      await createAdminShow(token, {
        theatreId: selectedTheatreId,
        screenId: selectedScreenId,
        tmdbMovieId: selectedMovie.tmdbId,
        ...showSchedulePayload(showDraft),
      });
      await loadInventory(selectedTheatreId);
      setShowDraft(defaultShowDraft());
      setSelectedMovie(null);
    }, "TMDB-backed showtime scheduled.");
  }

  function beginEditShow(show) {
    setEditingShow(show._id);
    setEditingShowDraft({
      startTime: toIndiaLocal(show.startTime),
      endTime: toIndiaLocal(show.endTime),
      language: show.language || "Hindi",
      format: show.format || "2D",
      regular: String(show.seatPricing?.regular ?? ""),
      premium: String(show.seatPricing?.premium ?? ""),
      recliner: String(show.seatPricing?.recliner ?? ""),
    });
  }

  function saveShowEdit(event, showId) {
    event.preventDefault();
    runAction(async () => {
      await updateAdminShow(token, showId, showSchedulePayload(editingShowDraft));
      await loadInventory(selectedTheatreId);
      setEditingShow("");
    }, "Showtime updated.");
  }

  function deleteShow(showId) {
    if (!window.confirm("Cancel this show? Associated booking and payment history will be kept.")) return;
    runAction(async () => {
      await cancelAdminShow(token, showId);
      await loadInventory(selectedTheatreId);
    }, "Show cancelled; booking and payment history was preserved.");
  }

  if (loading) {
    return <main className="admin-page"><p className="theatre-state" role="status">Loading theatre management...</p></main>;
  }

  const canSchedule = selectedTheatre?.approvalStatus === "approved" &&
    selectedTheatre.isActive &&
    eligibleScreens.length > 0;
  return (
    <main className="admin-page theatre-admin-page">
      <header className="admin-heading">
        <div>
          <span className="section-kicker">ADMINISTRATION</span>
          <h1>Theatre <em>management.</em></h1>
          <p>Manage verified Indian cinema partners, physical seat layouts and TMDB-backed shows.</p>
          <Link className="button button-subtle" to="/admin/directory">Manage unverified directory listings</Link>
        </div>
      </header>

      {notice && <p className="inline-notice" role="status">{notice}</p>}
      {error && <p className="theatre-service-error" role="alert">{error}</p>}

      <section className="admin-panel">
        <div className="panel-heading">
          <div><span className="section-kicker">PARTNER RECORDS</span><h2>Theatres</h2></div>
          <button
            type="button"
            className="button button-subtle"
            onClick={() => { setTheatreDraft(EMPTY_THEATRE); setEditingTheatre(false); }}
          >
            Add theatre
          </button>
        </div>
        {theatres.length > 0 && (
          <div className="theatre-admin-selected">
            <label>
              Select theatre
              <select value={selectedTheatreId} onChange={changeSelectedTheatre}>
                {theatres.map((theatre) => (
                  <option value={theatre._id} key={theatre._id}>
                    {theatre.name} · {theatre.address?.city} · {theatre.approvalStatus}{theatre.isActive ? "" : " · inactive"}
                  </option>
                ))}
              </select>
            </label>
            {selectedTheatre && (
              <div className="theatre-admin-status-actions">
                <span className={`theatre-status-badge ${selectedTheatre.approvalStatus === "approved" ? "is-verified" : ""}`}>
                  {selectedTheatre.approvalStatus === "approved" ? "Verified partner" : "Pending verification"}
                </span>
                <button className="text-button" type="button" disabled={saving} onClick={toggleVerification}>
                  {selectedTheatre.approvalStatus === "approved" ? "Mark pending" : "Verify theatre"}
                </button>
                <button className="text-button" type="button" disabled={saving} onClick={toggleTheatreActive}>
                  {selectedTheatre.isActive ? "Deactivate" : "Reactivate"}
                </button>
                <button className="text-button cancel-action" type="button" disabled={saving} onClick={deleteTheatre}>
                  Archive
                </button>
                <button className="text-button" type="button" onClick={() => { setTheatreDraft(formFromTheatre(selectedTheatre)); setEditingTheatre(true); }}>
                  Edit details
                </button>
              </div>
            )}
          </div>
        )}

        <form className="theatre-admin-form" onSubmit={submitTheatre}>
          <div className="panel-heading">
            <h3>{editingTheatre ? `Edit ${selectedTheatre?.name || "theatre"}` : "Add a theatre"}</h3>
            <span>New records remain unverified and unbookable until an admin verifies them.</span>
          </div>
          <TheatreFormFields value={theatreDraft} onChange={updateTheatreDraft} />
          <button className="button button-primary" type="submit" disabled={saving}>
            {saving ? "Saving..." : editingTheatre ? "Save theatre" : "Create pending theatre"}
          </button>
          {editingTheatre && (
            <button type="button" className="text-button" onClick={() => setEditingTheatre(false)}>Cancel edit</button>
          )}
        </form>
      </section>

      {selectedTheatre && (
        <>
          <section className="admin-panel">
            <div className="panel-heading">
              <div><span className="section-kicker">PHYSICAL INVENTORY</span><h2>Screens and seat layout</h2></div>
            </div>
            <p className="theatre-provider-limitation">
              Enter the real physical row and seat counts from the theatre floor plan. These configured seats become the inventory used by booking; no sample seats are added.
            </p>
            <form className="theatre-admin-form" onSubmit={submitScreen}>
              <div className="theatre-admin-form-grid">
                <label>Screen name<input value={screenDraft.name} name="name" onChange={updateScreenDraft} required /></label>
                <label>Screen type<select value={screenDraft.screenType} name="screenType" onChange={updateScreenDraft} required><option value="">Choose a type</option>{SCREEN_TYPES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></label>
                <label className="theatre-admin-wide">Physical rows and seat counts<input name="rowLayout" value={screenDraft.rowLayout} onChange={updateScreenDraft} placeholder="A:12, B:12, C:10" required /></label>
                <label>Initial seat category<select name="seatType" value={screenDraft.seatType} onChange={updateScreenDraft} required><option value="">Choose a category</option>{SEAT_TYPES.map((type) => <option key={type}>{type}</option>)}</select></label>
              </div>
              <button className="button button-primary" type="submit" disabled={saving || !selectedTheatre.isActive}>
                Create screen and seat records
              </button>
            </form>

            {screens.length ? (
              <>
                <div className="theatre-admin-screen-list">
                  {screens.map((screen) => (
                    <article className={`theatre-admin-screen ${selectedScreenId === screen._id ? "is-selected" : ""}`} key={screen._id}>
                      <button type="button" className="theatre-admin-screen-select" onClick={() => setSelectedScreenId(screen._id)}>
                        <strong>{screen.name}</strong>
                        <span>{screen.screenType.replaceAll("_", " ")} · {screen.totalRows} rows · {screen.isActive ? "active" : "inactive"}</span>
                      </button>
                      <button className="text-button" type="button" disabled={saving} onClick={() => updateScreen(screen, { isActive: !screen.isActive })}>
                        {screen.isActive ? "Deactivate" : "Reactivate"}
                      </button>
                      <button className="text-button" type="button" disabled={saving} onClick={() => {
                        const name = window.prompt("Screen name", screen.name);
                        if (name?.trim()) updateScreen(screen, { name: name.trim() });
                      }}>Rename</button>
                    </article>
                  ))}
                </div>
                {selectedScreen && (
                  <div className="theatre-seat-layout">
                    <div className="panel-heading">
                      <h3>{selectedScreen.name} · {seats.length} configured seats</h3>
                    </div>
                    {Object.entries(seatRows).map(([row, rowSeats]) => (
                      <details className="theatre-seat-row" key={row}>
                        <summary>Row {row} · {rowSeats.filter((seat) => seat.isActive).length} active / {rowSeats.length} total</summary>
                        <div className="theatre-seat-cells">
                          {rowSeats.map((seat) => (
                            <label className={!seat.isActive ? "is-inactive" : ""} key={seat._id}>
                              <span>{seat.seatCode}</span>
                              <select
                                aria-label={`${seat.seatCode} seat category`}
                                value={seat.seatType}
                                disabled={saving}
                                onChange={(event) => changeSeat(seat._id, { seatType: event.target.value })}
                              >
                                {SEAT_TYPES.map((type) => <option key={type}>{type}</option>)}
                              </select>
                              <input
                                type="checkbox"
                                aria-label={`${seat.seatCode} active`}
                                checked={seat.isActive}
                                disabled={saving}
                                onChange={(event) => changeSeat(seat._id, { isActive: event.target.checked })}
                              />
                            </label>
                          ))}
                        </div>
                      </details>
                    ))}
                  </div>
                )}
              </>
            ) : <p className="theatre-state">No screens configured for this theatre.</p>}
          </section>

          <section className="admin-panel">
            <div className="panel-heading">
              <div><span className="section-kicker">REAL LOCAL AVAILABILITY</span><h2>Showtimes</h2></div>
            </div>
            {!canSchedule && (
              <p className="theatre-provider-limitation">
                Verify and activate this theatre, then configure an active screen with actual seats before adding bookable shows.
              </p>
            )}
            <form className="theatre-admin-form" onSubmit={searchMovies}>
              <label>
                Search TMDB movie
                <div className="theatre-movie-search">
                  <input value={movieQuery} onChange={(event) => setMovieQuery(event.target.value)} placeholder="Search a movie title" />
                  <button className="button button-subtle" type="submit" disabled={searchingMovies}>{searchingMovies ? "Searching..." : "Search TMDB"}</button>
                </div>
              </label>
            </form>
            {movieResults.length > 0 && (
              <div className="theatre-tmdb-results">
                {movieResults.slice(0, 8).map((movie) => (
                  <button
                    className={selectedMovie?.tmdbId === movie.tmdbId ? "is-selected" : ""}
                    type="button"
                    key={movie.tmdbId}
                    onClick={() => { setSelectedMovie(movie); setMovieResults([]); }}
                  >
                    {movie.poster && <img src={movie.poster} alt="" loading="lazy" />}
                    <span><strong>{movie.title}</strong><small>TMDB ID {movie.tmdbId}{movie.releaseDate ? ` · ${movie.releaseDate}` : ""}</small></span>
                  </button>
                ))}
              </div>
            )}
            {selectedMovie && (
              <p className="theatre-selected-movie" role="status">
                Selected TMDB title: <strong>{selectedMovie.title}</strong> · {selectedMovie.tmdbId}
                <button className="text-button" type="button" onClick={() => setSelectedMovie(null)}>Change</button>
              </p>
            )}
            <form className="theatre-admin-form" onSubmit={submitShow}>
              <div className="theatre-admin-form-grid">
                <label>Screen<select value={selectedScreenId} onChange={(event) => setSelectedScreenId(event.target.value)} required>
                  <option value="">Choose active screen</option>
                  {eligibleScreens.map((screen) => <option key={screen._id} value={screen._id}>{screen.name}</option>)}
                </select></label>
                <label>Language<input name="language" value={showDraft.language} onChange={updateShowDraft(setShowDraft)} required maxLength={50} /></label>
                <label>Format<select name="format" value={showDraft.format} onChange={updateShowDraft(setShowDraft)} required><option value="">Choose format</option>{SHOW_FORMATS.map((format) => <option key={format}>{format}</option>)}</select></label>
                <label>Start time (India)<input type="datetime-local" name="startTime" value={showDraft.startTime} onChange={updateShowDraft(setShowDraft)} required /></label>
                <label>End time (India)<input type="datetime-local" name="endTime" value={showDraft.endTime} onChange={updateShowDraft(setShowDraft)} required /></label>
                {SEAT_TYPES.map((type) => (
                  <label key={type}>{type} ticket price (₹)<input type="number" min="0" step="0.01" name={type} value={showDraft[type]} onChange={updateShowDraft(setShowDraft)} required /></label>
                ))}
              </div>
              <button className="button button-primary" type="submit" disabled={saving || !canSchedule || !selectedMovie}>
                Schedule verified show
              </button>
            </form>

            <div className="theatre-admin-show-list">
              {shows.length ? shows.map((show) => (
                <article className="theatre-admin-show" key={show._id}>
                  {editingShow === show._id ? (
                    <form className="theatre-admin-form" onSubmit={(event) => saveShowEdit(event, show._id)}>
                      <strong>{show.movie?.title || "TMDB movie"} · {show.tmdbMovieId || show.movie?.tmdbId}</strong>
                      <div className="theatre-admin-form-grid">
                        <label>Start (India)<input type="datetime-local" name="startTime" value={editingShowDraft.startTime} onChange={updateShowDraft(setEditingShowDraft)} required /></label>
                        <label>End (India)<input type="datetime-local" name="endTime" value={editingShowDraft.endTime} onChange={updateShowDraft(setEditingShowDraft)} required /></label>
                        <label>Language<input name="language" value={editingShowDraft.language} onChange={updateShowDraft(setEditingShowDraft)} required /></label>
                        <label>Format<select name="format" value={editingShowDraft.format} onChange={updateShowDraft(setEditingShowDraft)} required><option value="">Choose format</option>{SHOW_FORMATS.map((format) => <option key={format}>{format}</option>)}</select></label>
                        {SEAT_TYPES.map((type) => <label key={type}>{type} price (₹)<input type="number" min="0" step="0.01" name={type} value={editingShowDraft[type]} onChange={updateShowDraft(setEditingShowDraft)} required /></label>)}
                      </div>
                      <div className="theatre-admin-status-actions">
                        <button className="button button-primary" type="submit" disabled={saving}>Save show</button>
                        <button className="text-button" type="button" onClick={() => setEditingShow("")}>Cancel edit</button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div>
                        <strong>{show.movie?.title || "TMDB movie unavailable"}</strong>
                        <span>TMDB {show.tmdbMovieId || show.movie?.tmdbId} · {show.screen?.name} · {show.format} · {show.language}</span>
                        <span>{new Intl.DateTimeFormat("en-IN", {
                          timeZone: "Asia/Kolkata",
                          dateStyle: "medium",
                          timeStyle: "short",
                        }).format(new Date(show.startTime))}</span>
                        <span className={show.status === "scheduled" ? "theatre-booking-badge" : "theatre-status-badge"}>
                          {show.status}{show.isActive ? "" : " · inactive"}
                        </span>
                      </div>
                      {show.status === "scheduled" && show.isActive && (
                        <>
                          <button className="text-button" type="button" onClick={() => beginEditShow(show)}>Edit</button>
                          <button className="text-button cancel-action" type="button" disabled={saving} onClick={() => deleteShow(show._id)}>Cancel show</button>
                        </>
                      )}
                    </>
                  )}
                </article>
              )) : <p className="theatre-state">No show records are configured for this theatre.</p>}
            </div>
          </section>
        </>
      )}
    </main>
  );
}
