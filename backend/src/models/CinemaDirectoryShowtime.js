const mongoose = require("mongoose");

const cinemaDirectoryShowtimeSchema = new mongoose.Schema(
  {
    recordKey: { type: String, required: true },
    venue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CinemaDirectoryVenue",
      required: true,
      immutable: true,
    },
    targetType: {
      type: String,
      enum: ["movie", "attraction"],
      required: true,
      immutable: true,
    },
    movie: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CinemaDirectoryMovie",
      default: null,
      immutable: true,
    },
    attraction: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CinemaDirectoryAttraction",
      default: null,
      immutable: true,
    },
    scheduleDate: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, "Schedule date must use YYYY-MM-DD."],
    },
    timeOfDay: {
      type: String,
      required: true,
      match: [/^(?:[01]\d|2[0-3]):[0-5]\d$/, "Showtime must use 24-hour HH:mm."],
    },
    timeMinutes: { type: Number, required: true, min: 0, max: 1439 },
    language: { type: String, required: true, trim: true, maxlength: 50 },
    format: { type: String, required: true, trim: true, maxlength: 50 },
    displayFormat: { type: String, required: true, trim: true, maxlength: 120 },
    screeningTechnology: [{ type: String, trim: true, maxlength: 80 }],
    suppliedTimeText: { type: String, required: true, trim: true, maxlength: 80 },
    timezone: { type: String, required: true, default: "Asia/Kolkata", immutable: true },
    verificationStatus: {
      type: String,
      enum: ["unverified"],
      default: "unverified",
      immutable: true,
    },
    sourceDatasetId: { type: String, required: true, immutable: true },
    status: { type: String, enum: ["listed", "cancelled"], default: "listed" },
  },
  { timestamps: true },
);

cinemaDirectoryShowtimeSchema.pre("validate", function validateTarget(next) {
  const movieSelected = Boolean(this.movie);
  const attractionSelected = Boolean(this.attraction);
  if (this.targetType === "movie" && (!movieSelected || attractionSelected)) {
    this.invalidate("movie", "A movie listing must reference exactly one directory movie.");
  }
  if (this.targetType === "attraction" && (!attractionSelected || movieSelected)) {
    this.invalidate("attraction", "An attraction listing must reference exactly one attraction.");
  }
  next();
});

cinemaDirectoryShowtimeSchema.index({ recordKey: 1 }, { unique: true });
cinemaDirectoryShowtimeSchema.index({ venue: 1, scheduleDate: 1, timeMinutes: 1 });
cinemaDirectoryShowtimeSchema.index({ movie: 1, scheduleDate: 1, timeMinutes: 1 });
cinemaDirectoryShowtimeSchema.index({ attraction: 1, scheduleDate: 1, timeMinutes: 1 });
cinemaDirectoryShowtimeSchema.index({ language: 1, format: 1, scheduleDate: 1, status: 1 });

module.exports = mongoose.model("CinemaDirectoryShowtime", cinemaDirectoryShowtimeSchema);
