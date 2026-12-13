const https = require("https");

const API_BASE_URL = "https://api.themoviedb.org/3";
const CACHE_DURATION_MS = 15 * 60 * 1000;
const DETAILS_CACHE_DURATION_MS = 60 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10000;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const MIN_CATALOGUE_SIZE = 100;
const MAX_DISCOVER_PAGES = 10;
const MAX_PAGE = 500;
const DEFAULT_TMDB_REGION = "IN";
const DEFAULT_TMDB_LANGUAGE = "en-US";
const COLLECTION_PATHS = {
  "now-playing": "movie/now_playing",
  upcoming: "movie/upcoming",
  popular: "movie/popular",
  "top-rated": "movie/top_rated",
};

let discoveryCache;
let discoveryRequest;
let imageConfigurationCache;
let genreCache;
const collectionCache = new Map();
const collectionRequests = new Map();
const detailsCache = new Map();
const detailsRequests = new Map();

function serviceError(message, code, statusCode, retryAfter) {
  const error = new Error(message);
  error.code = code;
  error.statusCode = statusCode;
  if (retryAfter) error.retryAfter = retryAfter;
  return error;
}

function getRegionalParameters(region, language) {
  const rawRegion = region === undefined ? process.env.TMDB_REGION || DEFAULT_TMDB_REGION : region;
  const rawLanguage = language === undefined ? process.env.TMDB_LANGUAGE || DEFAULT_TMDB_LANGUAGE : language;

  if (typeof rawRegion !== "string" || !/^[A-Za-z]{2}$/.test(rawRegion.trim())) {
    throw serviceError("TMDB region must be a two-letter country code.", "INVALID_TMDB_REGION", 400);
  }
  if (typeof rawLanguage !== "string" || !/^[A-Za-z]{2}(?:-[A-Za-z]{2})?$/.test(rawLanguage.trim())) {
    throw serviceError("TMDB language must be a valid language code.", "INVALID_TMDB_LANGUAGE", 400);
  }

  return {
    region: rawRegion.trim().toUpperCase(),
    language: rawLanguage.trim(),
  };
}

function getAccessToken() {
  const token = process.env.TMDB_ACCESS_TOKEN?.trim();
  if (!token) {
    throw serviceError(
      "TMDB movie discovery is not configured. Add TMDB_ACCESS_TOKEN to the backend environment.",
      "TMDB_NOT_CONFIGURED",
      503,
    );
  }
  return token;
}

function requestTmdb(path, parameters = {}) {
  const token = getAccessToken();
  const url = new URL(`${API_BASE_URL}/${path.replace(/^\/+/, "")}`);
  Object.entries(parameters).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(key, String(value));
    }
  });

  return new Promise((resolve, reject) => {
    let settled = false;
    let responseBytes = 0;
    const chunks = [];
    const settleError = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };

    const request = https.request(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
    }, (response) => {
      response.on("data", (chunk) => {
        responseBytes += chunk.length;
        if (responseBytes > MAX_RESPONSE_BYTES) {
          response.destroy();
          settleError(serviceError(
            "TMDB returned a response that was too large.",
            "TMDB_RESPONSE_TOO_LARGE",
            502,
          ));
          return;
        }
        chunks.push(chunk);
      });

      response.on("end", () => {
        if (settled) return;
        const statusCode = response.statusCode || 502;
        if (statusCode < 200 || statusCode >= 300) {
          const retryAfter = response.headers["retry-after"];
          if (statusCode === 429) {
            settleError(serviceError(
              "TMDB is temporarily rate-limiting requests. Please try again shortly.",
              "TMDB_RATE_LIMITED",
              503,
              retryAfter,
            ));
            return;
          }
          if (statusCode === 404) {
            settleError(serviceError(
              "TMDB could not find this movie.",
              "TMDB_MOVIE_NOT_FOUND",
              404,
            ));
            return;
          }
          if (statusCode === 401 || statusCode === 403) {
            settleError(serviceError(
              "TMDB authentication failed. Verify the backend TMDB_ACCESS_TOKEN.",
              "TMDB_AUTH_FAILED",
              502,
            ));
            return;
          }
          settleError(serviceError(
            "TMDB could not complete the movie request.",
            "TMDB_UPSTREAM_ERROR",
            502,
          ));
          return;
        }

        try {
          const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
          settled = true;
          resolve(data);
        } catch {
          settleError(serviceError(
            "TMDB returned invalid JSON.",
            "TMDB_INVALID_RESPONSE",
            502,
          ));
        }
      });

      response.on("error", () => {
        settleError(serviceError(
          "Unable to read the TMDB response.",
          "TMDB_RESPONSE_ERROR",
          502,
        ));
      });
    });

    request.setTimeout(REQUEST_TIMEOUT_MS, () => {
      request.destroy();
      settleError(serviceError(
        "TMDB did not respond before the request timed out.",
        "TMDB_TIMEOUT",
        504,
      ));
    });
    request.on("error", () => {
      settleError(serviceError(
        "Unable to connect to TMDB.",
        "TMDB_CONNECTION_ERROR",
        502,
      ));
    });
    request.end();
  });
}

