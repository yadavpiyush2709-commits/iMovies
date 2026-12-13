const mongoose = require("mongoose");

const adminDeviceSchema = new mongoose.Schema(
  {
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    credentialId: {
      type: String,
      required: true,
      unique: true,
    },
    credentialPublicKey: {
      type: String,
      required: true,
    },
    counter: {
      type: Number,
      default: 0,
    },
    transports: {
      type: [String],
      default: [],
    },
    credentialDeviceType: {
      type: String,
      enum: ["singleDevice", "multiDevice"],
      required: true,
    },
    credentialBackedUp: {
      type: Boolean,
      required: true,
    },
    requestPublicKey: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    active: {
      type: Boolean,
      default: true,
    },
    lastUsedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

adminDeviceSchema.index(
  { ownerUserId: 1 },
  { unique: true, partialFilterExpression: { active: true } },
);

module.exports = mongoose.model("AdminDevice", adminDeviceSchema);
