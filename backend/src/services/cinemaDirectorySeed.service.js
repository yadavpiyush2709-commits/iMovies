const seedData = require("../data/jaipur-directory.seed.json");

const EXPECTED_MOVIE_COUNTS = {
  "avengers-doomsday": { venues: 18, showtimes: 221 },
  "maatrubhumi-may-war-rest-in-peace": { venues: 3, showtimes: 10 },
  "dune-part-three": { venues: 2, showtimes: 7 },
  eetha: { venues: 2, showtimes: 6 },
  ramayana: { venues: 1, showtimes: 1 },
  "gunmaaster-g9": { venues: 1, showtimes: 1 },
};

function parseTime(value) {
  const match = value.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)(?:\s*\(([^()]*)\))?$/i);
  if (!match) throw new Error(`Invalid owner-supplied time: ${value}`);
  const hour12 = Number(match[1]);
  const minute = Number(match[2]);
  if (hour12 < 1 || hour12 > 12 || minute > 59) {
    throw new Error(`Invalid owner-supplied time: ${value}`);
  }
  const period = match[3].toUpperCase();
  const hour = (hour12 % 12) + (period === "PM" ? 12 : 0);
  return {
    timeOfDay: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    timeMinutes: hour * 60 + minute,
    suppliedTimeText: `${match[1].padStart(2, "0")}:${match[2]} ${period}`,
    technologyNote: match[4]?.trim() || "",
  };
}

function parseFormat(sourceFormat) {
  const technologyFromParentheses = [...sourceFormat.matchAll(/\(([^()]*)\)/g)]
    .map((match) => match[1].trim())
    .filter(Boolean);
  const normalizedSource = sourceFormat.replace(/\([^()]*\)/g, " ").replace(/\s+/g, " ").trim();
  const formatMatch = normalizedSource.match(/\b(IMAX\s*2D|4DX\s*3D|4DX|3D|2D|7D)\b/i);
  if (!formatMatch) throw new Error(`Unsupported owner-supplied format: ${sourceFormat}`);
  const format = formatMatch[1].replace(/\s+/g, " ").toUpperCase();
  const technologyPrefix = normalizedSource
    .replace(formatMatch[0], " ")
    .replace(/\s+/g, " ")
    .trim();
  return {
    format,
    technology: [...new Set([technologyPrefix, ...technologyFromParentheses].filter(Boolean))],
  };
}

function assertUnique(items, field, label) {
  const values = items.map((item) => item[field]);
  if (values.some((value) => typeof value !== "string" || !value.trim()) ||
    new Set(values).size !== values.length) {
    throw new Error(`The supplied ${label} values must be present and unique.`);
  }
}

