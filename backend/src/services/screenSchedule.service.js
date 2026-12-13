const Screen = require("../models/Screen");
const Show = require("../models/Show");

function scheduleError(message, statusCode = 409) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

async function withScreenScheduleLock(screenId, action, { allowInactive = false } = {}) {
  const token = require("crypto").randomBytes(18).toString("hex");
  const now = new Date();
  const lock = await Screen.findOneAndUpdate(
    {
      _id: screenId,
      ...(!allowInactive ? { isActive: true } : {}),
      $or: [
        { scheduleLockExpiresAt: { $exists: false } },
        { scheduleLockExpiresAt: null },
        { scheduleLockExpiresAt: { $lte: now } },
      ],
    },
    {
      $set: {
        scheduleLockToken: token,
        scheduleLockExpiresAt: new Date(now.getTime() + 30000),
      },
    },
    { new: true },
  );
  if (!lock) throw scheduleError("This screen is being updated. Please retry shortly.");

  try {
    return await action();
  } finally {
    await Screen.updateOne(
      { _id: screenId, scheduleLockToken: token },
      { $unset: { scheduleLockToken: 1, scheduleLockExpiresAt: 1 } },
    );
  }
}

async function assertNoShowConflict(screenId, startTime, endTime, excludedShowId) {
  const filter = {
    screen: screenId,
    status: "scheduled",
    isActive: true,
    startTime: { $lt: endTime },
    endTime: { $gt: startTime },
  };
  if (excludedShowId) filter._id = { $ne: excludedShowId };
  if (await Show.exists(filter)) {
    throw scheduleError("Another show is already scheduled during this time.");
  }
}

module.exports = {
  withScreenScheduleLock,
  assertNoShowConflict,
};
