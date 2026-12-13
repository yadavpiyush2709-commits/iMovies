import { createAdminRequestProof } from "./adminDeviceProof";

const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");

async function request(path, { method = "GET", token, body } = {}) {
  const adminSession = token && typeof token === "object" ? token : null;
  const bearerToken = typeof token === "string" ? token : adminSession?.token;
  const serializedBody = body === undefined ? undefined : JSON.stringify(body);
  const headers = {
    ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(bearerToken ? { Authorization: `Bearer ${bearerToken}` } : {}),
  };

  if (path === "/admin" || path.startsWith("/admin/")) {
    if (!adminSession) {
      throw new Error("The registered owner laptop must be verified before admin access.");
    }
    const targetUrl = new URL(`${API_BASE_URL}${path}`, window.location.origin);
    Object.assign(
      headers,
      await createAdminRequestProof({
        apiBaseUrl: API_BASE_URL,
        adminSession,
        method,
        targetPath: `${targetUrl.pathname}${targetUrl.search}`,
        body,
      }),
    );
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      ...(serializedBody !== undefined ? { body: serializedBody } : {}),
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
    throw new Error(data?.message || `The theatre service returned HTTP ${response.status}.`);
  }
  return data;
}

function locationQuery(filters = {}) {
  const query = new URLSearchParams();
  for (const key of ["city", "area", "postalCode"]) {
    if (filters[key]?.trim()) query.set(key, filters[key].trim());
  }
  return query.toString();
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
