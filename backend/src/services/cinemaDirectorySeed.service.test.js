const seedData = require("../data/jaipur-directory.seed.json");
const mongoose = require("mongoose");
const CinemaDirectoryAttraction = require("../models/CinemaDirectoryAttraction");
const CinemaDirectoryMovie = require("../models/CinemaDirectoryMovie");
const CinemaDirectoryShowtime = require("../models/CinemaDirectoryShowtime");
const CinemaDirectoryVenue = require("../models/CinemaDirectoryVenue");
const {
  buildOwnerSuppliedRecords,
  parseFormat,
  parseTime,
} = require("./cinemaDirectorySeed.service");

describe("owner-supplied Jaipur cinema directory data", () => {
  test("parses all supplied locations and schedule entries without creating booking inventory", () => {
    const records = buildOwnerSuppliedRecords();

    expect(records).toMatchObject({
      datasetId: "jaipur-2026-12-17-owner-supplied-v1",
      scheduleDate: "2026-12-17",
      timezone: "Asia/Kolkata",
      sourceLabel: "Manually supplied by the website owner; not independently verified.",
    });
    expect(records.venues).toHaveLength(21);
    expect(records.venues.filter((venue) => venue.venueType === "cinema")).toHaveLength(20);
    expect(records.venues.filter((venue) => venue.venueType === "entertainment")).toHaveLength(1);
    expect(records.movies).toHaveLength(6);
    expect(records.attractions).toHaveLength(3);
    expect(records.showtimes).toHaveLength(268);
    expect(records.showtimes.filter((item) => item.targetType === "movie")).toHaveLength(246);
    expect(records.showtimes.filter((item) => item.targetType === "attraction")).toHaveLength(22);
    expect(records.showtimes.every((showtime) =>
      showtime.verificationStatus === "unverified" &&
      showtime.status === "listed" &&
      !("price" in showtime) &&
      !("seats" in showtime) &&
      !("bookable" in showtime))).toBe(true);
  });

  test("preserves midnight, technology notes, and supplied format labels", () => {
    expect(parseTime("12:05 AM")).toMatchObject({
      timeOfDay: "00:05",
      timeMinutes: 5,
    });
    expect(parseTime("11:45 PM (Maximum-Atmos)").technologyNote).toBe("Maximum-Atmos");
    expect(parseFormat("Hindi Atmos (Dolby Atmos) 3D")).toMatchObject({
      format: "3D",
      technology: ["Hindi Atmos", "Dolby Atmos"],
    });
  });

  test("rejects duplicated schedule identities and invalid owner-supplied times", () => {
    const duplicate = structuredClone(seedData);
    duplicate.groups[0].times.push(duplicate.groups[0].times[0]);
    expect(() => buildOwnerSuppliedRecords(duplicate)).toThrow(/Duplicate owner-supplied schedule item/);
    expect(() => parseTime("13:80 PM")).toThrow(/Invalid owner-supplied time/);
  });

  test("rejects duplicate venues and invalid dates rather than normalizing the input", () => {
    const duplicateVenue = structuredClone(seedData);
    duplicateVenue.venues[1].slug = duplicateVenue.venues[0].slug;
    expect(() => buildOwnerSuppliedRecords(duplicateVenue)).toThrow(/venue slugs/);

    const invalidDate = structuredClone(seedData);
    invalidDate.scheduleDate = "2026-02-31";
    expect(() => buildOwnerSuppliedRecords(invalidDate)).toThrow(/schedule date is invalid/);
  });

  test("every supplied listing satisfies the isolated directory schemas", async () => {
    const records = buildOwnerSuppliedRecords();
    const venueIds = new Map(records.venues.map((venue) => [
      venue.slug,
      new mongoose.Types.ObjectId(),
    ]));
    const movieIds = new Map(records.movies.map((movie) => [
      movie.slug,
      new mongoose.Types.ObjectId(),
    ]));
    const attractionIds = new Map(records.attractions.map((attraction) => [
      attraction.slug,
      new mongoose.Types.ObjectId(),
    ]));

    await Promise.all([
      ...records.venues.map((venue) => new CinemaDirectoryVenue(venue).validate()),
      ...records.movies.map((movie) => new CinemaDirectoryMovie(movie).validate()),
      ...records.attractions.map((attraction) => {
        const { venueSlug, ...fields } = attraction;
        return new CinemaDirectoryAttraction({
          ...fields,
          venue: venueIds.get(venueSlug),
        }).validate();
      }),
      ...records.showtimes.map((showtime) => {
        const { venueSlug, targetSlug, targetType, technologyNote, ...fields } = showtime;
        return new CinemaDirectoryShowtime({
          ...fields,
          venue: venueIds.get(venueSlug),
          targetType,
          movie: targetType === "movie" ? movieIds.get(targetSlug) : null,
          attraction: targetType === "attraction" ? attractionIds.get(targetSlug) : null,
        }).validate();
      }),
    ]);
  });
});
