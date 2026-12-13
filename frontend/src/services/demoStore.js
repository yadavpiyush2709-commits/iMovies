const STORAGE_KEYS = {
  bookings: "imovies.bookings.v1",
  profile: "imovies.profile.v1",
  theatres: "imovies.theatres.v1",
  shows: "imovies.shows.v1",
};

const defaults = {
  [STORAGE_KEYS.bookings]: [],
  [STORAGE_KEYS.profile]: null,
  [STORAGE_KEYS.theatres]: [],
  [STORAGE_KEYS.shows]: [],
};

const legacyDemoTheatres = [
  { id: "northstar", name: "Northstar Cinema", location: "Downtown", formats: "IMAX · Dolby Atmos" },
  { id: "grand-arc", name: "Grand Arc Theatre", location: "Midtown", formats: "Laser · Recliner" },
  { id: "violet-room", name: "Violet Room", location: "Westside", formats: "Dolby Cinema · 4K" },
];

const legacyDemoShowtimes = ["10:30 AM", "1:15 PM", "4:45 PM", "7:30 PM"];

function isLegacyDemoTheatre(theatre) {
  return legacyDemoTheatres.some((legacyTheatre) =>
    theatre &&
    Object.keys(theatre).length === Object.keys(legacyTheatre).length &&
    Object.entries(legacyTheatre).every(([key, value]) => theatre[key] === value),
  );
}

function removeLegacyDemoTheatres(theatres) {
  if (!Array.isArray(theatres)) {
    return theatres;
  }

  const cleaned = theatres.filter((theatre) => !isLegacyDemoTheatre(theatre));
  if (cleaned.length !== theatres.length) {
    write(STORAGE_KEYS.theatres, cleaned);
  }
  return cleaned;
}

function removeLegacyDemoShowtimes(showtimes) {
  const isExactLegacyList = Array.isArray(showtimes) &&
    showtimes.length === legacyDemoShowtimes.length &&
    legacyDemoShowtimes.every((time, index) => showtimes[index] === time);

  if (isExactLegacyList) {
    write(STORAGE_KEYS.shows, []);
    return [];
  }

  return showtimes;
}

function read(key) {
  try {
    const stored = localStorage.getItem(key);
    if (stored === null) {
      const initial = defaults[key];
      localStorage.setItem(key, JSON.stringify(initial));
      return initial;
    }

    return JSON.parse(stored);
  } catch (error) {
    console.error(`Unable to read ${key} from browser storage.`, error);
    throw new Error("Unable to load saved Tesseract Films data from this browser.");
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.error(`Unable to save ${key} to browser storage.`, error);
    throw new Error("Your browser could not save this change. Check available storage and try again.");
  }
}

export function getBookings() {
  return read(STORAGE_KEYS.bookings);
}

export function saveBooking(booking) {
  const bookings = getBookings();
  write(STORAGE_KEYS.bookings, [booking, ...bookings]);
}

export function deleteBooking(id) {
  write(STORAGE_KEYS.bookings, getBookings().filter((booking) => booking.id !== id));
}

export function cancelBooking(id) {
  updateBookingStatus(id, "Cancelled");
}

export function updateBookingStatus(id, status) {
  write(
    STORAGE_KEYS.bookings,
    getBookings().map((booking) => booking.id === id ? { ...booking, status } : booking),
  );
}

export function getProfile() {
  return read(STORAGE_KEYS.profile);
}

export function saveProfile(profile) {
  write(STORAGE_KEYS.profile, profile);
}

export function getTheatres() {
  return removeLegacyDemoTheatres(read(STORAGE_KEYS.theatres));
}

export function saveTheatres(theatres) {
  write(STORAGE_KEYS.theatres, theatres);
}

export function getShowtimes() {
  return removeLegacyDemoShowtimes(read(STORAGE_KEYS.shows));
}

export function saveShowtimes(showtimes) {
  write(STORAGE_KEYS.shows, showtimes);
}