function getImageUrl(path, size, secureBaseUrl) {
  if (typeof path !== "string" || !path.startsWith("/") || !secureBaseUrl) {
    return "";
  }
  return `${secureBaseUrl}${size}${path}`;
}

function chooseImageSize(availableSizes, preferredSize) {
  return availableSizes.includes(preferredSize) ? preferredSize : "original";
}

async function getImageConfiguration() {
  if (imageConfigurationCache && imageConfigurationCache.expiresAt > Date.now()) {
    return imageConfigurationCache.value;
  }

  const data = await requestTmdb("configuration");
  const images = data?.images;
  if (
    typeof images?.secure_base_url !== "string" ||
    !Array.isArray(images.poster_sizes) ||
    !Array.isArray(images.backdrop_sizes)
  ) {
    throw serviceError(
      "TMDB image configuration is incomplete.",
      "TMDB_INVALID_CONFIGURATION",
      502,
    );
  }

  const configuration = {
    secureBaseUrl: images.secure_base_url,
    posterSize: chooseImageSize(images.poster_sizes, "w500"),
    backdropSize: chooseImageSize(images.backdrop_sizes, "w1280"),
  };
  imageConfigurationCache = {
    value: configuration,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  };
  return configuration;
}

async function getGenreNames() {
  if (genreCache && genreCache.expiresAt > Date.now()) {
    return genreCache.value;
  }

  const data = await requestTmdb("genre/movie/list", { language: "en" });
  if (!Array.isArray(data?.genres)) {
    throw serviceError(
      "TMDB returned an invalid movie genre list.",
      "TMDB_INVALID_GENRES",
      502,
    );
  }

  const names = new Map(data.genres.map((genre) => [genre.id, genre.name]));
  genreCache = {
    value: names,
    expiresAt: Date.now() + 24 * 60 * 60 * 1000,
  };
  return names;
}

function deduplicateMovies(movies) {
  const unique = new Map();
  for (const movie of movies) {
    if (Number.isSafeInteger(movie?.id) && movie.id > 0 && !unique.has(movie.id)) {
      unique.set(movie.id, movie);
    }
  }
  return [...unique.values()];
}

function languageName(code) {
  if (typeof code !== "string" || !code) return "";
  try {
    return new Intl.DisplayNames(["en"], { type: "language" }).of(code) || code;
  } catch {
    return code;
  }
}

function normalizeMovie(movie, genreNames, imageConfiguration) {
  const voteCount = Number.isSafeInteger(movie.vote_count) && movie.vote_count >= 0
    ? movie.vote_count
    : 0;
  const voteAverage = Number.isFinite(movie.vote_average) ? movie.vote_average : 0;
  const rating = voteAverage > 0 && voteAverage <= 10
    ? voteAverage
    : null;

  return {
    tmdbId: String(movie.id),
    title: typeof movie.title === "string" ? movie.title : "",
    originalTitle: typeof movie.original_title === "string" ? movie.original_title : "",
    overview: typeof movie.overview === "string" ? movie.overview : "",
    poster: getImageUrl(movie.poster_path, imageConfiguration.posterSize, imageConfiguration.secureBaseUrl),
    backdrop: getImageUrl(movie.backdrop_path, imageConfiguration.backdropSize, imageConfiguration.secureBaseUrl),
    releaseDate: /^\d{4}-\d{2}-\d{2}$/.test(movie.release_date || "") ? movie.release_date : "",
    genres: Array.isArray(movie.genre_ids)
      ? movie.genre_ids.map((id) => genreNames.get(id)).filter(Boolean)
      : [],
    originalLanguage: typeof movie.original_language === "string" ? movie.original_language : "",
    language: languageName(movie.original_language),
    rating,
    voteCount,
  };
}

