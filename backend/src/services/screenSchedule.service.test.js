jest.mock("../models/Screen", () => ({
  findOneAndUpdate: jest.fn(),
  updateOne: jest.fn(),
}));
jest.mock("../models/Show", () => ({
  exists: jest.fn(),
}));

const Screen = require("../models/Screen");
const Show = require("../models/Show");
const {
  assertNoShowConflict,
  withScreenScheduleLock,
} = require("./screenSchedule.service");

describe("screen schedule concurrency protection", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Screen.findOneAndUpdate.mockResolvedValue({ _id: "screen-id" });
    Screen.updateOne.mockResolvedValue({ acknowledged: true });
    Show.exists.mockResolvedValue(null);
  });

  test("releases the screen lock after scheduling work succeeds", async () => {
    const result = await withScreenScheduleLock("screen-id", async () => "created");

    expect(result).toBe("created");
    expect(Screen.findOneAndUpdate).toHaveBeenCalledTimes(1);
    expect(Screen.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ _id: "screen-id", scheduleLockToken: expect.any(String) }),
      { $unset: { scheduleLockToken: 1, scheduleLockExpiresAt: 1 } },
    );
  });

  test("releases the lock when scheduling work fails", async () => {
    await expect(withScreenScheduleLock("screen-id", async () => {
      throw new Error("failed");
    })).rejects.toThrow("failed");

    expect(Screen.updateOne).toHaveBeenCalledTimes(1);
  });

  test("rejects overlapping scheduled shows", async () => {
    Show.exists.mockResolvedValue({ _id: "existing-show" });
    await expect(assertNoShowConflict(
      "screen-id",
      new Date("2030-01-01T10:00:00Z"),
      new Date("2030-01-01T12:00:00Z"),
    )).rejects.toMatchObject({ statusCode: 409 });
  });
});
