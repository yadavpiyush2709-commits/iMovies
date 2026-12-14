const mongoose = require("mongoose");

const cinemaDirectoryVenueSchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      immutable: true,
      match: [/^[a-z0-9-]+$/, "Venue slug is invalid."],
    },
    sourceNumber: { type: Number, min: 1, max: 999 },
    name: { type: String, required: true, trim: true, maxlength: 180 },
    venueType: {
      type: String,
      enum: ["cinema", "entertainment"],
      required: true,
      immutable: true,
    },
    area: { type: String, required: true, trim: true, maxlength: 120 },
    addressLine: { type: String, required: true, trim: true, maxlength: 400 },
    city: { type: String, required: true, trim: true, maxlength: 80 },
    state: { type: String, required: true, trim: true, maxlength: 80 },
    postalCode: {
      type: String,
      required: true,
      match: [/^\d{6}$/, "Indian PIN code must contain six digits."],
    },
    images: {
      type: [{
        type: String,
        trim: true,
        maxlength: 2048,
        match: [/^https?:\/\/\S+$/i, "Venue images must be HTTP or HTTPS URLs."],
      }],
      default: [],
    },
    location: {
      latitude: { type: Number, min: -90, max: 90, default: null },
      longitude: { type: Number, min: -180, max: 180, default: null },
    },
    country: { type: String, required: true, default: "India", trim: true },
    verificationStatus: {
      type: String,
      enum: ["unverified"],
      default: "unverified",
      immutable: true,
    },
    sourceDatasetId: { type: String, required: true, immutable: true },
    sourceLabel: { type: String, required: true, immutable: true },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true },
);

cinemaDirectoryVenueSchema.index({ slug: 1 }, { unique: true });
cinemaDirectoryVenueSchema.index(
  { name: 1, addressLine: 1, city: 1, postalCode: 1 },
  { unique: true, collation: { locale: "en", strength: 2 } },
);
cinemaDirectoryVenueSchema.index({ city: 1, venueType: 1, isActive: 1 });
cinemaDirectoryVenueSchema.index({ postalCode: 1, isActive: 1 });

module.exports = mongoose.model("CinemaDirectoryVenue", cinemaDirectoryVenueSchema);
