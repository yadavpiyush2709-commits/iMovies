const express = require("express");
const request = require("supertest");
const cinemaDirectoryRoutes = require("./cinemaDirectory.routes");

const app = express();
app.use("/api/cinema-directory", cinemaDirectoryRoutes);

describe("public cinema directory routes", () => {
  test("rejects malformed city search inputs before querying the directory", async () => {
    const invalidPin = await request(app)
      .get("/api/cinema-directory/venues?postalCode=30201");
    const invalidDate = await request(app)
      .get("/api/cinema-directory/venues?date=2026-02-31");

    expect(invalidPin.status).toBe(400);
    expect(invalidPin.body.message).toMatch(/PIN code/);
    expect(invalidDate.status).toBe(400);
    expect(invalidDate.body.message).toMatch(/valid YYYY-MM-DD/);
  });

  test("validates movie IDs before a directory database lookup", async () => {
    const response = await request(app)
      .get("/api/cinema-directory/movies/invalid/showtimes");

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/TMDB movie ID/);
  });

  test("serves the supplied directory snapshot without creating or importing database records", async () => {
    const response = await request(app).get("/api/cinema-directory/source");

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      success: true,
      datasetId: "jaipur-2026-12-17-owner-supplied-v1",
      bookable: false,
    });
    expect(response.body.venues).toHaveLength(21);
    expect(response.body.movies).toHaveLength(6);
    expect(response.body.attractions).toHaveLength(3);
    expect(response.body.showtimes).toHaveLength(268);
  });
});
