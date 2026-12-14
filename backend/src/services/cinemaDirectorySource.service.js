const seedData = require("../data/jaipur-directory.seed.json");
const { buildOwnerSuppliedRecords } = require("./cinemaDirectorySeed.service");

const records = buildOwnerSuppliedRecords(seedData);
const venues = new Map(records.venues.map((venue) => [venue.slug, venue]));
const movies = new Map(records.movies.map((movie) => [movie.slug, movie]));
const attractions = new Map(records.attractions.map((item) => [item.slug, item]));

function getOwnerSuppliedShowtime(recordKey) {
  const showtime = records.showtimes.find((item) => item.recordKey === recordKey);
  if (!showtime) return null;
  return {
    ...showtime,
    venue: venues.get(showtime.venueSlug),
    movie: showtime.targetType === "movie" ? movies.get(showtime.targetSlug) : null,
    attraction: showtime.targetType === "attraction" ? attractions.get(showtime.targetSlug) : null,
  };
}

function getOwnerSuppliedSnapshot() {
  const movieCounts = new Map();
  const venueCounts = new Map();
  const attractionsByVenue = new Map();
  for (const showtime of records.showtimes) {
    if (showtime.targetType === "movie") {
      movieCounts.set(showtime.targetSlug, [...(movieCounts.get(showtime.targetSlug) || []), showtime]);
    } else {
      attractionsByVenue.set(showtime.venueSlug, [
        ...(attractionsByVenue.get(showtime.venueSlug) || []),
        showtime,
      ]);
    }
    venueCounts.set(showtime.venueSlug, [...(venueCounts.get(showtime.venueSlug) || []), showtime]);
  }

  const publicVenues = records.venues.map((venue) => {
    const showtimes = venueCounts.get(venue.slug) || [];
    return {
      ...venue,
      _id: venue.slug,
      movieCount: new Set(showtimes.filter((item) => item.targetType === "movie").map((item) => item.targetSlug)).size,
      attractionCount: new Set(showtimes.filter((item) => item.targetType === "attraction").map((item) => item.targetSlug)).size,
      showtimeCount: showtimes.length,
      languages: [...new Set(showtimes.map((item) => item.language))].sort(),
      formats: [...new Set(showtimes.map((item) => item.format))].sort(),
      verificationStatus: "unverified",
      bookable: false,
    };
  });
  const publicMovies = records.movies.map((movie) => {
    const shows = movieCounts.get(movie.slug) || [];
    return {
      ...movie,
      _id: movie.slug,
      posterUrl: movie.posterPath ? `https://image.tmdb.org/t/p/w500${movie.posterPath}` : "",
      cinemaCount: new Set(shows.map((show) => show.venueSlug)).size,
      showtimeCount: shows.length,
      verificationStatus: "unverified",
      bookable: false,
    };
  });
  const publicAttractions = records.attractions.map((attraction) => {
    const shows = attractionsByVenue.get(attraction.venueSlug) || [];
    return {
      ...attraction,
      _id: attraction.slug,
      venue: {
        ...venues.get(attraction.venueSlug),
        _id: attraction.venueSlug,
        verificationStatus: "unverified",
        bookable: false,
      },
      showtimeCount: shows.filter((show) => show.targetSlug === attraction.slug).length,
      verificationStatus: "unverified",
      bookable: false,
    };
  });
  const publicShowtimes = records.showtimes.map((showtime) => {
    const venue = venues.get(showtime.venueSlug);
    const target = showtime.targetType === "movie"
      ? movies.get(showtime.targetSlug)
      : attractions.get(showtime.targetSlug);
    return {
      ...showtime,
      _id: showtime.recordKey,
      venue: { ...venue, _id: venue.slug, verificationStatus: "unverified", bookable: false },
      movie: showtime.targetType === "movie" ? { ...target, _id: target.slug } : null,
      attraction: showtime.targetType === "attraction" ? { ...target, _id: target.slug } : null,
      verificationStatus: "unverified",
      bookable: false,
    };
  });
  return {
    datasetId: records.datasetId,
    scheduleDate: records.scheduleDate,
    timezone: records.timezone,
    sourceLabel: records.sourceLabel,
    verificationStatus: "unverified",
    bookable: false,
    venues: publicVenues,
    movies: publicMovies,
    attractions: publicAttractions,
    showtimes: publicShowtimes,
  };
}

module.exports = {
  getOwnerSuppliedShowtime,
  getOwnerSuppliedSnapshot,
};
