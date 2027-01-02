// Stencil's transformer doesn't hoist jest.mock, so the mocks have to precede the imports.
jest.mock("../searchSession/searchSession", () => ({
  autoSuggestClient: jest.fn(),
  productListingPageSessionClient: jest.fn(),
  textSearchSessionClient: jest.fn(),
  visualSearchSessionClient: jest.fn(),
}));
jest.mock("./file-processing", () => ({
  checkFileWithExtention: (file: File) => ({ _tag: "Right", right: file }),
  resizeFileTo: () => (file: File) => () => Promise.resolve(file),
}));
jest.mock("../Image/fromFile", () => ({
  imageFromFileTask: () => () => Promise.resolve({}),
}));
jest.mock("./image-processing", () => ({ shouldResize: jest.fn() }));
jest.mock("../file", () => ({
  fileToB64: () => Promise.resolve("data:image/png;base64,AAAA"),
}));

import * as E from "fp-ts/Either";
import type { Recommendation } from "../interfaces";
import {
  productListingPageSessionClient,
  textSearchSessionClient,
  visualSearchSessionClient,
} from "../searchSession/searchSession";
import { shouldResize } from "./image-processing";
import {
  makeProductListingPageRequest,
  makeTextSearchRequest,
  makeUploadFileRequest,
  makeVisualSearchRequest,
  resetStore,
  useSearchStore,
} from "./search.store";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

type Answer = (response: E.Either<unknown, unknown>) => void;

/** Holds each request open until the test answers it, and keeps the bodies sent. */
const mockClient = (client: unknown) => {
  const bodies: Record<string, unknown>[] = [];
  const answers: Answer[] = [];
  (client as jest.Mock).mockImplementation((init: RequestInit) => {
    bodies.push(JSON.parse(init.body as string));
    const response = new Promise<E.Either<unknown, unknown>>((resolve) =>
      answers.push(resolve),
    );
    return () => response;
  });
  /** The client is called a few microtasks after the request starts. */
  const respond = async (
    index: number,
    response: E.Either<unknown, unknown>,
  ) => {
    await flush();
    answers[index](response);
  };
  return { bodies, respond };
};

const page = (requestId: string, ...ids: string[]) =>
  E.right({
    requestId,
    data: {
      products: ids.map((productId) => ({ productId }) as Recommendation),
    },
    interactions: { dynamicFilters: [], suggestedSearchAreas: [] },
  });

/** A response told apart by its usage ID; the request ID is what a next page continues. */
const usagePage = (usageId: string | null, ...ids: string[]) =>
  E.map((response: object) => ({ ...response, usageId }))(page("r1", ...ids));

const failure = E.left({ kind: "network error" });

const state = useSearchStore(false).state;
const ids = () => state.results.map(({ productId }) => productId);

beforeEach(() => {
  jest.clearAllMocks();
  resetStore("components");
});

afterEach(() => jest.restoreAllMocks());

describe("makeTextSearchRequest", () => {
  const searchFirstPage = async () => {
    const client = mockClient(textSearchSessionClient);
    const request = makeTextSearchRequest("components", "sofa", "token");
    await client.respond(0, page("t1", "a", "b"));
    await request;
    return client;
  };
  const nextPage = () =>
    makeTextSearchRequest("components", "sofa", "token", {
      requestId: "t1",
      offset: 2,
    });

  it("asks for a next page with the first page's request ID and the offset", async () => {
    const { bodies, respond } = await searchFirstPage();

    const request = nextPage();
    await respond(1, page("t1", "c", "d"));
    await request;

    expect(bodies[0]).not.toHaveProperty("offset");
    expect(bodies[1]).toMatchObject({
      query: "sofa",
      requestId: "t1",
      offset: 2,
    });
    expect(ids()).toEqual(["a", "b", "c", "d"]);
    expect(state.loadingMoreResults).toBe(false);
  });

  it("keeps the list when a next page fails, so the shopper can try again", async () => {
    const { respond } = await searchFirstPage();

    const request = nextPage();
    expect(state.loadingMoreResults).toBe(true);
    await respond(1, failure);
    await request;

    expect(ids()).toEqual(["a", "b"]);
    expect(state.searchStatus).toBe("success");
    expect(state.loadingMoreResults).toBe(false);
  });

  it("drops a next page that answers after a new search started", async () => {
    const { respond } = await searchFirstPage();

    const loadingPage = nextPage();
    const newSearch = makeTextSearchRequest("components", "lamp", "token");
    expect(state.loadingMoreResults).toBe(false);

    await respond(2, page("t2", "x"));
    await newSearch;
    await respond(1, page("t1", "c", "d"));
    await loadingPage;

    expect(ids()).toEqual(["x"]);
    expect(state.loadingMoreResults).toBe(false);
  });

  it("keeps a query typed in the field when the search on screen is refreshed", async () => {
    await searchFirstPage();
    state.textSearchQuery = "lamp";

    makeTextSearchRequest("components", "sofa", "token", { requestId: "t1" });

    expect(state.textSearchQuery).toBe("lamp");
    expect(state.searchedTextQuery).toBe("sofa");
  });
});

