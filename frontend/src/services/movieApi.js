const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:5000/api"
).replace(/\/+$/, "");
const MOVIES_API_URL = `${API_BASE_URL}/movies`;
const TMDB_DISCOVERY_URL = `${MOVIES_API_URL}/discovery`;
const TMDB_COLLECTIONS = new Set(["now-playing", "upcoming", "popular", "top-rated"]);
const DEFAULT_TMDB_REGION = "IN";
const DEFAULT_TMDB_LANGUAGE = "en-US";

async function readMovieServiceResponse(requestUrl, serviceName) {
  let response;
  try {
    response = await fetch(requestUrl);
  } catch {
    throw new Error(
      `Unable to connect to the ${serviceName}. Check that the backend is running and try again.`,
    );
  }

  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`The ${serviceName} returned an invalid response.`);
  }

  if (!response.ok) {
    const error = new Error(
      data?.message || `The ${serviceName} returned HTTP ${response.status}.`,
    );
    error.code = data?.code || "MOVIE_SERVICE_ERROR";
    error.status = response.status;
    throw error;
  }

  return data;
}

export async function fetchMovies() {
  let response;

  try {
    response = await fetch(MOVIES_API_URL);
  } catch {
    throw new Error(
      "Unable to connect to the movie service. Check that the backend is running and try again.",
    );
  }

  if (!response.ok) {
    throw new Error(
      `Failed to load movies: the server returned HTTP ${response.status}.`,
    );
  }

  let data;

  try {
    data = await response.json();
  } catch {
    throw new Error("The movie service returned an invalid response.");
  }

  if (!data || !Array.isArray(data.movies)) {
    throw new Error("The movie service returned an invalid movies list.");
  }

  return data.movies;
}

export async function fetchMovieDiscovery() {
  const data = await readMovieServiceResponse(TMDB_DISCOVERY_URL, "TMDB discovery service");
  if (
    data?.success !== true ||
    data?.provider !== "tmdb" ||
    !Array.isArray(data.movies) ||
    data.movies.length < 100 ||
    !data.categories ||
    typeof data.categories !== "object"
  ) {
    throw new Error("The TMDB discovery service returned an incomplete catalogue.");
  }
  return data;
}

export async function fetchTmdbMovieDetails(tmdbId) {
  const data = await readMovieServiceResponse(
    `${MOVIES_API_URL}/tmdb/${encodeURIComponent(tmdbId)}`,
    "TMDB movie detail service",
  );
  if (data?.success !== true || data?.provider !== "tmdb" || !data.movie) {
    throw new Error("The TMDB movie detail service returned an invalid movie.");
  }
  return data.movie;
}

export async function fetchTmdbMovieCollection(
  category,
  page = 1,
  region = DEFAULT_TMDB_REGION,
  language = DEFAULT_TMDB_LANGUAGE,
) {
  if (!TMDB_COLLECTIONS.has(category)) {
    throw new Error("Choose a supported TMDB movie collection.");
  }
  const params = new URLSearchParams({
    page: String(page),
    region,
    language,
  });
  const data = await readMovieServiceResponse(
    `${MOVIES_API_URL}/${category}?${params}`,
    "TMDB movie collection service",
  );
  if (
    data?.success !== true ||
    data?.provider !== "tmdb" ||
    data.collection !== category ||
    !Array.isArray(data.movies)
  ) {
    throw new Error("The TMDB movie collection service returned an invalid response.");
  }
  return data;
}

export async function searchTmdbMovies(
  query,
  page = 1,
  region = DEFAULT_TMDB_REGION,
  language = DEFAULT_TMDB_LANGUAGE,
) {
  const params = new URLSearchParams({
    query: query.trim(),
    page: String(page),
    region,
    language,
  });
  const data = await readMovieServiceResponse(
    `${MOVIES_API_URL}/search?${params}`,
    "TMDB movie search service",
  );
  if (
    data?.success !== true ||
    data?.provider !== "tmdb" ||
    !Array.isArray(data.movies)
  ) {
    throw new Error("The TMDB movie search service returned an invalid response.");
  }
  return data;
}