function resultMovies(response) {
  if (!Array.isArray(response?.results)) {
    throw serviceError(
      "TMDB returned an invalid movie list.",
      "TMDB_INVALID_MOVIES",
      502,
    );
  }
  return response.results;
}

function idsFrom(response) {
  return resultMovies(response)
    .map((movie) => movie.id)
    .filter((id) => Number.isSafeInteger(id) && id > 0);
}

function validatePage(page) {
  const normalizedPage = Number(page);
  if (!Number.isInteger(normalizedPage) || normalizedPage < 1 || normalizedPage > MAX_PAGE) {
    throw serviceError(
      `TMDB page must be an integer between 1 and ${MAX_PAGE}.`,
      "INVALID_TMDB_PAGE",
      400,
    );
  }
  return normalizedPage;
}

async function getNormalizedMoviePage(cacheKey, path, parameters) {
  getAccessToken();
  const cached = collectionCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  if (collectionRequests.has(cacheKey)) return collectionRequests.get(cacheKey);

  const request = Promise.all([
    requestTmdb(path, parameters),
    getGenreNames(),
    getImageConfiguration(),
  ])
    .then(([response, genreNames, imageConfiguration]) => {
      const movies = deduplicateMovies(resultMovies(response)).map((movie) =>
        normalizeMovie(movie, genreNames, imageConfiguration));
      const value = {
        movies,
        page: Number.isInteger(response.page) ? response.page : parameters.page,
        totalPages: Number.isInteger(response.total_pages) ? response.total_pages : 0,
        totalResults: Number.isInteger(response.total_results) ? response.total_results : movies.length,
      };
      if (collectionCache.size >= 300) {
        collectionCache.delete(collectionCache.keys().next().value);
      }
      collectionCache.set(cacheKey, {
        value,
        expiresAt: Date.now() + CACHE_DURATION_MS,
      });
      return value;
    })
    .finally(() => {
      collectionRequests.delete(cacheKey);
    });
  collectionRequests.set(cacheKey, request);
  return request;
}

async function getMovieCollection(category, page = 1, region, language) {
  const path = COLLECTION_PATHS[category];
  if (!path) {
    throw serviceError("Unsupported TMDB movie collection.", "INVALID_TMDB_COLLECTION", 400);
  }
  const normalizedPage = validatePage(page);
  const regionalParameters = getRegionalParameters(region, language);
  return getNormalizedMoviePage(
    `collection:${category}:${regionalParameters.region}:${regionalParameters.language}:${normalizedPage}`,
    path,
    { include_adult: false, ...regionalParameters, page: normalizedPage },
  );
}

async function searchMovies(query, page = 1, region, language) {
  if (typeof query !== "string" || !query.trim() || query.trim().length > 100) {
    throw serviceError(
      "A movie search query between 1 and 100 characters is required.",
      "INVALID_TMDB_SEARCH",
      400,
    );
  }
  const normalizedPage = validatePage(page);
  const normalizedQuery = query.trim();
  const regionalParameters = getRegionalParameters(region, language);
  return getNormalizedMoviePage(
    `search:${regionalParameters.region}:${regionalParameters.language}:${normalizedQuery.toLocaleLowerCase("en")}:${normalizedPage}`,
    "search/movie",
    {
      include_adult: false,
      ...regionalParameters,
      page: normalizedPage,
      query: normalizedQuery,
    },
  );
}

function combineIds(...lists) {
  return [...new Set(lists.flat().map((id) => String(id)))];
}