describe("makeProductListingPageRequest", () => {
  it("asks for a next page with the listing's request ID, filters and offset", async () => {
    const { bodies, respond } = mockClient(productListingPageSessionClient);
    const filters = [{ column: "color", values: ["schwarz"] }];

    const firstPage = makeProductListingPageRequest("brand", "drop", "token", {
      dynamicFilters: filters,
    });
    await respond(0, page("l1", "a", "b"));
    await firstPage;

    const secondPage = makeProductListingPageRequest("brand", "drop", "token", {
      requestId: state.productListingPageId,
      dynamicFilters: filters,
      offset: 2,
    });
    await respond(1, page("l1", "c"));
    await secondPage;

    expect(bodies[0]).not.toHaveProperty("offset");
    expect(bodies[1]).toMatchObject({
      requestId: "l1",
      dynamicFilters: filters,
      offset: 2,
    });
    expect(ids()).toEqual(["a", "b", "c"]);
    expect(state.hasMoreResults).toBe(false);
  });
});

describe("hiResPending", () => {
  const upload = () => makeUploadFileRequest("components", "token")({} as File);
  const setup = (hiRes: boolean) => {
    (shouldResize as jest.Mock).mockReturnValue(hiRes);
    return mockClient(visualSearchSessionClient);
  };

  it("clears at once when the photo is too small for a hi-res search", async () => {
    const { respond } = setup(false);

    const uploading = upload();
    expect(state.hiResPending).toBe(true);
    await respond(0, page("v1", "a", "b"));
    await uploading;

    expect(state.hiResPending).toBe(false);
  });

  it("holds until the hi-res search answers", async () => {
    const { bodies, respond } = setup(true);

    const uploading = upload();
    await respond(0, page("v1", "a", "b"));
    await uploading;
    await flush();
    expect(bodies[1].query).toHaveProperty("highResolutionImage");
    expect(state.hiResPending).toBe(true);

    await respond(1, page("v1", "a", "b", "c"));
    await flush();

    expect(state.hiResPending).toBe(false);
  });

  it("clears when the hi-res search fails", async () => {
    const { respond } = setup(true);
    jest.spyOn(console, "error").mockImplementation(() => undefined);

    const uploading = upload();
    await respond(0, page("v1", "a", "b"));
    await uploading;
    await respond(1, failure);
    await flush();

    expect(state.hiResPending).toBe(false);
  });

  it("clears when a search of another kind replaces the upload's results", async () => {
    const { respond } = setup(true);
    mockClient(textSearchSessionClient);

    const uploading = upload();
    await respond(0, page("v1", "a", "b"));
    await uploading;
    makeTextSearchRequest("components", "sofa", "token");

    expect(state.hiResPending).toBe(false);
  });

  it("sends no hi-res search for an upload a newer one overtook", async () => {
    const { bodies, respond } = setup(true);

    const first = upload();
    const second = upload();
    await respond(1, page("v2", "b"));
    await second;
    await respond(0, page("v1", "a"));
    await first;
    await flush();

    const hiResIds = bodies
      .filter(({ query }) => "highResolutionImage" in (query as object))
      .map(({ requestId }) => requestId);
    expect(hiResIds).toEqual(["v2"]);
  });

  it("stays set for a newer upload when an older hi-res search answers", async () => {
    const { respond } = setup(true);

    const first = upload();
    await respond(0, page("v1", "a", "b"));
    await first;
    const second = upload();
    await respond(1, page("v1", "a", "b"));
    await flush();

    expect(state.hiResPending).toBe(true);

    await respond(2, page("v2", "c", "d"));
    await second;
    await respond(3, page("v2", "c", "d"));
    await flush();

    expect(state.hiResPending).toBe(false);
  });
});

