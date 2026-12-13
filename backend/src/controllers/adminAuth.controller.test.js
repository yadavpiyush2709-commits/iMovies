jest.mock("google-auth-library", () => ({
  OAuth2Client: jest.fn().mockImplementation(() => ({
    verifyIdToken: jest.fn(),
  })),
}));

jest.mock("../models/AdminSecurityChallenge", () => ({
  create: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

jest.mock("../models/AdminAuditLog", () => ({
  create: jest.fn(),
}));

jest.mock("../models/User", () => ({
  findOne: jest.fn(),
}));

const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");
const AdminAuditLog = require("../models/AdminAuditLog");
const AdminSecurityChallenge = require("../models/AdminSecurityChallenge");
const User = require("../models/User");
const controller = require("./adminAuth.controller");

const googleClient = OAuth2Client.mock.results[0].value;
const originalEnvironment = {
  ownerEmail: process.env.OWNER_EMAIL,
  googleClientId: process.env.GOOGLE_CLIENT_ID,
  jwtSecret: process.env.JWT_SECRET,
};

function createResponse() {
  return {
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

describe("owner Google administration login", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    process.env.OWNER_EMAIL = "owner@example.com";
    process.env.GOOGLE_CLIENT_ID = "public-google-client-id";
    process.env.JWT_SECRET = "test-only-owner-admin-secret";
    googleClient.verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        email: "OWNER@example.com",
        email_verified: true,
        nonce: "one-time-google-nonce",
      }),
    });
    AdminSecurityChallenge.findOneAndUpdate.mockResolvedValue({
      challengeId: "google-challenge-identifier",
    });
    AdminAuditLog.create.mockResolvedValue({});
    User.findOne.mockResolvedValue({
      _id: "owner-user-id",
      name: "Site Owner",
      email: "owner@example.com",
      role: "admin",
      isActive: true,
    });
  });

  afterAll(() => {
    if (originalEnvironment.ownerEmail === undefined) delete process.env.OWNER_EMAIL;
    else process.env.OWNER_EMAIL = originalEnvironment.ownerEmail;
    if (originalEnvironment.googleClientId === undefined) delete process.env.GOOGLE_CLIENT_ID;
    else process.env.GOOGLE_CLIENT_ID = originalEnvironment.googleClientId;
    if (originalEnvironment.jwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalEnvironment.jwtSecret;
  });

  test("issues a short-lived owner-login token only after validating the nonce and database role", async () => {
    const response = createResponse();

    await controller.loginOwnerWithGoogle({
      body: {
        credential: "signed-google-id-token",
        challengeId: "google-challenge-identifier",
      },
    }, response, jest.fn());

    expect(response.statusCode).toBe(200);
    expect(googleClient.verifyIdToken).toHaveBeenCalledWith({
      idToken: "signed-google-id-token",
      audience: "public-google-client-id",
    });
    expect(AdminSecurityChallenge.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        challengeId: "google-challenge-identifier",
        challengeHash: expect.any(String),
        purpose: "google",
        usedAt: null,
      }),
      expect.objectContaining({ $set: { usedAt: expect.any(Date) } }),
      { new: true },
    );
    expect(User.findOne).toHaveBeenCalledWith({ email: "owner@example.com" });
    expect(jwt.verify(response.body.token, process.env.JWT_SECRET, {
      algorithms: ["HS256"],
    })).toMatchObject({
      id: "owner-user-id",
      role: "admin",
      ownerAdminLogin: true,
    });
  });

  test("rejects a Google account that does not match the configured owner", async () => {
    googleClient.verifyIdToken.mockResolvedValue({
      getPayload: () => ({
        email: "other@example.com",
        email_verified: true,
        nonce: "one-time-google-nonce",
      }),
    });
    const response = createResponse();

    await controller.loginOwnerWithGoogle({
      body: {
        credential: "signed-google-id-token",
        challengeId: "google-challenge-identifier",
      },
    }, response, jest.fn());

    expect(response.statusCode).toBe(403);
    expect(AdminSecurityChallenge.findOneAndUpdate).not.toHaveBeenCalled();
    expect(User.findOne).not.toHaveBeenCalled();
  });

  test("rejects the owner Google identity unless the database account is an active admin", async () => {
    User.findOne.mockResolvedValue({
      _id: "owner-user-id",
      name: "Site Owner",
      email: "owner@example.com",
      role: "customer",
      isActive: true,
    });
    const response = createResponse();

    await controller.loginOwnerWithGoogle({
      body: {
        credential: "signed-google-id-token",
        challengeId: "google-challenge-identifier",
      },
    }, response, jest.fn());

    expect(response.statusCode).toBe(403);
    expect(response.body.message).toMatch(/not provisioned/i);
    expect(AdminAuditLog.create).not.toHaveBeenCalled();
  });

  test("rejects a correct Google identity when the owner challenge has expired or been used", async () => {
    AdminSecurityChallenge.findOneAndUpdate.mockResolvedValue(null);
    const response = createResponse();

    await controller.loginOwnerWithGoogle({
      body: {
        credential: "signed-google-id-token",
        challengeId: "google-challenge-identifier",
      },
    }, response, jest.fn());

    expect(response.statusCode).toBe(401);
    expect(User.findOne).not.toHaveBeenCalled();
  });
});
