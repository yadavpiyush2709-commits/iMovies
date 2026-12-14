require("dotenv").config();

const mongoose = require("mongoose");
const { buildOwnerSuppliedRecords } = require("../src/services/cinemaDirectorySeed.service");
const { importOwnerSuppliedJaipurSchedule } = require("../src/services/cinemaDirectoryImport.service");

async function main() {
  const records = buildOwnerSuppliedRecords();
  if (!process.argv.includes("--apply")) {
    console.log(JSON.stringify({
      dryRun: true,
      datasetId: records.datasetId,
      verificationStatus: "unverified",
      bookable: false,
      counts: {
        venues: records.venues.length,
        movies: records.movies.length,
        attractions: records.attractions.length,
        showtimes: records.showtimes.length,
      },
      instruction: "Pass --apply to import these records into the configured MongoDB collections.",
    }, null, 2));
    return;
  }

  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is not configured.");
  }
  await mongoose.connect(process.env.MONGODB_URI);
  try {
    console.log(JSON.stringify(await importOwnerSuppliedJaipurSchedule(), null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch(async (error) => {
  console.error(`Jaipur directory import failed: ${error.message}`);
  if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  process.exitCode = 1;
});
