const mongoose = require("mongoose");

const cinemaDirectoryMovieSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      immutable: true,
      match: [/^[a-z0-9-]+$/, "Movie slug is invalid."],
    },
    listingTitle: { type: String, required: true, trim: true, maxlength: 200 },
    tmdbId: {
      type: String,
      required: true,
      immutable: true,
      match: [/^[1-9]\d{0,14}$/, "TMDB ID must be a positive numeric ID."],
    },
    tmdbTitle: { type: String, required: true, trim: true, maxlength: 200 },
    originalTitle: { type: String, required: true, trim: true, maxlength: 200 },
    originalLanguage: {
      type: String,
      required: true,
      lowercase: true,
      match: [/^[a-z]{2}$/, "TMDB original language code is invalid."],
    },
    releaseDate: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, "TMDB release date must use YYYY-MM-DD."],
    },
    posterPath: {
      type: String,
      required: true,
      match: [/^\/[^?]+$/, "TMDB poster path is invalid."],
    },
    suppliedCertification: { type: String, required: true, trim: true, maxlength: 20 },
    sourceDatasetId: { type: String, required: true, immutable: true },
    verificationStatus: {
      type: String,
      enum: ["unverified"],
      default: "unverified",
      immutable: true,
    },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

cinemaDirectoryMovieSchema.index({ slug: 1 }, { unique: true });
cinemaDirectoryMovieSchema.index({ tmdbId: 1 }, { unique: true });

module.exports = mongoose.model("CinemaDirectoryMovie", cinemaDirectoryMovieSchema);
