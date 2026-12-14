const seedData = require("../data/jaipur-directory.seed.json");
const CinemaDirectoryAttraction = require("../models/CinemaDirectoryAttraction");
const CinemaDirectoryMovie = require("../models/CinemaDirectoryMovie");
const CinemaDirectoryShowtime = require("../models/CinemaDirectoryShowtime");
const CinemaDirectoryVenue = require("../models/CinemaDirectoryVenue");
const { buildOwnerSuppliedRecords } = require("./cinemaDirectorySeed.service");

function insertedCount(result) {
  return result.upsertedCount || 0;
}

async function writeInsertOnly(Model, operations) {
  if (!operations.length) return { upsertedCount: 0 };
  return Model.collection.bulkWrite(operations, { ordered: true });
}

async function importOwnerSuppliedJaipurSchedule() {
  const records = buildOwnerSuppliedRecords(seedData);
  await Promise.all([
    CinemaDirectoryVenue.init(),
    CinemaDirectoryMovie.init(),
    CinemaDirectoryAttraction.init(),
    CinemaDirectoryShowtime.init(),
  ]);
  const now = new Date();
  const venuesWrite = await writeInsertOnly(
    CinemaDirectoryVenue,
    records.venues.map((venue) => ({
      updateOne: {
        filter: { slug: venue.slug },
        update: { $setOnInsert: { ...venue, createdAt: now, updatedAt: now } },
        upsert: true,
      },
    })),
  );
  const moviesWrite = await writeInsertOnly(
    CinemaDirectoryMovie,
    records.movies.map((movie) => ({
      updateOne: {
        filter: { slug: movie.slug },
        update: { $setOnInsert: { ...movie, createdAt: now, updatedAt: now } },
        upsert: true,
      },
    })),
  );

  const venueDocuments = await CinemaDirectoryVenue.find({
    slug: { $in: records.venues.map((venue) => venue.slug) },
  }).select("_id slug");
  const movieDocuments = await CinemaDirectoryMovie.find({
    slug: { $in: records.movies.map((movie) => movie.slug) },
  }).select("_id slug");
  const venueIds = new Map(venueDocuments.map((venue) => [venue.slug, venue._id]));
  const movieIds = new Map(movieDocuments.map((movie) => [movie.slug, movie._id]));

  if (
    venueIds.size !== records.venues.length ||
    movieIds.size !== records.movies.length
  ) {
    throw new Error("The directory import could not resolve every venue and movie.");
  }

  const attractionsWrite = await writeInsertOnly(
    CinemaDirectoryAttraction,
    records.attractions.map((attraction) => {
      const venue = venueIds.get(attraction.venueSlug);
      if (!venue) throw new Error(`Unknown attraction venue: ${attraction.venueSlug}`);
      const { venueSlug, ...fields } = attraction;
      return {
        updateOne: {
          filter: { slug: fields.slug },
          update: {
            $setOnInsert: {
              ...fields,
              venue,
              createdAt: now,
              updatedAt: now,
            },
          },
          upsert: true,
        },
      };
    }),
  );

  const attractionDocuments = await CinemaDirectoryAttraction.find({
    slug: { $in: records.attractions.map((attraction) => attraction.slug) },
  }).select("_id slug");
  const attractionIds = new Map(
    attractionDocuments.map((attraction) => [attraction.slug, attraction._id]),
  );
  if (attractionIds.size !== records.attractions.length) {
    throw new Error("The directory import could not resolve every attraction.");
  }

  const showtimesWrite = await writeInsertOnly(
    CinemaDirectoryShowtime,
    records.showtimes.map((showtime) => {
      const venue = venueIds.get(showtime.venueSlug);
      const target = showtime.targetType === "movie"
        ? movieIds.get(showtime.targetSlug)
        : attractionIds.get(showtime.targetSlug);
      if (!venue || !target) {
        throw new Error(`The directory import could not resolve ${showtime.recordKey}.`);
      }
      const {
        venueSlug,
        targetSlug,
        targetType,
        technologyNote,
        ...fields
      } = showtime;
      return {
        updateOne: {
          filter: { recordKey: showtime.recordKey },
          update: {
            $setOnInsert: {
              ...fields,
              venue,
              targetType,
              movie: targetType === "movie" ? target : null,
              attraction: targetType === "attraction" ? target : null,
              createdAt: now,
              updatedAt: now,
            },
          },
          upsert: true,
        },
      };
    }),
  );

  return {
    datasetId: records.datasetId,
    verificationStatus: "unverified",
    bookable: false,
    inserted: {
      venues: insertedCount(venuesWrite),
      movies: insertedCount(moviesWrite),
      attractions: insertedCount(attractionsWrite),
      showtimes: insertedCount(showtimesWrite),
    },
    expected: {
      venues: records.venues.length,
      movies: records.movies.length,
      attractions: records.attractions.length,
      showtimes: records.showtimes.length,
    },
  };
}

module.exports = { importOwnerSuppliedJaipurSchedule };