async function fetchCoreCataloguePages() {
  const pageResponses = await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      requestTmdb("discover/movie", {
        include_adult: false,
        language: "en-US",
        sort_by: "popularity.desc",
        page: index + 1,
      })),
  );
  let movies = deduplicateMovies(pageResponses.flatMap(resultMovies));

  for (let page = 6; movies.length < MIN_CATALOGUE_SIZE && page <= MAX_DISCOVER_PAGES; page += 1) {
    movies = deduplicateMovies([
      ...movies,
      ...resultMovies(await requestTmdb("discover/movie", {
        include_adult: false,
        language: "en-US",
        sort_by: "popularity.desc",
        page,
      })),
    ]);
  }

  if (movies.length < MIN_CATALOGUE_SIZE) {
    throw serviceError(
      "TMDB returned fewer than 100 distinct movies. The discovery catalogue is temporarily incomplete.",
      "TMDB_CATALOGUE_INCOMPLETE",
      502,
    );
  }

  return movies;
}

async function fetchOptionalCategories() {
  const regionalParameters = getRegionalParameters();
  const endpoints = {
    trending: ["trending/movie/week", {}],
    popular: ["movie/popular", {}],
    topRated: ["movie/top_rated", {}],
    nowPlaying: ["movie/now_playing", regionalParameters],
    upcoming: ["movie/upcoming", regionalParameters],
    bollywood: ["discover/movie", {
      include_adult: false,
      sort_by: "popularity.desc",
      with_original_language: "hi",
    }],
    hollywood: ["discover/movie", {
      include_adult: false,
      sort_by: "popularity.desc",
      with_origin_country: "US",
      with_original_language: "en",
    }],
    indianCinema: ["discover/movie", {
      include_adult: false,
      sort_by: "popularity.desc",
      with_origin_country: "IN",
    }],
  };

  const warnings = [];
  const entries = await Promise.all(Object.entries(endpoints).map(async ([name, [path, parameters]]) => {
    try {
      return [name, await requestTmdb(path, parameters)];
    } catch {
      warnings.push(`${name} movie collection could not be loaded.`);
      return [name, { results: [] }];
    }
  }));
  return { categories: Object.fromEntries(entries), warnings };
}

async function buildDiscoveryCatalogue() {
  const [imageConfiguration, genreNames, coreMovies, optional] = await Promise.all([
    getImageConfiguration(),
    getGenreNames(),
    fetchCoreCataloguePages(),
    fetchOptionalCategories(),
  ]);
  const rawMovies = deduplicateMovies([
    ...coreMovies,
    ...Object.values(optional.categories).flatMap(resultMovies),
  ]);
  const normalizedMovies = rawMovies.map((movie) =>
    normalizeMovie(movie, genreNames, imageConfiguration));
  const allById = new Map(normalizedMovies.map((movie) => [movie.tmdbId, movie]));
  const categoryIds = Object.fromEntries(
    Object.entries(optional.categories).map(([name, result]) => [name, idsFrom(result)]),
  );
  const indianLanguages = new Set(["hi", "ta", "te", "ml", "kn", "bn", "mr", "pa", "gu", "or"]);
  const today = new Date();
  const recentlyReleased = normalizedMovies
    .filter((movie) => {
      if (!movie.releaseDate) return false;
      const releaseTime = new Date(`${movie.releaseDate}T00:00:00Z`).getTime();
      const age = today.getTime() - releaseTime;
      return age >= 0 && age <= 180 * 24 * 60 * 60 * 1000;
    })
    .sort((left, right) => right.releaseDate.localeCompare(left.releaseDate))
    .map((movie) => movie.tmdbId);

  categoryIds.indianCinema = combineIds(
    categoryIds.indianCinema,
    normalizedMovies
      .filter((movie) => indianLanguages.has(movie.originalLanguage))
      .map((movie) => movie.tmdbId),
  );
  categoryIds.recentlyReleased = recentlyReleased;

  const missingCategoryIds = Object.values(categoryIds).flat()
    .filter((id) => !allById.has(String(id)));
  if (missingCategoryIds.length) {
    throw serviceError(
      "TMDB category results did not contain complete movie records.",
      "TMDB_INCOMPLETE_CATEGORIES",
      502,
    );
  }

  return {
    movies: normalizedMovies,
    categories: categoryIds,
    totalDistinctMovies: normalizedMovies.length,
    warnings: optional.warnings,
  };
}

