const STORAGE_KEYS = {
  bookings: "imovies.bookings.v1",
  profile: "imovies.profile.v1",
};

const defaults = {
  [STORAGE_KEYS.bookings]: [],
  [STORAGE_KEYS.profile]: null,
};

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
