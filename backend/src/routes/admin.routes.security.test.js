const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const User = require("../models/User");
const adminRoutes = require("./admin.routes");
const theatreRoutes = require("./theatre.routes");

const originalJwtSecret = process.env.JWT_SECRET;
const testJwtSecret = "test-only-admin-route-secret";
const app = express();
app.use(express.json());
app.use("/api/admin", adminRoutes);
app.use("/api/theatre", theatreRoutes);

function tokenFor(id, roleClaim) {
  return jwt.sign({ id, role: roleClaim }, testJwtSecret, { expiresIn: "5m" });
}

describe("administration authorization", () => {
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

  test("rejects logged-out requests to admin operations", async () => {
    const response = await request(app)
      .post("/api/admin/cinema-directory/venues")
      .send({ tmdbMovieId: "123" });

    expect(response.status).toBe(401);
  });

  test("uses the database role, not a forged admin claim in the token", async () => {
    jest.spyOn(User, "findById").mockResolvedValue({
      _id: "regular-user",
      role: "customer",
      isActive: true,
    });

    const response = await request(app)
      .get("/api/admin/cinema-directory/venues")
      .set("Authorization", `Bearer ${tokenFor("regular-user", "admin")}`);

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/permission/i);
  });

  test("keeps cinema directory administration unavailable to normal users", async () => {
    jest.spyOn(User, "findById").mockResolvedValue({
      _id: "regular-user",
      role: "customer",
      isActive: true,
    });

    const response = await request(app)
      .post("/api/admin/cinema-directory/showtimes")
      .set("Authorization", `Bearer ${tokenFor("regular-user", "admin")}`)
      .send({});

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/permission/i);
  });

  test.each([
    ["GET", "/api/admin/cinema-directory/pricing"],
    ["PUT", "/api/admin/cinema-directory/layout"],
    ["GET", "/api/admin/cinema-directory/prototype-bookings"],
  ])("protects new booking settings route %s %s from normal users", async (method, path) => {
    jest.spyOn(User, "findById").mockResolvedValue({
      _id: "regular-user",
      role: "customer",
      isActive: true,
    });

    const response = await request(app)[method.toLowerCase()](path)
      .set("Authorization", `Bearer ${tokenFor("regular-user", "admin")}`)
      .send({});

    expect(response.status).toBe(403);
  });

  test("allows an admin whose current database role is admin", async () => {
    jest.spyOn(User, "findById").mockResolvedValue({
      _id: "admin-user",
      role: "admin",
      isActive: true,
    });

    const response = await request(app)
      .get("/api/admin/access-check")
      .set("Authorization", `Bearer ${tokenFor("admin-user", "customer")}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({ id: "admin-user", role: "admin" });
  });

  test("does not leave theatre inventory mutations available to theatre-owner accounts", async () => {
    jest.spyOn(User, "findById").mockResolvedValue({
      _id: "theatre-owner",
      role: "theatre_owner",
      isActive: true,
    });

    const response = await request(app)
      .post("/api/theatre/shows")
      .set("Authorization", `Bearer ${tokenFor("theatre-owner", "admin")}`)
      .send({});

    expect(response.status).toBe(404);
  });

  test("rejects tokens signed with a non-HS256 algorithm", async () => {
    const token = jwt.sign(
      { id: "admin-user", role: "admin" },
      testJwtSecret,
      { algorithm: "HS384", expiresIn: "5m" },
    );

    const response = await request(app)
      .get("/api/admin/access-check")
      .set("Authorization", `Bearer ${token}`);

    expect(response.status).toBe(401);
  });
});