async function getMovieDiscovery() {
  getAccessToken();
  if (discoveryCache && discoveryCache.expiresAt > Date.now()) {
    return discoveryCache.value;
  }
  if (discoveryRequest) return discoveryRequest;

  discoveryRequest = buildDiscoveryCatalogue()
    .then((catalogue) => {
      discoveryCache = {
        value: catalogue,
        expiresAt: Date.now() + CACHE_DURATION_MS,
      };
      return catalogue;
    })
    .finally(() => {
      discoveryRequest = null;
    });
  return discoveryRequest;
}

function normalizeMovieDetails(movie, genreNames, imageConfiguration) {
  const base = normalizeMovie({
    ...movie,
    genre_ids: Array.isArray(movie.genres) ? movie.genres.map((genre) => genre.id) : [],
  }, genreNames, imageConfiguration);
  const officialTrailerVideos = (Array.isArray(movie.videos?.results) ? movie.videos.results : [])
    .filter((video) =>
      video.site === "YouTube" &&
      video.type === "Trailer" &&
      video.official === true &&
      typeof video.key === "string" &&
      /^[\w-]{6,}$/.test(video.key));
  const getVideoLanguage = (video) =>
    typeof video.iso_639_1 === "string" ? video.iso_639_1.toLowerCase() : "";
  const preferredTrailerLanguages = [...new Set([
    "hi",
    "en",
    typeof movie.original_language === "string"
      ? movie.original_language.toLowerCase()
      : "",
  ].filter(Boolean))];
  const prioritizedTrailerVideos = officialTrailerVideos
    .filter((video) => preferredTrailerLanguages.includes(getVideoLanguage(video)))
    .sort((first, second) =>
      preferredTrailerLanguages.indexOf(getVideoLanguage(first)) -
      preferredTrailerLanguages.indexOf(getVideoLanguage(second)));
  const selectedTrailerVideos = prioritizedTrailerVideos.length > 0
    ? [
      ...prioritizedTrailerVideos,
      ...officialTrailerVideos.filter((video) =>
        !preferredTrailerLanguages.includes(getVideoLanguage(video))),
    ]
    : [];
  const officialTrailers = selectedTrailerVideos.map((video) => ({
    name: video.name,
    key: video.key,
    embedUrl: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.key)}`,
    url: `https://www.youtube.com/watch?v=${encodeURIComponent(video.key)}`,
  }));
  const cast = (Array.isArray(movie.credits?.cast) ? movie.credits.cast : [])
    .filter((person) => typeof person.name === "string")
    .slice(0, 12)
    .map((person) => ({
      name: person.name,
      character: typeof person.character === "string" ? person.character : "",
    }));
  const sourceCrew = Array.isArray(movie.credits?.crew) ? movie.credits.crew : [];
  const director = sourceCrew
    .find((person) => person.job === "Director" && typeof person.name === "string");
  const crew = sourceCrew
    .filter((person) =>
      typeof person.name === "string" &&
      typeof person.job === "string" &&
      person.job !== "Director")
    .slice(0, 12)
    .map((person) => ({ name: person.name, job: person.job }));
  const normalizeImages = (images, size) => (Array.isArray(images) ? images : [])
    .map((image) => getImageUrl(image.file_path, size, imageConfiguration.secureBaseUrl))
    .filter(Boolean)
    .slice(0, 12);
  const recommendations = [
    ...(Array.isArray(movie.recommendations?.results) ? movie.recommendations.results : []),
    ...(Array.isArray(movie.similar?.results) ? movie.similar.results : []),
  ];
  const normalizedRecommendations = deduplicateMovies(recommendations)
    .filter((recommendation) => recommendation.id !== movie.id)
    .slice(0, 12)
    .map((recommendation) => normalizeMovie(recommendation, genreNames, imageConfiguration));

  return {
    ...base,
    originalTitle: typeof movie.original_title === "string" ? movie.original_title : "",
    runtimeMinutes: Number.isInteger(movie.runtime) && movie.runtime > 0 ? movie.runtime : null,
    cast,
    director: director?.name || "",
    crew,
    trailers: officialTrailers,
    posters: normalizeImages(movie.images?.posters, imageConfiguration.posterSize),
    backdrops: normalizeImages(movie.images?.backdrops, imageConfiguration.backdropSize),
    recommendations: normalizedRecommendations,
  };
}

