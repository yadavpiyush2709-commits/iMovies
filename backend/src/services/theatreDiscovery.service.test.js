const {
  normalizeProviderResults,
  normalizeSearchFilters,
} = require("./theatreDiscovery.service");

describe("theatre discovery normalization", () => {
  test("requires a city, area or a valid Indian PIN code", () => {
    expect(() => normalizeSearchFilters({})).toThrow(/enter a city, area or six-digit PIN/i);
    expect(() => normalizeSearchFilters({ postalCode: "12345" })).toThrow(/six digits/i);
    expect(normalizeSearchFilters({ city: " Pune " })).toEqual({
      city: "Pune",
      area: "",
      postalCode: "",
    });
  });

  test("keeps unique Indian cinema POIs and marks them non-bookable", () => {
    const results = normalizeProviderResults([
      {
        category: "amenity",
        type: "cinema",
        osm_type: "node",
        osm_id: 21,
        name: "Verified by OSM",
        lat: "18.52",
        lon: "73.85",
        address: { country_code: "in", road: "Main Road", city: "Pune", country: "India" },
      },
      {
        category: "amenity",
        type: "cinema",
        osm_type: "way",
        osm_id: 210,
        name: "Verified by OSM",
        lat: "18.520001",
        lon: "73.850001",
        address: { country_code: "in", road: "Main Road", city: "Pune", country: "India" },
      },
      {
        category: "amenity",
        type: "cinema",
        osm_type: "node",
        osm_id: 21,
        name: "Verified by OSM",
        lat: "18.52",
        lon: "73.85",
        address: { country_code: "in", road: "Main Road", city: "Pune", country: "India" },
      },
      {
        category: "amenity",
        type: "cinema",
        osm_type: "node",
        osm_id: 22,
        name: "Outside India",
        lat: "1",
        lon: "1",
        address: { country_code: "sg" },
      },
      {
        category: "amenity",
        type: "theatre",
        osm_type: "node",
        osm_id: 23,
        name: "Performing arts venue",
        lat: "18.52",
        lon: "73.85",
        address: { country_code: "in" },
      },
    ]);

    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({
      id: "node:21",
      name: "Verified by OSM",
      city: "Pune",
      source: "openstreetmap",
      verificationStatus: "discovered",
      bookable: false,
    });
    expect(results[0].address).toContain("Main Road");
  });
});
