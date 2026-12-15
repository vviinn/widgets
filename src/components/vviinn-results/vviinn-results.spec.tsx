// Swiper ships ESM only, which Jest 27 can't parse; Stencil's transformer doesn't hoist
// jest.mock, so the mocks have to precede the component import.
jest.mock("swiper/modules", () => ({ Pagination: {} }));
jest.mock("swiper/element", () => ({ register: jest.fn() }));
jest.mock("../../store/store", () => ({
  ...jest.requireActual("../../store/store"),
  trackEvent: jest.fn(() => Promise.resolve()),
}));
jest.mock("../../searchSession/searchSession", () => ({
  autoSuggestClient: jest.fn(),
  productListingPageSessionClient: jest.fn(),
  textSearchSessionClient: jest.fn(),
  visualSearchSessionClient: jest.fn(),
}));

import * as E from "fp-ts/Either";
import { newSpecPage, SpecPage } from "@stencil/core/testing";
import { VviinnResults } from "./vviinn-results";
import { trackEvent } from "../../store/store";
import {
  resetResultEvents,
  resetStore,
  useSearchStore,
} from "../../store/search.store";
import { productListingPageSessionClient } from "../../searchSession/searchSession";
import type { Recommendation } from "../../interfaces";
import type { FavoriteEventData } from "../../recommendation/events";

class NoopObserver {
  observe() {}
  disconnect() {}
}
Object.assign(globalThis, {
  ResizeObserver: NoopObserver,
  MutationObserver: NoopObserver,
});

const products = (...ids: string[]) =>
  ids.map(
    (productId) => ({ productId, price: { actual: 100 } }) as Recommendation,
  );

const trackedEvents = () =>
  (trackEvent as jest.Mock).mock.calls.map(([event]) => event);

const productLoad = (productId: string) =>
  new CustomEvent("vviinnProductLoad", {
    detail: { productId, productRank: 0, campaignTypeId: "TPS" },
  });

const productView = (productId: string) =>
  new CustomEvent("vviinnProductView", {
    detail: { productId, productRank: 0, campaignTypeId: "TPS" },
  });

const state = useSearchStore(false).state;

const render = (attributes = "") =>
  newSpecPage({
    components: [VviinnResults],
    html: `<vviinn-results token="t" ${attributes}></vviinn-results>`,
  });

/** A new search starts: the store rearms the result events and shows the loading status. */
const startSearch = async (page: SpecPage) => {
  resetResultEvents("components");
  state.searchStatus = "loading";
  await page.waitForChanges();
};

beforeEach(() => {
  jest.clearAllMocks();
  resetStore("components");
});

describe("usage ID", () => {
  it("sends a product event with the usage ID of the response that brought the card", async () => {
    const page = await render();
    Object.assign(state, {
      searchType: "text",
      results: products("a", "c"),
      usageId: "u1",
      productUsageIds: { a: "u1", c: "u2" },
    });

    page.root.dispatchEvent(productLoad("c"));
    page.root.dispatchEvent(productLoad("a"));

    const productEvents = trackedEvents().filter(({ product }) => product);
    expect(productEvents).toEqual([
      expect.objectContaining({ product: "c", usageId: "u2" }),
      expect.objectContaining({ product: "a", usageId: "u1" }),
    ]);
  });

  it("sends the result load and filter events with the usage ID of the results", async () => {
    const page = await render();
    Object.assign(state, {
      searchType: "text",
      searchStatus: "success",
      results: products("a"),
      usageId: "u1",
      productUsageIds: { a: "u1" },
    });
    await page.waitForChanges();

    document.dispatchEvent(
      new CustomEvent("vviinnFilterTriggered", {
        detail: {
          action: "select",
          kind: "color",
          isTriggeredByVpsWidget: false,
        },
      }),
    );

    const [resultLoad, filterEvent] = trackedEvents();
    expect(resultLoad).toMatchObject({
      typ: "result_load_event",
      usageId: "u1",
    });
    expect(filterEvent).toMatchObject({ typ: "filter_event", usageId: "u1" });
  });

  it("sends the result load of a new search once its response is on screen", async () => {
    const page = await render();
    Object.assign(state, {
      searchType: "text",
      searchStatus: "success",
      results: products("a"),
      usageId: "u1",
    });
    await page.waitForChanges();

    await startSearch(page);
    Object.assign(state, {
      searchStatus: "success",
      results: products("b"),
      usageId: "u2",
    });
    await page.waitForChanges();

    const resultLoads = trackedEvents().filter(
      ({ typ }) => typ === "result_load_event",
    );
    expect(resultLoads).toEqual([
      expect.objectContaining({ usageId: "u1" }),
      expect.objectContaining({ usageId: "u2" }),
    ]);
  });

  it("sends the result view of a new search for its own cards, not the ones it replaces", async () => {
    const page = await render();
    Object.assign(state, {
      searchType: "text",
      searchStatus: "success",
      results: products("a"),
      usageId: "u1",
    });
    await page.waitForChanges();

    await startSearch(page);
    page.root.dispatchEvent(productView("a"));
    Object.assign(state, {
      searchStatus: "success",
      results: products("b"),
      usageId: "u2",
    });
    await page.waitForChanges();
    page.root.dispatchEvent(productView("b"));

    const resultViews = trackedEvents().filter(
      ({ typ }) => typ === "result_view_event",
    );
    expect(resultViews).toEqual([expect.objectContaining({ usageId: "u2" })]);
  });

  it("sends the events of an inner-state listing with its own response's usage ID", async () => {
    (productListingPageSessionClient as jest.Mock).mockReturnValue(() =>
      Promise.resolve(
        E.right({
          requestId: "r1",
          usageId: "l1",
          data: { products: products("a") },
          interactions: { dynamicFilters: [] },
        }),
      ),
    );
    const page = await render(
      `use-inner-state filter-column="brand" filter-value="drop"`,
    );
    await page.waitForChanges();

    page.root.dispatchEvent(productLoad("a"));

    expect(trackedEvents()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ typ: "result_load_event", usageId: "l1" }),
        expect.objectContaining({ product: "a", usageId: "l1" }),
      ]),
    );
  });
});

