const {
  normalizeTheatrePayload,
  validateSeatLayout,
} = require("./adminTheatre.controller");

describe("admin theatre data validation", () => {
  test("accepts Indian theatre details with a PIN code and optional coordinates", () => {
    const theatre = normalizeTheatrePayload({
      name: "Example Cinema",
      address: {
        street: "1 Main Road",
        area: "Central",
        city: "Pune",
        state: "Maharashtra",
        postalCode: "411001",
      },
      contactPhone: "+91 98765 43210",
      contactEmail: "boxoffice@example.in",
      facilities: ["Parking"],
      images: ["https://example.in/theatre.jpg"],
      location: { latitude: 18.52, longitude: 73.85 },
    });

    expect(theatre).toMatchObject({
      name: "Example Cinema",
      address: { area: "Central", city: "Pune", postalCode: "411001", country: "India" },
      location: { latitude: 18.52, longitude: 73.85 },
    });
  });

  test("rejects malformed PIN codes, image URLs and incomplete coordinates", () => {
    const validBody = {
      name: "Example Cinema",
      address: { street: "1 Main Road", city: "Pune", state: "Maharashtra", postalCode: "411001" },
      contactPhone: "+91 98765 43210",
    };

    expect(() => normalizeTheatrePayload({
      ...validBody,
      address: { ...validBody.address, postalCode: "41100" },
    })).toThrow(/PIN code/i);
    expect(() => normalizeTheatrePayload({ ...validBody, images: ["javascript:alert(1)"] }))
      .toThrow(/HTTP or HTTPS/i);
    expect(() => normalizeTheatrePayload({
      ...validBody,
      location: { latitude: 18.52, longitude: null },
    })).toThrow(/latitude and longitude/i);
  });

  test("rejects duplicate or invalid seat identities in a screen layout", () => {
    expect(() => validateSeatLayout([
      { rowLabel: "a", seatNumber: 1, seatType: "regular" },
      { rowLabel: "A", seatNumber: 1, seatType: "premium" },
    ])).toThrow(/duplicated/i);
    expect(() => validateSeatLayout([
      { rowLabel: "A", seatNumber: 11, seatType: "regular" },
      { rowLabel: "A1", seatNumber: 1, seatType: "premium" },
    ])).toThrow(/seat code.*duplicated/i);
    expect(() => validateSeatLayout([
      { rowLabel: "A", seatNumber: 1, seatType: "vip" },
    ])).toThrow(/supported seat category/i);
  });
});
