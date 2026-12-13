const express = require("express");
const request = require("supertest");
const https = require("https");
const { EventEmitter } = require("events");
const movieRoutes = require("./movie.routes");

const app = express();
app.use("/movies", movieRoutes);

describe("TMDB movie routes", () => {
  let originalToken;

  beforeEach(() => {
    originalToken = process.env.TMDB_ACCESS_TOKEN;
    delete process.env.TMDB_ACCESS_TOKEN;
  });

  afterEach(() => {
    if (originalToken === undefined) delete process.env.TMDB_ACCESS_TOKEN;
    else process.env.TMDB_ACCESS_TOKEN = originalToken;
  });

  test("explains that movie discovery requires backend credentials", async () => {
    const response = await request(app).get("/movies/discovery");

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      success: false,
      code: "TMDB_NOT_CONFIGURED",
    });
    expect(response.body.message).toContain("TMDB_ACCESS_TOKEN");
  });

  test("rejects malformed TMDB IDs without making an upstream request", async () => {
    process.env.TMDB_ACCESS_TOKEN = "test-only-placeholder";
    const response = await request(app).get("/movies/tmdb/not-a-number");

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({
      success: false,
      code: "INVALID_TMDB_ID",
    });
  });

  test("validates paginated TMDB collection and search inputs", async () => {
    const invalidPage = await request(app).get("/movies/now-playing?page=0");
    const invalidRegion = await request(app).get("/movies/now-playing?region=USA");
    const invalidLanguage = await request(app).get("/movies/upcoming?language=english");
    const emptySearch = await request(app).get("/movies/search?query=%20");

    expect(invalidPage.status).toBe(400);
    expect(invalidPage.body.code).toBe("INVALID_TMDB_PAGE");
    expect(invalidRegion.status).toBe(400);
    expect(invalidRegion.body.code).toBe("INVALID_TMDB_REGION");
    expect(invalidLanguage.status).toBe(400);
    expect(invalidLanguage.body.code).toBe("INVALID_TMDB_LANGUAGE");
    expect(emptySearch.status).toBe(400);
    expect(emptySearch.body.code).toBe("INVALID_TMDB_SEARCH");
  });

  test("routes collection and search requests through backend TMDB credentials", async () => {
    process.env.TMDB_ACCESS_TOKEN = "test-only-placeholder";
    const requestMock = jest.spyOn(https, "request").mockImplementation((url, _options, callback) => {
      const parsedUrl = new URL(url);
      const mockRequest = new EventEmitter();
      mockRequest.setTimeout = jest.fn();
      mockRequest.destroy = jest.fn();
      mockRequest.end = jest.fn(() => {
        let responseData;
        if (parsedUrl.pathname.endsWith("/configuration")) {
          responseData = {
            images: {
              secure_base_url: "https://image.tmdb.org/t/p/",
              poster_sizes: ["w500"],
              backdrop_sizes: ["w1280"],
            },
          };
        } else if (parsedUrl.pathname.endsWith("/genre/movie/list")) {
          responseData = { genres: [] };
        } else {
          responseData = {
            page: Number(parsedUrl.searchParams.get("page") || "1"),
            total_pages: 2,
            total_results: 1,
            results: [{ id: 501, title: "Test result", vote_average: 7.5, vote_count: 50 }],
          };
        }

        process.nextTick(() => {
          const response = new EventEmitter();
          response.statusCode = 200;
          response.headers = {};
          callback(response);
          response.emit("data", Buffer.from(JSON.stringify(responseData)));
          response.emit("end");
        });
      });
      return mockRequest;
    });

    try {
      const collection = await request(app).get("/movies/upcoming?page=2&region=GB&language=en-GB");
      const search = await request(app).get("/movies/search?query=arrival&region=GB&language=en-GB");

      expect(collection.status).toBe(200);
      expect(collection.body).toMatchObject({
        success: true,
        provider: "tmdb",
        collection: "upcoming",
        page: 2,
        totalPages: 2,
      });
      expect(search.status).toBe(200);
      expect(search.body).toMatchObject({
        success: true,
        provider: "tmdb",
        query: "arrival",
        page: 1,
        totalResults: 1,
      });
      expect(requestMock.mock.calls.some(([url]) => {
        const parsedUrl = new URL(url);
        return parsedUrl.pathname.endsWith("/movie/upcoming") &&
          parsedUrl.searchParams.get("region") === "GB" &&
          parsedUrl.searchParams.get("language") === "en-GB";
      })).toBe(true);
      expect(requestMock.mock.calls.some(([url]) => {
        const parsedUrl = new URL(url);
        return parsedUrl.pathname.endsWith("/search/movie") &&
          parsedUrl.searchParams.get("region") === "GB" &&
          parsedUrl.searchParams.get("language") === "en-GB";
      })).toBe(true);
      expect(requestMock.mock.calls.every(([, options]) =>
        options.headers.Authorization === "Bearer test-only-placeholder")).toBe(true);
    } finally {
      requestMock.mockRestore();
    }
  });

  test("rate-limits repeated public discovery requests", async () => {
    let response;
    for (let attempt = 0; attempt < 21; attempt += 1) {
      response = await request(app).get("/movies/discovery");
    }

    expect(response.status).toBe(429);
    expect(response.body.message).toMatch(/too many movie discovery requests/i);
  });
});
