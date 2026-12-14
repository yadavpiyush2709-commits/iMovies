const mongoose = require("mongoose");

const cinemaDirectoryAttractionSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      immutable: true,
      match: [/^[a-z0-9-]+$/, "Attraction slug is invalid."],
    },
    venue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "CinemaDirectoryVenue",
      required: true,
      immutable: true,
    },
    name: { type: String, required: true, trim: true, maxlength: 180 },
    language: { type: String, required: true, trim: true, maxlength: 50 },
    format: { type: String, required: true, trim: true, maxlength: 50 },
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

cinemaDirectoryAttractionSchema.index({ slug: 1 }, { unique: true });
cinemaDirectoryAttractionSchema.index({ venue: 1, isActive: 1 });

module.exports = mongoose.model("CinemaDirectoryAttraction", cinemaDirectoryAttractionSchema);
