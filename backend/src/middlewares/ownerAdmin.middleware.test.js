const crypto = require("node:crypto");
const AdminDevice = require("../models/AdminDevice");
const AdminSecurityChallenge = require("../models/AdminSecurityChallenge");
const { hashAdminProofValue } = require("../utils/adminDevice.utils");
const { requireAdminDeviceProof } = require("./ownerAdmin.middleware");

const credentialId = "registered-owner-credential";
const challengeId = "request-challenge-identifier";
const nonce = "one-time-request-nonce-value";

function createRequest(privateKey, publicKey) {
  const body = { theatreId: "theatre-1", active: true };
  const targetPath = "/api/admin/theatres/theatre-1/status";
  const bodyHash = hashAdminProofValue(JSON.stringify(body));
  const canonicalRequest = [
    nonce,
    "PATCH",
    targetPath,
    bodyHash,
  ].join("\n");
  const signature = crypto.sign(
    "sha256",
    Buffer.from(canonicalRequest),
    { key: privateKey, dsaEncoding: "ieee-p1363" },
  ).toString("base64url");
  const headers = {
    "x-admin-device-credential": credentialId,
    "x-admin-request-challenge": challengeId,
    "x-admin-request-nonce": nonce,
    "x-admin-request-signature": signature,
  };

  return {
    body,
    method: "PATCH",
    originalUrl: targetPath,
    user: {
      id: "owner-user-id",
      adminCredentialId: credentialId,
    },
    get(name) {
      return headers[name.toLowerCase()];
    },
    expectedChallenge: {
      challengeId,
      purpose: "request",
      ownerUserId: "owner-user-id",
      credentialId,
      method: "PATCH",
      targetPath,
      bodyHash,
      challengeHash: hashAdminProofValue(nonce),
    },
    device: {
      credentialId,
      ownerUserId: "owner-user-id",
      active: true,
      credentialDeviceType: "singleDevice",
      credentialBackedUp: false,
      requestPublicKey: publicKey.export({ format: "jwk" }),
    },
  };
}

describe("registered owner-device request proof", () => {
  let keyPair;

  beforeEach(() => {
    keyPair = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test("accepts a correctly signed request bound to its method, path and body", async () => {
    const request = createRequest(keyPair.privateKey, keyPair.publicKey);
    jest.spyOn(AdminDevice, "findOne").mockResolvedValue(request.device);
    jest.spyOn(AdminSecurityChallenge, "findOneAndUpdate")
      .mockImplementation(async (filter) => {
        expect(filter).toMatchObject(request.expectedChallenge);
        return { _id: "consumed-challenge" };
      });
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const next = jest.fn();

    await requireAdminDeviceProof(request, response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(request.adminDevice).toBe(request.device);
    expect(response.status).not.toHaveBeenCalled();
  });

  test("rejects a request when its one-time challenge is missing or already used", async () => {
    const request = createRequest(keyPair.privateKey, keyPair.publicKey);
    jest.spyOn(AdminDevice, "findOne").mockResolvedValue(request.device);
    jest.spyOn(AdminSecurityChallenge, "findOneAndUpdate").mockResolvedValue(null);
    const response = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    const next = jest.fn();

    await requireAdminDeviceProof(request, response, next);

    expect(next).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(403);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      message: "The device request proof is invalid or expired.",
    }));
  });
});