function buildOwnerSuppliedRecords(data = seedData) {
  if (
    data.verificationStatus !== "unverified" ||
    data.bookable !== false ||
    data.timezone !== "Asia/Kolkata"
  ) {
    throw new Error("The Jaipur schedule must remain unverified, non-bookable, and in IST.");
  }

  assertUnique(data.venues, "slug", "venue slugs");
  const venueIdentities = data.venues.map((venue) => [
    venue.name,
    venue.addressLine,
    venue.city,
    venue.postalCode,
  ].map((value) => value.trim().toLocaleLowerCase("en-IN")).join("|"));
  if (new Set(venueIdentities).size !== venueIdentities.length) {
    throw new Error("The supplied venue names and addresses must be unique.");
  }
  assertUnique(data.movies, "slug", "movie slugs");
  assertUnique(data.movies, "tmdbId", "TMDB movie IDs");
  assertUnique(data.attractions, "slug", "attraction slugs");
  const dateParts = typeof data.scheduleDate === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(data.scheduleDate)
    ? data.scheduleDate.split("-").map(Number)
    : [];
  const scheduleDate = dateParts.length === 3
    ? new Date(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]))
    : null;
  if (
    !scheduleDate ||
    scheduleDate.getUTCFullYear() !== dateParts[0] ||
    scheduleDate.getUTCMonth() !== dateParts[1] - 1 ||
    scheduleDate.getUTCDate() !== dateParts[2]
  ) {
    throw new Error("The supplied Jaipur schedule date is invalid.");
  }
  for (const venue of data.venues) {
    if (!/^\d{6}$/.test(venue.postalCode) || venue.city !== "Jaipur" || venue.country !== "India") {
      throw new Error(`Invalid Jaipur venue location data for ${venue.slug}.`);
    }
  }

  const venueSlugs = new Set(data.venues.map((venue) => venue.slug));
  const movieSlugs = new Set(data.movies.map((movie) => movie.slug));
  const attractionSlugs = new Set(data.attractions.map((attraction) => attraction.slug));
  const seenRecordKeys = new Set();
  const showtimes = [];

  for (const group of data.groups) {
    if (!venueSlugs.has(group.venueSlug)) {
      throw new Error(`Unknown venue in schedule: ${group.venueSlug}`);
    }
    if (
      group.targetType === "movie" && !movieSlugs.has(group.targetSlug) ||
      group.targetType === "attraction" && !attractionSlugs.has(group.targetSlug)
    ) {
      throw new Error(`Unknown schedule target: ${group.targetSlug}`);
    }
    if (
      !["movie", "attraction"].includes(group.targetType) ||
      !Array.isArray(group.times) ||
      !group.times.length
    ) {
      throw new Error(`Invalid schedule group for ${group.venueSlug}.`);
    }

    const format = parseFormat(group.sourceFormat);
    for (const timeText of group.times) {
      const time = parseTime(timeText);
      const screeningTechnology = [...new Set([
        ...format.technology,
        time.technologyNote,
      ].filter(Boolean))];
      const recordKey = [
        data.datasetId,
        group.venueSlug,
        group.targetType,
        group.targetSlug,
        data.scheduleDate,
        time.timeOfDay,
        group.language.toLowerCase(),
        format.format,
        screeningTechnology.join("|").toLowerCase(),
      ].join(":");
      if (seenRecordKeys.has(recordKey)) {
        throw new Error(`Duplicate owner-supplied schedule item: ${recordKey}`);
      }
      seenRecordKeys.add(recordKey);
      showtimes.push({
        recordKey,
        venueSlug: group.venueSlug,
        targetType: group.targetType,
        targetSlug: group.targetSlug,
        scheduleDate: data.scheduleDate,
        ...time,
        language: group.language,
        format: format.format,
        displayFormat: group.sourceFormat,
        screeningTechnology,
        timezone: data.timezone,
        verificationStatus: "unverified",
        sourceDatasetId: data.datasetId,
        status: "listed",
      });
    }
  }

  const movieSummaries = Object.fromEntries(data.movies.map((movie) => {
    const records = showtimes.filter((item) =>
      item.targetType === "movie" && item.targetSlug === movie.slug);
    return [movie.slug, {
      venues: new Set(records.map((item) => item.venueSlug)).size,
      showtimes: records.length,
    }];
  }));
  for (const [slug, expected] of Object.entries(EXPECTED_MOVIE_COUNTS)) {
    if (
      movieSummaries[slug]?.venues !== expected.venues ||
      movieSummaries[slug]?.showtimes !== expected.showtimes
    ) {
      throw new Error(`Supplied schedule counts do not match for ${slug}.`);
    }
  }

  if (
    data.venues.length !== 21 ||
    data.venues.filter((venue) => venue.venueType === "cinema").length !== 20 ||
    data.venues.filter((venue) => venue.venueType === "entertainment").length !== 1 ||
    data.movies.length !== 6 ||
    data.attractions.length !== 3 ||
    showtimes.filter((item) => item.targetType === "movie").length !== 246 ||
    showtimes.filter((item) => item.targetType === "attraction").length !== 22 ||
    showtimes.length !== 268
  ) {
    throw new Error("Supplied Jaipur directory totals do not match the reviewed dataset.");
  }

  return {
    venues: data.venues.map((venue) => ({
      ...venue,
      verificationStatus: "unverified",
      sourceDatasetId: data.datasetId,
      sourceLabel: data.sourceLabel,
      isActive: true,
    })),
    movies: data.movies.map((movie) => ({
      ...movie,
      sourceDatasetId: data.datasetId,
      verificationStatus: "unverified",
      isActive: true,
    })),
    attractions: data.attractions.map((attraction) => ({
      ...attraction,
      sourceDatasetId: data.datasetId,
      verificationStatus: "unverified",
      isActive: true,
    })),
    showtimes,
    datasetId: data.datasetId,
    scheduleDate: data.scheduleDate,
    timezone: data.timezone,
    sourceLabel: data.sourceLabel,
  };
}

module.exports = {
  EXPECTED_MOVIE_COUNTS,
  assertUnique,
  buildOwnerSuppliedRecords,
  parseFormat,
  parseTime,
};
