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
    throw new Error("Unable to reach the application booking service.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || data?.success !== true) {
    const error = new Error(data?.message || `Booking request failed with HTTP ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return data;
}

export async function fetchDirectorySeats(showtimeKey) {
  const data = await request(
    `/cinema-directory/prototype/showtimes/${encodeURIComponent(showtimeKey)}/seats`,
  );
  if (!data.showtime || !Array.isArray(data.seats) || !data.pricing?.categories) {
    throw new Error("The seat service returned incomplete information.");
  }
  return data;
}

export async function lockDirectorySeats(showtimeKey, seatCodes, token) {
  return request(
    `/cinema-directory/prototype/showtimes/${encodeURIComponent(showtimeKey)}/lock`,
    { method: "POST", token, body: { seatCodes } },
  );
}

export async function releaseDirectorySeats(showtimeKey, lockId, token) {
  return request(
    `/cinema-directory/prototype/showtimes/${encodeURIComponent(showtimeKey)}/lock/${encodeURIComponent(lockId)}`,
    { method: "DELETE", token },
  );
}

export async function confirmDirectoryBooking({ showtimeKey, lockId, seatCodes }, token) {
  return request("/cinema-directory/prototype/bookings", {
    method: "POST",
    token,
    body: { showtimeKey, lockId, seatCodes },
  });
}

export async function fetchDirectoryBookings(token) {
  const data = await request("/cinema-directory/prototype/bookings/mine", { token });
  if (!Array.isArray(data.bookings)) throw new Error("The booking history response was invalid.");
  return data.bookings;
}

export async function fetchDirectoryBooking(bookingNumber, token) {
  const data = await request(
    `/cinema-directory/prototype/bookings/${encodeURIComponent(bookingNumber)}`,
    { token },
  );
  if (!data.booking) throw new Error("Booking details were not returned.");
  return data.booking;
}

export async function cancelDirectoryBooking(bookingNumber, token) {
  const data = await request(
    `/cinema-directory/prototype/bookings/${encodeURIComponent(bookingNumber)}`,
    { method: "DELETE", token },
  );
  return data.booking;
}
