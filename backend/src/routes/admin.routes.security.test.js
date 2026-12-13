const express = require("express");
const jwt = require("jsonwebtoken");
const request = require("supertest");

const User = require("../models/User");
const adminRoutes = require("./admin.routes");
const theatreRoutes = require("./theatre.routes");

const originalJwtSecret = process.env.JWT_SECRET;
const originalOwnerEmail = process.env.OWNER_EMAIL;
const testJwtSecret = "test-only-admin-route-secret";
const ownerEmail = "owner@example.com";
const app = express();
app.use(express.json());
app.use("/api/admin", adminRoutes);
app.use("/api/theatre", theatreRoutes);

function tokenFor(id, roleClaim, extraClaims = {}) {
  return jwt.sign({ id, role: roleClaim, ...extraClaims }, testJwtSecret, { expiresIn: "5m" });
}

describe("administration authorization", () => {
  beforeAll(() => {
    process.env.JWT_SECRET = testJwtSecret;
    process.env.OWNER_EMAIL = ownerEmail;
  });

  afterAll(() => {
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
    if (originalOwnerEmail === undefined) delete process.env.OWNER_EMAIL;
    else process.env.OWNER_EMAIL = originalOwnerEmail;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("rejects logged-out requests to admin operations", async () => {
    const response = await request(app)
      .post("/api/admin/shows")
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
      .get("/api/admin/theatres")
      .set("Authorization", `Bearer ${tokenFor("regular-user", "admin")}`);

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/permission/i);
  });

  test("rejects an admin-role user without owner Google sign-in", async () => {
    jest.spyOn(User, "findById").mockResolvedValue({
      _id: "admin-user",
      email: ownerEmail,
      role: "admin",
      isActive: true,
    });

    const response = await request(app)
      .get("/api/admin/access-check")
      .set("Authorization", `Bearer ${tokenFor("admin-user", "customer")}`);

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/permission/i);
  });

  test("rejects the owner session when the request lacks a registered-device proof", async () => {
    jest.spyOn(User, "findById").mockResolvedValue({
      _id: "admin-user",
      email: ownerEmail,
      role: "admin",
      isActive: true,
    });

    const response = await request(app)
      .get("/api/admin/access-check")
      .set("Authorization", `Bearer ${tokenFor("admin-user", "admin", {
        ownerAdminLogin: true,
        adminCredentialId: "registered-credential",
      })}`);

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/registered owner device/i);
  });

  test("rejects owner-login tokens for a different database account", async () => {
    jest.spyOn(User, "findById").mockResolvedValue({
      _id: "other-admin",
      email: "other@example.com",
      role: "admin",
      isActive: true,
    });

    const response = await request(app)
      .get("/api/admin/access-check")
      .set("Authorization", `Bearer ${tokenFor("other-admin", "admin", {
        ownerAdminLogin: true,
        adminCredentialId: "registered-credential",
      })}`);

    expect(response.status).toBe(403);
    expect(response.body.message).toMatch(/permission/i);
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
