const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("supertest");
const User = require("../models/User");
const bookingRoutes = require("./cinemaDirectoryBooking.routes");

const originalJwtSecret = process.env.JWT_SECRET;
const testJwtSecret = "test-only-directory-booking-secret";
const app = express();
app.use(express.json());
app.use("/api/cinema-directory", bookingRoutes);

function tokenFor(id) {
  return jwt.sign({ id, role: "admin" }, testJwtSecret, { expiresIn: "5m" });
}

describe("application booking authorization", () => {
  beforeAll(() => {
    process.env.JWT_SECRET = testJwtSecret;
  });

  afterAll(() => {
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("requires login to lock seats", async () => {
    const response = await request(app)
      .post("/api/cinema-directory/prototype/showtimes/unknown/lock")
      .send({ seatCodes: ["A1"] });

    expect(response.status).toBe(401);
  });

  test("does not allow administrator accounts to use customer booking endpoints", async () => {
    jest.spyOn(User, "findById").mockResolvedValue({
      _id: "admin-user",
      role: "admin",
      isActive: true,
    });

    const response = await request(app)
      .get("/api/cinema-directory/prototype/bookings/mine")
      .set("Authorization", `Bearer ${tokenFor("admin-user")}`);

    expect(response.status).toBe(403);
  });
});
