const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

async function request(path, { method = "GET", token, body } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new Error("Unable to connect to the theatre service. Try again when the service is available.");
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error("The theatre service returned an invalid response.");
  }
  if (!response.ok || data?.success !== true) {
    const error = new Error(data?.message || `The theatre service returned HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function canUseOwnerSnapshot(error) {
  return !Number.isInteger(error?.status) || error.status >= 500;
}

function locationQuery(filters = {}) {
  const query = new URLSearchParams();
  for (const key of ["city", "area", "postalCode"]) {
    if (filters[key]?.trim()) query.set(key, filters[key].trim());
  }
  return query.toString();
}

function directoryQuery(filters = {}) {
  const query = new URLSearchParams();
  for (const key of [
    "city", "area", "postalCode", "q", "venueType", "date", "movie",
    "language", "format", "venue", "page", "limit",
  ]) {
    if (filters[key]?.toString().trim()) query.set(key, filters[key].toString().trim());
  }
  return query.toString();
}

async function fetchOwnerDirectorySnapshot() {
  const data = await request("/cinema-directory/source");
  if (!Array.isArray(data.venues) || !Array.isArray(data.movies) || !Array.isArray(data.showtimes)) {
    throw new Error("The owner-supplied cinema directory returned an invalid source snapshot.");
  }
  return data;
}

function sourceShowtimes(snapshot, filters = {}) {
  const q = filters.q?.trim().toLowerCase();
  const movieQuery = filters.movie?.trim().toLowerCase();
  const movie = movieQuery && snapshot.movies.find((item) =>
    item.tmdbId === filters.movie ||
    item.slug === movieQuery ||
    item.listingTitle.toLowerCase() === movieQuery ||
    item.tmdbTitle.toLowerCase() === movieQuery);
  const matchingMovies = q
    ? snapshot.movies.filter((item) =>
      item.listingTitle.toLowerCase().includes(q) || item.tmdbTitle.toLowerCase().includes(q))
    : [];
  const matchingAttractions = q
    ? snapshot.attractions.filter((item) => item.name.toLowerCase().includes(q))
    : [];
  return snapshot.showtimes.filter((showtime) => {
    const venue = showtime.venue;
    if (filters.city && venue.city.toLowerCase() !== filters.city.toLowerCase()) return false;
    if (filters.area &&
      !`${venue.area} ${venue.addressLine}`.toLowerCase().includes(filters.area.toLowerCase())) return false;
    if (filters.postalCode && venue.postalCode !== filters.postalCode) return false;
    if (filters.venueType && venue.venueType !== filters.venueType) return false;
    if (filters.venue && venue.slug !== filters.venue) return false;
    if (filters.date && showtime.scheduleDate !== filters.date) return false;
    if (filters.language && showtime.language.toLowerCase() !== filters.language.toLowerCase()) return false;
    if (filters.format && !showtime.format.toLowerCase().includes(filters.format.toLowerCase())) return false;
    if (movieQuery && (!movie || showtime.movie?.tmdbId !== movie.tmdbId)) return false;
    if (q) {
      const targetMatch = matchingMovies.some((item) => item.slug === showtime.movie?.slug) ||
        matchingAttractions.some((item) => item.slug === showtime.attraction?.slug);
      const venueMatch = [showtime.venue?.name, showtime.venue?.area, showtime.venue?.addressLine]
        .some((value) => value?.toLowerCase().includes(q));
      if (!targetMatch && !venueMatch) return false;
    }
    return true;
  });
}

function sourcePage(items, page = 1, limit = 24) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.min(100, Math.max(1, Number(limit) || 24));
  const totalPages = Math.ceil(items.length / safeLimit);
  const start = (safePage - 1) * safeLimit;
  return {
    count: items.length,
    page: safePage,
    limit: safeLimit,
    totalPages,
    items: items.slice(start, start + safeLimit),
  };
}

function filterSourceVenues(snapshot, filters) {
  const schedules = sourceShowtimes(snapshot, filters);
  const schedulesByVenue = new Map();
  for (const showtime of schedules) {
    const slug = showtime.venue.slug;
    if (!schedulesByVenue.has(slug)) schedulesByVenue.set(slug, []);
    schedulesByVenue.get(slug).push(showtime);
  }
  const q = filters.q?.trim().toLowerCase();
  let items = snapshot.venues.filter((venue) => {
    if (filters.city && venue.city.toLowerCase() !== filters.city.toLowerCase()) return false;
    if (filters.area && !`${venue.area} ${venue.addressLine}`.toLowerCase().includes(filters.area.toLowerCase())) return false;
    if (filters.postalCode && venue.postalCode !== filters.postalCode) return false;
    if (filters.venueType && venue.venueType !== filters.venueType) return false;
    if (filters.venue && venue.slug !== filters.venue) return false;
    if ((filters.date || filters.language || filters.format || filters.movie) &&
      !schedulesByVenue.has(venue.slug)) return false;
    if (q && ![venue.name, venue.area, venue.addressLine].some((value) => value.toLowerCase().includes(q)) &&
      !schedulesByVenue.has(venue.slug)) return false;
    return true;
  }).map((venue) => {
    const shows = schedulesByVenue.get(venue.slug) || [];
    return {
      ...venue,
      showtimeCount: shows.length,
      movieCount: new Set(shows.filter((show) => show.movie).map((show) => show.movie.slug)).size,
      attractionCount: new Set(shows.filter((show) => show.attraction).map((show) => show.attraction.slug)).size,
      languages: [...new Set(shows.map((show) => show.language))].sort(),
      formats: [...new Set(shows.map((show) => show.format))].sort(),
    };
  });
  items.sort((left, right) => left.city.localeCompare(right.city) || left.name.localeCompare(right.name));
  return sourcePage(items, filters.page, filters.limit);
}

export async function fetchCinemaDirectoryVenues(filters = {}) {
  const query = directoryQuery(filters);
  let data;
  try {
    data = await request(`/cinema-directory/venues${query ? `?${query}` : ""}`);
  } catch (error) {
    if (!canUseOwnerSnapshot(error)) throw error;
  }
  if (data && !Array.isArray(data.venues)) throw new Error("The cinema directory returned an invalid venue list.");
  if (data?.venues.length) return data;
  const snapshot = await fetchOwnerDirectorySnapshot();
  const page = filterSourceVenues(snapshot, filters);
  return { ...page, venues: page.items, verificationStatus: "unverified", bookable: false };
}

export async function fetchCinemaDirectoryVenue(slug) {
  try {
    const data = await request(`/cinema-directory/venues/${encodeURIComponent(slug)}`);
    if (data.venue && Array.isArray(data.showtimes)) return data;
  } catch (error) {
    const notFound = error.status === 404 ||
      error.message.toLowerCase().includes("not found");
    if (!notFound && !canUseOwnerSnapshot(error)) throw error;
  }
  const snapshot = await fetchOwnerDirectorySnapshot();
  const venue = snapshot.venues.find((item) => item.slug === slug);
  if (!venue) throw new Error("Directory venue not found.");
  return {
    success: true,
    venue,
    showtimes: snapshot.showtimes.filter((item) => item.venue.slug === slug),
    verificationStatus: "unverified",
    bookable: false,
  };
}

export async function fetchCinemaDirectoryMovies(filters = {}) {
  const query = directoryQuery(filters);
  let data;
  try {
    data = await request(`/cinema-directory/movies${query ? `?${query}` : ""}`);
  } catch (error) {
    if (!canUseOwnerSnapshot(error)) throw error;
  }
  if (data && !Array.isArray(data.movies)) throw new Error("The cinema directory returned an invalid movie list.");
  if (data?.movies.length) return data;
  const snapshot = await fetchOwnerDirectorySnapshot();
  const q = filters.q?.trim().toLowerCase();
  const shows = sourceShowtimes(snapshot, filters);
  const hasShowtimeFilter = [
    "city", "area", "postalCode", "venueType", "date", "movie", "language", "format", "venue",
  ].some((key) => filters[key]);
  const items = snapshot.movies.map((movie) => {
    const movieShows = shows.filter((show) => show.movie?.slug === movie.slug);
    return {
      ...movie,
      showtimeCount: movieShows.length,
      cinemaCount: new Set(movieShows.map((show) => show.venue.slug)).size,
    };
  }).filter((movie) => (
      !q || movie.listingTitle.toLowerCase().includes(q) ||
      movie.tmdbTitle.toLowerCase().includes(q) || movie.showtimeCount > 0
    ) && (!hasShowtimeFilter || movie.showtimeCount > 0));
  const page = sourcePage(items, filters.page, filters.limit);
  return { ...page, movies: page.items, verificationStatus: "unverified", bookable: false };
}

export async function fetchCinemaDirectoryMovieShowtimes(tmdbId, filters = {}) {
  const query = directoryQuery(filters);
  try {
    const data = await request(
      `/cinema-directory/movies/${encodeURIComponent(tmdbId)}/showtimes${query ? `?${query}` : ""}`,
    );
    if (data.movie && Array.isArray(data.showtimes) && data.showtimes.length) return data;
  } catch (error) {
    const notFound = error.status === 404 ||
      error.message.toLowerCase().includes("not found");
    if (!notFound && !canUseOwnerSnapshot(error)) throw error;
  }
  const snapshot = await fetchOwnerDirectorySnapshot();
  const movie = snapshot.movies.find((item) => item.tmdbId === tmdbId);
  if (!movie) throw new Error("Directory movie not found.");
  return {
    success: true,
    movie,
    showtimes: sourceShowtimes(snapshot, filters).filter((show) => show.movie?.tmdbId === tmdbId),
    verificationStatus: "unverified",
    bookable: false,
  };
}

export async function fetchCinemaDirectoryAttractions() {
  let data;
  try {
    data = await request("/cinema-directory/attractions");
  } catch (error) {
    if (!canUseOwnerSnapshot(error)) throw error;
  }
  if (data && !Array.isArray(data.attractions)) {
    throw new Error("The cinema directory returned an invalid attractions list.");
  }
  if (data?.attractions.length) return data.attractions;
  const snapshot = await fetchOwnerDirectorySnapshot();
  return snapshot.attractions;
}

export async function fetchCinemaDirectoryShowtimes(filters = {}) {
  const query = directoryQuery(filters);
  let data;
  try {
    data = await request(`/cinema-directory/showtimes${query ? `?${query}` : ""}`);
  } catch (error) {
    if (!canUseOwnerSnapshot(error)) throw error;
  }
  if (data && !Array.isArray(data.showtimes)) throw new Error("The cinema directory returned an invalid showtime list.");
  if (data?.showtimes.length) return data;
  const snapshot = await fetchOwnerDirectorySnapshot();
  const page = sourcePage(sourceShowtimes(snapshot, filters), filters.page, filters.limit);
  return { ...page, showtimes: page.items, verificationStatus: "unverified", bookable: false };
}

export async function searchDiscoveredTheatres(filters) {
  const query = locationQuery(filters);
  if (!query) throw new Error("Enter a city, area or six-digit PIN code.");
  const data = await request(`/theatre/discovery?${query}`);
  if (data.provider !== "openstreetmap" || !Array.isArray(data.theatres)) {
    throw new Error("The theatre discovery provider returned an invalid result list.");
  }
  return data;
}

export async function fetchVerifiedTheatres(filters = {}) {
  const query = locationQuery(filters);
  const data = await request(`/theatre/partners${query ? `?${query}` : ""}`);
  if (data.provider !== "mongodb" || !Array.isArray(data.theatres)) {
    throw new Error("The verified theatre service returned an invalid result list.");
  }
  return data.theatres;
}

export async function fetchVerifiedTheatre(theatreId) {
  const data = await request(`/theatre/partners/${encodeURIComponent(theatreId)}`);
  if (!data.theatre || !Array.isArray(data.screens) || !Array.isArray(data.shows)) {
    throw new Error("The verified theatre service returned incomplete details.");
  }
  return data;
}

export function fetchAdminTheatres(token) {
  return request("/admin/theatres", { token });
}

export function createAdminTheatre(token, body) {
  return request("/admin/theatres", { method: "POST", token, body });
}

export function updateAdminTheatre(token, theatreId, body) {
  return request(`/admin/theatres/${encodeURIComponent(theatreId)}`, {
    method: "PATCH",
    token,
    body,
  });
}

export function setAdminTheatreStatus(token, theatreId, body) {
  return request(`/admin/theatres/${encodeURIComponent(theatreId)}/status`, {
    method: "PATCH",
    token,
    body,
  });
}

export function archiveAdminTheatre(token, theatreId) {
  return request(`/admin/theatres/${encodeURIComponent(theatreId)}`, {
    method: "DELETE",
    token,
  });
}

export async function fetchAdminScreens(token, theatreId) {
  const data = await request(
    `/admin/theatres/${encodeURIComponent(theatreId)}/screens`,
    { token },
  );
  if (!Array.isArray(data.screens)) throw new Error("The screen service returned an invalid list.");
  return data.screens;
}

export function createAdminScreen(token, theatreId, body) {
  return request(`/admin/theatres/${encodeURIComponent(theatreId)}/screens`, {
    method: "POST",
    token,
    body,
  });
}

export function updateAdminScreen(token, screenId, body) {
  return request(`/admin/screens/${encodeURIComponent(screenId)}`, {
    method: "PATCH",
    token,
    body,
  });
}

export async function fetchAdminScreenSeats(token, screenId) {
  const data = await request(
    `/admin/screens/${encodeURIComponent(screenId)}/seats`,
    { token },
  );
  if (!Array.isArray(data.seats)) throw new Error("The seat service returned an invalid layout.");
  return data.seats;
}

export function updateAdminSeat(token, screenId, seatId, body) {
  return request(
    `/admin/screens/${encodeURIComponent(screenId)}/seats/${encodeURIComponent(seatId)}`,
    { method: "PATCH", token, body },
  );
}

export async function fetchAdminShows(token, theatreId) {
  const query = theatreId ? `?theatreId=${encodeURIComponent(theatreId)}` : "";
  const data = await request(`/admin/shows${query}`, { token });
  if (!Array.isArray(data.shows)) throw new Error("The showtime service returned an invalid list.");
  return data.shows;
}

export function createAdminShow(token, body) {
  return request("/admin/shows", { method: "POST", token, body });
}

export function updateAdminShow(token, showId, body) {
  return request(`/admin/shows/${encodeURIComponent(showId)}`, {
    method: "PATCH",
    token,
    body,
  });
}

export function cancelAdminShow(token, showId) {
  return request(`/admin/shows/${encodeURIComponent(showId)}`, {
    method: "DELETE",
    token,
  });
}

export async function fetchAdminDirectoryVenues(token) {
  const data = await request("/admin/cinema-directory/venues?includeInactive=true", { token });
  if (!Array.isArray(data.venues)) throw new Error("The admin directory returned an invalid venue list.");
  return data.venues;
}

export function createAdminDirectoryVenue(token, body) {
  return request("/admin/cinema-directory/venues", { method: "POST", token, body });
}

export function updateAdminDirectoryVenue(token, venueId, body) {
  return request(`/admin/cinema-directory/venues/${encodeURIComponent(venueId)}`, {
    method: "PATCH",
    token,
    body,
  });
}

export function setAdminDirectoryVenueStatus(token, venueId, body) {
  return request(`/admin/cinema-directory/venues/${encodeURIComponent(venueId)}/status`, {
    method: "PATCH",
    token,
    body,
  });
}

export async function fetchAdminDirectoryShowtimes(token, venueId) {
  const query = new URLSearchParams({ includeCancelled: "true" });
  if (venueId) query.set("venueId", venueId);
  const data = await request(`/admin/cinema-directory/showtimes?${query}`, { token });
  if (!Array.isArray(data.showtimes)) throw new Error("The admin directory returned an invalid showtime list.");
  return data.showtimes;
}

export function createAdminDirectoryShowtime(token, body) {
  return request("/admin/cinema-directory/showtimes", { method: "POST", token, body });
}

export function updateAdminDirectoryShowtime(token, showtimeId, body) {
  return request(`/admin/cinema-directory/showtimes/${encodeURIComponent(showtimeId)}`, {
    method: "PATCH",
    token,
    body,
  });
}

export function cancelAdminDirectoryShowtime(token, showtimeId) {
  return request(`/admin/cinema-directory/showtimes/${encodeURIComponent(showtimeId)}`, {
    method: "DELETE",
    token,
  });
}

export async function fetchAdminDirectoryPricing(token) {
  const data = await request("/admin/cinema-directory/pricing", { token });
  if (!Array.isArray(data.rules)) throw new Error("The pricing service returned an invalid rule list.");
  return data.rules;
}

export function saveAdminDirectoryPricing(token, body) {
  return request("/admin/cinema-directory/pricing", { method: "PUT", token, body });
}

export function deleteAdminDirectoryPricing(token, scopeKey) {
  return request(`/admin/cinema-directory/pricing/${encodeURIComponent(scopeKey)}`, {
    method: "DELETE",
    token,
  });
}

export async function fetchAdminDirectoryBookings(token) {
  const data = await request("/admin/cinema-directory/prototype-bookings?limit=100", { token });
  if (!Array.isArray(data.bookings)) throw new Error("The booking service returned an invalid booking list.");
  return data.bookings;
}

export function cancelAdminDirectoryBooking(token, bookingNumber) {
  return request(
    `/admin/cinema-directory/prototype-bookings/${encodeURIComponent(bookingNumber)}/cancel`,
    { method: "PATCH", token, body: {} },
  );
}

export async function fetchAdminDirectoryLayout(token, venueSlug) {
  const query = new URLSearchParams({ venueSlug });
  const data = await request(`/admin/cinema-directory/layout?${query}`, { token });
  if (!data.layout) throw new Error("The seat layout service returned an invalid layout.");
  return data.layout;
}

export function saveAdminDirectoryLayout(token, body) {
  return request("/admin/cinema-directory/layout", { method: "PUT", token, body });
}

export function resetAdminDirectoryLayout(token, venueSlug) {
  return request(`/admin/cinema-directory/layout/${encodeURIComponent(venueSlug)}`, {
    method: "DELETE",
    token,
  });
}