async function getMovieDetails(tmdbId) {
  getAccessToken();
  if (!/^\d{1,15}$/.test(tmdbId)) {
    throw serviceError("TMDB movie ID must be a positive numeric ID.", "INVALID_TMDB_ID", 400);
  }

  const cached = detailsCache.get(tmdbId);
  if (cached && cached.expiresAt > Date.now()) return cached.value;
  if (detailsRequests.has(tmdbId)) return detailsRequests.get(tmdbId);

  const detailRequest = Promise.all([
    requestTmdb(`movie/${tmdbId}`, {
      append_to_response: "credits,images,recommendations,similar",
      language: "en-US",
    }),
    getGenreNames(),
    getImageConfiguration(),
  ])
    .then(async ([movie, genreNames, imageConfiguration]) => {
      if (!movie || String(movie.id) !== tmdbId || typeof movie.title !== "string") {
        throw serviceError(
          "TMDB returned invalid movie details.",
          "TMDB_INVALID_DETAILS",
          502,
        );
      }
      const originalLanguage = typeof movie.original_language === "string" &&
        /^[a-z]{2}$/i.test(movie.original_language)
        ? movie.original_language.toLowerCase()
        : "";
      const videoLanguages = [...new Set(["hi", "en", originalLanguage].filter(Boolean))];
      const trailerRequestStartedAt = Date.now();
      try {
        movie.videos = await requestTmdb(`movie/${tmdbId}/videos`, {
          language: "en-US",
          include_video_language: videoLanguages.join(","),
        });
      } catch (error) {
        if (["TMDB_TIMEOUT", "TMDB_CONNECTION_ERROR", "TMDB_RESPONSE_ERROR"].includes(error.code)) {
          console.warn("TMDB trailer request failed.", {
            tmdbMovieId: tmdbId,
            requestedLanguages: videoLanguages,
            errorCode: error.code,
            elapsedMs: Date.now() - trailerRequestStartedAt,
          });
        }
        throw error;
      }
      const details = normalizeMovieDetails(movie, genreNames, imageConfiguration);
      const videoResults = Array.isArray(movie.videos?.results) ? movie.videos.results : [];
      const selectedTrailer = details.trailers[0];
      const selectedVideo = selectedTrailer
        ? videoResults.find((video) => video.key === selectedTrailer.key)
        : null;
      const returnedVideoLanguages = [...new Set(videoResults
        .map((video) => typeof video.iso_639_1 === "string" ? video.iso_639_1.toLowerCase() : "")
        .filter((language) => /^[a-z]{2}$/.test(language)))];
      console.info("TMDB trailer selection.", {
        tmdbMovieId: tmdbId,
        requestedLanguages: videoLanguages,
        returnedVideoLanguages,
        selectedTrailer: selectedVideo ? {
          tmdbVideoId: selectedVideo.id || null,
          language: typeof selectedVideo.iso_639_1 === "string"
            ? selectedVideo.iso_639_1.toLowerCase()
            : null,
          type: selectedVideo.type,
          site: selectedVideo.site,
          official: selectedVideo.official,
        } : null,
      });
      if (detailsCache.size >= 200) {
        detailsCache.delete(detailsCache.keys().next().value);
      }
      detailsCache.set(tmdbId, {
        value: details,
        expiresAt: Date.now() + DETAILS_CACHE_DURATION_MS,
      });
      return details;
    })
    .finally(() => {
      detailsRequests.delete(tmdbId);
    });
  detailsRequests.set(tmdbId, detailRequest);
  return detailRequest;
}

module.exports = {
  getMovieDetails,
  getMovieCollection,
  getMovieDiscovery,
  searchMovies,
  normalizeMovie,
  normalizeMovieDetails,
  deduplicateMovies,
  getImageUrl,
};