describe("usage IDs", () => {
  const search = (query = "sofa") =>
    makeTextSearchRequest("components", query, "token");
  const nextPage = () =>
    makeTextSearchRequest("components", "sofa", "token", {
      requestId: "r1",
      offset: 2,
    });

  it("gives each product the usage ID of the response that brought it", async () => {
    const { respond } = mockClient(textSearchSessionClient);

    const first = search();
    await respond(0, usagePage("u1", "a", "b"));
    await first;
    const second = nextPage();
    await respond(1, usagePage("u2", "c", "d"));
    await second;

    expect(state.usageId).toBe("u1");
    expect(state.productUsageIds).toEqual({
      a: "u1",
      b: "u1",
      c: "u2",
      d: "u2",
    });
  });

  it("drops the usage ID of a search a newer one overtook", async () => {
    const { respond } = mockClient(textSearchSessionClient);

    const older = search();
    const newer = search("lamp");
    await respond(1, usagePage("u2", "x"));
    await newer;
    await respond(0, usagePage("u1", "a"));
    await older;

    expect(state.usageId).toBe("u2");
    expect(state.productUsageIds).toEqual({ x: "u2" });
  });

  it("drops the usage ID of a next page that answers after a new search", async () => {
    const { respond } = mockClient(textSearchSessionClient);
    const first = search();
    await respond(0, usagePage("u1", "a", "b"));
    await first;

    const loadingPage = nextPage();
    const newSearch = search("lamp");
    await respond(2, usagePage("u3", "x"));
    await newSearch;
    await respond(1, usagePage("u2", "c", "d"));
    await loadingPage;

    expect(state.productUsageIds).toEqual({ x: "u3" });
  });

  it("takes the listing's usage ID", async () => {
    const { respond } = mockClient(productListingPageSessionClient);

    const request = makeProductListingPageRequest("brand", "drop", "token");
    await respond(0, usagePage("l1", "a"));
    await request;

    expect(state.usageId).toBe("l1");
    expect(state.productUsageIds).toEqual({ a: "l1" });
  });

  it("moves to the hi-res search's usage ID once it replaces the upload's results", async () => {
    (shouldResize as jest.Mock).mockReturnValue(true);
    const { respond } = mockClient(visualSearchSessionClient);

    const uploading = makeUploadFileRequest("components", "token")({} as File);
    await respond(0, usagePage("lo", "a", "b"));
    await uploading;
    expect(state.usageId).toBe("lo");
    const uploadVersion = state.resultsVersion;

    await respond(1, usagePage("hi", "a", "c"));
    await flush();

    expect(state.usageId).toBe("hi");
    expect(state.productUsageIds).toEqual({ a: "hi", c: "hi" });
    expect(state.resultsVersion).toBe(uploadVersion);
  });

  it("keeps the upload's usage ID when the hi-res search answers without one", async () => {
    (shouldResize as jest.Mock).mockReturnValue(true);
    const { respond } = mockClient(visualSearchSessionClient);

    const uploading = makeUploadFileRequest("components", "token")({} as File);
    await respond(0, usagePage("lo", "a", "b"));
    await uploading;

    await respond(1, usagePage(null, "a", "c"));
    await flush();

    expect(state.usageId).toBe("lo");
    expect(state.productUsageIds).toEqual({ a: "lo", c: "lo" });
  });
});

it("never repeats a results version, not even after a reset", async () => {
  const { respond } = mockClient(textSearchSessionClient);
  const versions: number[] = [];

  for (const i of [0, 1]) {
    const request = makeTextSearchRequest("components", "sofa", "token");
    await respond(i, usagePage(`u${i}`, "a"));
    await request;
    versions.push(state.resultsVersion);
    resetStore("components", "all");
  }

  expect(versions[1]).toBeGreaterThan(versions[0]);
});

describe("sorting", () => {
  const byPriceDesc = { attribute: "price", order: "desc" as const };

  it("sends the sorting with a text search and with each of its next pages", async () => {
    const { bodies, respond } = mockClient(textSearchSessionClient);
    state.sorting = byPriceDesc;

    const first = makeTextSearchRequest("components", "sofa", "token");
    await respond(0, page("t1", "a", "b"));
    await first;
    const next = makeTextSearchRequest("components", "sofa", "token", {
      requestId: "t1",
      offset: 2,
    });
    await respond(1, page("t1", "c"));
    await next;

    expect(bodies[0].sorting).toEqual(byPriceDesc);
    expect(bodies[1].sorting).toEqual(byPriceDesc);
  });

  it("sends no sorting for relevance", async () => {
    const { bodies } = mockClient(textSearchSessionClient);

    makeTextSearchRequest("components", "sofa", "token");
    await flush();

    expect(bodies[0]).not.toHaveProperty("sorting");
  });

  it("sends the sorting with a visual search", async () => {
    const { bodies } = mockClient(visualSearchSessionClient);
    state.sorting = byPriceDesc;

    makeVisualSearchRequest("components", "v1", "token", { offset: 2 });
    await flush();

    expect(bodies[0].sorting).toEqual(byPriceDesc);
  });

  it("returns to relevance when a new search area is searched", async () => {
    const { bodies } = mockClient(visualSearchSessionClient);
    state.sorting = byPriceDesc;

    makeVisualSearchRequest("components", "v1", "token", {
      dropAppliedFilters: true,
    });
    await flush();

    expect(bodies[0]).not.toHaveProperty("sorting");
    expect(state.sorting).toBeNull();
  });

  it("sends the sorting with a listing page", async () => {
    const { bodies } = mockClient(productListingPageSessionClient);
    state.sorting = byPriceDesc;

    makeProductListingPageRequest("brand", "drop", "token");
    await flush();

    expect(bodies[0].sorting).toEqual(byPriceDesc);
  });

  it("returns to relevance with the rest of the search state", () => {
    state.sorting = byPriceDesc;

    resetStore("components", "appStateOnly");

    expect(state.sorting).toBeNull();
  });
});
