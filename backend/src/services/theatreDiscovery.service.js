const https = require("https");

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
const CACHE_DURATION_MS = 6 * 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_RESULTS = 30;

const resultCache = new Map();
const pendingRequests = new Map();
let providerQueue = Promise.resolve();
let lastProviderRequestAt = 0;

function serviceError(message, code, statusCode) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  return error;
}

function normalizeSearchFilters(filters) {
  const values = {};
  for (const key of ["city", "area", "postalCode"]) {
    const value = filters[key];
    if (value !== undefined && typeof value !== "string") {
      throw serviceError(`${key} must be a single text value.`, "INVALID_SEARCH", 400);
    }
    values[key] = value?.trim() || "";
    if (values[key].length > (key === "postalCode" ? 6 : 80)) {
      throw serviceError(`${key} is too long.`, "INVALID_SEARCH", 400);
    }
  }

  if (!values.city && !values.area && !values.postalCode) {
    throw serviceError("Enter a city, area or six-digit PIN code to search.", "EMPTY_SEARCH", 400);
  }
  if (values.postalCode && !/^\d{6}$/.test(values.postalCode)) {
    throw serviceError("PIN code must contain six digits.", "INVALID_PIN_CODE", 400);
  }

  return values;
}

function searchKey(filters) {
  return [filters.city, filters.area, filters.postalCode]
    .map((value) => value.toLocaleLowerCase("en-IN"))
    .join("|");
}

function buildSearchUrl(filters) {
  const terms = ["cinema", filters.area, filters.city, filters.postalCode, "India"]
    .filter(Boolean);
  const url = new URL(NOMINATIM_URL);
  url.searchParams.set("q", terms.join(", "));
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("addressdetails", "1");
  url.searchParams.set("extratags", "1");
  url.searchParams.set("namedetails", "1");
  url.searchParams.set("countrycodes", "in");
  url.searchParams.set("limit", String(MAX_RESULTS));
  if (process.env.NOMINATIM_CONTACT_EMAIL) {
    url.searchParams.set("email", process.env.NOMINATIM_CONTACT_EMAIL);
  }
  return url;
}

function normalizeProviderResults(results) {
  if (!Array.isArray(results)) {
    throw serviceError(
      "The theatre location provider returned an invalid response.",
      "THEATRE_PROVIDER_INVALID_RESPONSE",
      502,
    );
  }

  const seen = new Set();
  const unique = [];
  for (const result of results) {
    const isCinema = result?.category === "amenity" &&
      result?.type === "cinema" ||
      result?.extratags?.amenity === "cinema";
    const name = result?.name || result?.namedetails?.name;
    const latitude = Number(result?.lat);
    const longitude = Number(result?.lon);
    const countryCode = result?.address?.country_code?.toLowerCase();
    if (
      !isCinema ||
      typeof name !== "string" ||
      !name.trim() ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      countryCode !== "in"
    ) {
      continue;
    }

    const address = result.address || {};
    const locationParts = [
      address.house_number,
      address.road,
      address.neighbourhood,
      address.suburb,
      address.city || address.town || address.village || address.municipality,
      address.state,
      address.postcode,
      address.country,
    ].filter((part) => typeof part === "string" && part.trim());
    const addressLine = locationParts.join(", ") || result.display_name || "";
    const osmType = result.osm_type;
    const osmId = String(result.osm_id || result.place_id || "");
    const roundedCoordinates = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
    const identity = osmId
      ? `${osmType || "place"}:${osmId}`
      : `${name.trim().toLocaleLowerCase("en-IN")}:${roundedCoordinates}`;
    const locationIdentity = `${name.trim().normalize("NFKC").toLocaleLowerCase("en-IN")}:${roundedCoordinates}`;
    if (seen.has(identity) || seen.has(locationIdentity)) continue;

    const elementType = { node: "node", way: "way", relation: "relation" }[osmType];
    seen.add(identity);
    seen.add(locationIdentity);
    unique.push({
      id: identity,
      name: name.trim(),
      address: addressLine,
      area: address.neighbourhood || address.suburb || "",
      city: address.city || address.town || address.village || address.municipality || "",
      state: address.state || "",
      postalCode: address.postcode || "",
      location: { latitude, longitude },
      source: "openstreetmap",
      sourceUrl: elementType && osmId
        ? `https://www.openstreetmap.org/${elementType}/${encodeURIComponent(osmId)}`
        : "",
      verificationStatus: "discovered",
      bookable: false,
    });
  }

  return unique;
}

function requestNominatim(url) {
  return new Promise((resolve, reject) => {
    let responseBytes = 0;
    const chunks = [];
    const request = https.get(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": process.env.NOMINATIM_USER_AGENT ||
          "TesseractFilms/1.0 (+https://tesseract-films.onrender.com)",
      },
    }, (response) => {
      response.on("data", (chunk) => {
        responseBytes += chunk.length;
        if (responseBytes > MAX_RESPONSE_BYTES) {
          response.destroy();
          reject(serviceError(
            "The theatre location provider returned an oversized response.",
            "THEATRE_PROVIDER_RESPONSE_TOO_LARGE",
            502,
          ));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => {
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(serviceError(
            response.statusCode === 429
              ? "The theatre location provider is rate-limiting requests. Please try again later."
              : "The theatre location provider is temporarily unavailable.",
            response.statusCode === 429
              ? "THEATRE_PROVIDER_RATE_LIMITED"
              : "THEATRE_PROVIDER_UNAVAILABLE",
            response.statusCode === 429 ? 503 : 502,
          ));
          return;
        }
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          reject(serviceError(
            "The theatre location provider returned an invalid response.",
            "THEATRE_PROVIDER_INVALID_RESPONSE",
            502,
          ));
        }
      });
    });

    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
      request.destroy(serviceError(
        "The theatre location provider timed out. Please try again later.",
        "THEATRE_PROVIDER_TIMEOUT",
        504,
      ));
    });
    request.on("error", (error) => reject(
      error.statusCode
        ? error
        : serviceError(
            "The theatre location provider is temporarily unavailable.",
            "THEATRE_PROVIDER_UNAVAILABLE",
            502,
          ),
    ));
  });
}

function queueProviderRequest(url) {
  const request = providerQueue.then(async () => {
    const wait = Math.max(0, 1000 - (Date.now() - lastProviderRequestAt));
    if (wait) await new Promise((resolve) => setTimeout(resolve, wait));
    lastProviderRequestAt = Date.now();
    return requestNominatim(url);
  });
  providerQueue = request.catch(() => {});
  return request;
}

async function searchTheatres(filters) {
  const normalizedFilters = normalizeSearchFilters(filters);
  const key = searchKey(normalizedFilters);
  const cached = resultCache.get(key);
  if (cached && cached.expiresAt > Date.now()) return cached.results;
  if (pendingRequests.has(key)) return pendingRequests.get(key);

  const request = queueProviderRequest(buildSearchUrl(normalizedFilters))
    .then((results) => {
      const theatres = normalizeProviderResults(results);
      if (resultCache.size >= 200) {
        resultCache.delete(resultCache.keys().next().value);
      }
      resultCache.set(key, {
        results: theatres,
        expiresAt: Date.now() + CACHE_DURATION_MS,
      });
      return theatres;
    })
    .finally(() => pendingRequests.delete(key));
  pendingRequests.set(key, request);
  return request;
}

module.exports = {
  normalizeSearchFilters,
  normalizeProviderResults,
  searchTheatres,
};