it("sends a favourite to tracking when it is added, not when it is removed", async () => {
  const page = await render();
  Object.assign(state, { searchType: "text", results: products("a") });
  const favourite = (action: FavoriteEventData["action"]) =>
    new CustomEvent("vviinnAddToFavorite", {
      detail: { productId: "a", productRank: 0, campaignTypeId: "TPS", action },
    });

  page.root.dispatchEvent(favourite("add"));
  page.root.dispatchEvent(favourite("remove"));

  expect(trackedEvents()).toEqual([
    expect.objectContaining({ typ: "add_to_wishlist_event", product: "a" }),
  ]);
  expect(trackedEvents()[0]).not.toHaveProperty("action");
});

describe("no result", () => {
  const resultEvents = () =>
    trackedEvents().filter(({ typ }) =>
      ["result_load_event", "no_result_event"].includes(typ),
    );

  /** A new search starts and its response arrives. */
  const answer = async (
    page: SpecPage,
    results: Recommendation[],
    usageId: string,
  ) => {
    await startSearch(page);
    Object.assign(state, { searchStatus: "success", results, usageId });
    await page.waitForChanges();
  };

  beforeEach(() => {
    state.searchType = "text";
  });

  it("sends no result without a usage ID when a new search fails", async () => {
    const page = await render();
    await startSearch(page);

    state.searchStatus = "error";
    await page.waitForChanges();

    expect(resultEvents()).toEqual([
      expect.objectContaining({ typ: "no_result_event", widget: "TPS" }),
    ]);
    expect(resultEvents()[0]).not.toHaveProperty("usageId");
  });

  it("sends no result with the usage ID of a response that brings no products", async () => {
    const page = await render();
    state.searchType = "image";

    await answer(page, [], "u1");

    expect(resultEvents()).toEqual([
      expect.objectContaining({
        typ: "no_result_event",
        widget: "VPS",
        usageId: "u1",
      }),
    ]);
  });

  it("sends only the result load when a search brings products", async () => {
    const page = await render();

    await answer(page, products("a"), "u1");

    expect(resultEvents()).toEqual([
      expect.objectContaining({ typ: "result_load_event", usageId: "u1" }),
    ]);
  });

  it("sends one no result per response, however often the results render", async () => {
    const page = await render();
    await answer(page, [], "u1");

    state.loadingMoreResults = true;
    await page.waitForChanges();
    state.loadingMoreResults = false;
    await page.waitForChanges();

    expect(resultEvents()).toEqual([
      expect.objectContaining({ typ: "no_result_event" }),
    ]);
  });

  it("sends nothing more when a next page fails or brings nothing", async () => {
    const page = await render();
    await answer(page, products("a"), "u1");

    state.loadingMoreResults = true;
    await page.waitForChanges();
    Object.assign(state, { loadingMoreResults: false, hasMoreResults: false });
    await page.waitForChanges();

    expect(resultEvents()).toEqual([
      expect.objectContaining({ typ: "result_load_event" }),
    ]);
  });

  it("sends no result with the new usage ID when a filter leaves no products", async () => {
    const page = await render();

    await answer(page, products("a"), "u1");
    await answer(page, [], "u2");

    expect(resultEvents()).toEqual([
      expect.objectContaining({ typ: "result_load_event", usageId: "u1" }),
      expect.objectContaining({ typ: "no_result_event", usageId: "u2" }),
    ]);
  });

  it("sends the result load of a search that follows one without results", async () => {
    const page = await render();

    await answer(page, [], "u1");
    await answer(page, products("a"), "u2");

    expect(resultEvents()).toEqual([
      expect.objectContaining({ typ: "no_result_event", usageId: "u1" }),
      expect.objectContaining({ typ: "result_load_event", usageId: "u2" }),
    ]);
  });
});
