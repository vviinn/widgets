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
import { VviinnSelectedFilters } from "../vviinn-filters/vviinn-selected-filters";
import { trackEvent } from "../../store/store";
import {
  resetResultEvents,
  resetStore,
  useSearchStore,
} from "../../store/search.store";
import {
  productListingPageSessionClient,
  textSearchSessionClient,
  visualSearchSessionClient,
} from "../../searchSession/searchSession";
import type { Recommendation, Sorting } from "../../interfaces";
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

    resetResultEvents("components");
    state.searchStatus = "loading";
    await page.waitForChanges();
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

    resetResultEvents("components");
    state.searchStatus = "loading";
    await page.waitForChanges();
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

describe("text search event", () => {
  const searchEvents = () =>
    trackedEvents().filter(
      ({ typ, action }) => typ === "widget_event" && action === "search",
    );

  const renderAt = (url: string, attributes = "") =>
    newSpecPage({
      components: [VviinnResults],
      url,
      html: `<vviinn-results token="t" results-page-url="/search" ${attributes}></vviinn-results>`,
    });

  const startSearch = (
    page: SpecPage,
    query: string,
    isInitialQuery?: boolean,
  ) =>
    page.doc.dispatchEvent(
      new CustomEvent("vviinnTextSearchStarted", {
        detail: { query, isTriggeredByVpsWidget: false, isInitialQuery },
      }),
    );

  beforeEach(() => {
    // The response never arrives: these tests look at what is sent when a search starts
    (textSearchSessionClient as jest.Mock).mockReturnValue(
      () => new Promise(() => {}),
    );
  });

  it("sends the search of a query from the results page URL", async () => {
    await renderAt("https://shop.test/search?query=kleid");

    expect(searchEvents()).toEqual([
      expect.objectContaining({ widget: "TPS", action: "search" }),
    ]);
  });

  it("sends the search of a query passed through text-search-query", async () => {
    await renderAt("https://shop.test/category", `text-search-query="kleid"`);

    expect(searchEvents()).toHaveLength(1);
  });

  it("sends a search for each new text-search-query", async () => {
    const page = await renderAt(
      "https://shop.test/category",
      `text-search-query="kleid"`,
    );

    page.root.setAttribute("text-search-query", "hose");
    await page.waitForChanges();

    expect(searchEvents()).toHaveLength(2);
  });

  it("sends nothing on a results page without a query", async () => {
    await renderAt("https://shop.test/search");

    expect(searchEvents()).toEqual([]);
  });

  it("sends a query from the URL once when the search bar passes it on load too", async () => {
    const page = await renderAt("https://shop.test/search?query=kleid");

    startSearch(page, "kleid", true);

    expect(searchEvents()).toHaveLength(1);
  });

  it("sends the search bar's query on load once when it reached the store before the results", async () => {
    state.textSearchQuery = "kleid";
    await renderAt("https://shop.test/search");

    expect(searchEvents()).toHaveLength(1);
  });

  it("sends the search bar's query on load when nothing sent it before", async () => {
    const page = await renderAt("https://shop.test/category");

    startSearch(page, "kleid", true);

    expect(searchEvents()).toHaveLength(1);
  });

  it("sends a submitted search once when the page writes it back to text-search-query", async () => {
    const page = await renderAt("https://shop.test/category");

    startSearch(page, "hose");
    page.root.setAttribute("text-search-query", "hose");
    await page.waitForChanges();

    expect(searchEvents()).toHaveLength(1);
  });

  it("sends a submitted search once when the page writes it back to text-search-query before the results hear it", async () => {
    const page = await renderAt("https://shop.test/category");

    page.root.setAttribute("text-search-query", "hose");
    startSearch(page, "hose");
    await page.waitForChanges();

    expect(searchEvents()).toHaveLength(1);
  });

  it("sends a query set through text-search-query after load once when the search bar passes it on load too", async () => {
    const page = await renderAt("https://shop.test/search");

    page.root.setAttribute("text-search-query", "kleid");
    await page.waitForChanges();
    startSearch(page, "kleid", true);

    expect(searchEvents()).toHaveLength(1);
  });

  it("sends the query a new search bar passes on load after other searches", async () => {
    const page = await renderAt("https://shop.test/search?query=kleid");

    startSearch(page, "hose");
    startSearch(page, "kleid", true);

    expect(searchEvents()).toHaveLength(3);
  });

  describe("after a search by search-id replaced the text results", () => {
    beforeEach(() => {
      (visualSearchSessionClient as jest.Mock).mockReturnValue(
        () => new Promise(() => {}),
      );
    });

    it("sends the last searched query set through text-search-query again", async () => {
      const page = await renderAt(
        "https://shop.test/category",
        `text-search-query="kleid"`,
      );

      page.root.setAttribute("text-search-query", "");
      page.root.setAttribute("search-id", "s1");
      await page.waitForChanges();
      page.root.setAttribute("text-search-query", "kleid");
      await page.waitForChanges();

      expect(searchEvents()).toHaveLength(2);
    });

    it("sends the last searched query a new search bar passes on load", async () => {
      const page = await renderAt("https://shop.test/search?query=kleid");

      page.root.setAttribute("search-id", "s1");
      await page.waitForChanges();
      startSearch(page, "kleid", true);

      expect(searchEvents()).toHaveLength(2);
    });
  });

  it("sends a search the shopper submits again after the one on load", async () => {
    (textSearchSessionClient as jest.Mock).mockReturnValueOnce(() =>
      Promise.resolve(
        E.right({ requestId: "r1", usageId: "u1", data: { products: [] } }),
      ),
    );
    const page = await renderAt("https://shop.test/search?query=kleid");
    await page.waitForChanges();

    startSearch(page, "kleid");

    expect(searchEvents()).toHaveLength(2);
  });
});

describe("results toolbar", () => {
  const byPriceAsc = { attribute: "price", order: "asc" as const };
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  /** Keeps the text search bodies sent; the requests stay open. */
  const textSearchBodies = () => {
    const bodies: Record<string, unknown>[] = [];
    (textSearchSessionClient as jest.Mock).mockImplementation(
      (init: RequestInit) => {
        bodies.push(JSON.parse(init.body as string));
        return () => new Promise(() => undefined);
      },
    );
    return bodies;
  };

  const renderTextResults = async (attributes = "sorting-show") => {
    const page = await render(attributes);
    Object.assign(state, {
      searchType: "text",
      searchStatus: "success",
      searchedTextQuery: "sofa",
      textSearchId: "t1",
      results: products("a", "b"),
    });
    await page.waitForChanges();
    return page;
  };

  type Page = Awaited<ReturnType<typeof render>>;

  const toolbar = (page: Page) =>
    page.root.shadowRoot.querySelector('[part="results-toolbar"]');

  const pick = async (
    sorting: Sorting | null,
    isTriggeredByVpsWidget = false,
  ) => {
    document.dispatchEvent(
      new CustomEvent("vviinnSortingChanged", {
        detail: { sorting, isTriggeredByVpsWidget },
      }),
    );
    await flush();
  };

  it("renders no row without sorting-show or selected-filters-show", async () => {
    expect(toolbar(await renderTextResults(""))).toBeNull();
  });

  it.each([
    ["sorting-show", true, false],
    ["selected-filters-show", false, true],
    ["sorting-show selected-filters-show", true, true],
  ])("with %s, puts in one row", async (attributes, sorting, selected) => {
    const row = toolbar(await renderTextResults(attributes));

    expect(!!row.querySelector("vviinn-sorting")).toBe(sorting);
    expect(!!row.querySelector("vviinn-selected-filters")).toBe(selected);
  });

  it("hides a row of the sorting alone while there are no results", async () => {
    const page = await renderTextResults("sorting-show");
    Object.assign(state, { searchStatus: "error", results: [] });
    await page.waitForChanges();

    expect(toolbar(page)).toBeNull();
  });

  it("keeps the selected filters while there are no results, so a filter that left nothing can be removed", async () => {
    const page = await renderTextResults("sorting-show selected-filters-show");
    Object.assign(state, { searchStatus: "success", results: [] });
    await page.waitForChanges();

    expect(
      toolbar(page).querySelector("vviinn-selected-filters"),
    ).not.toBeNull();
  });

  it("shows the query chip of the first search", async () => {
    const page = await newSpecPage({
      components: [VviinnResults, VviinnSelectedFilters],
      html: `<vviinn-results token="t" selected-filters-show></vviinn-results>`,
    });
    document.dispatchEvent(
      new CustomEvent("vviinnFilterTriggered", {
        detail: {
          kind: "sofa",
          action: "select",
          customTrigger: "TPS",
          isTriggeredByVpsWidget: false,
        },
      }),
    );
    Object.assign(state, {
      searchType: "text",
      searchStatus: "success",
      results: products("a"),
    });
    await page.waitForChanges();

    const chips = toolbar(page)
      .querySelector("vviinn-selected-filters")
      .shadowRoot.querySelectorAll("li:not(.hidden)");
    expect(Array.from(chips, (chip) => chip.textContent)).toContain("sofa");
  });

  it("loads the first page of the search on screen in the order picked", async () => {
    const bodies = textSearchBodies();
    await renderTextResults("");

    await pick(byPriceAsc);

    expect(state.sorting).toEqual(byPriceAsc);
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      query: "sofa",
      requestId: "t1",
      sorting: byPriceAsc,
    });
    expect(bodies[0]).not.toHaveProperty("offset");
  });

  it("leaves a pick in the widget to the widget's results", async () => {
    const bodies = textSearchBodies();
    await renderTextResults();

    await pick(byPriceAsc, true);

    expect(state.sorting).toBeNull();
    expect(bodies).toHaveLength(0);
  });

  it("returns to relevance when the sorting is cleared", async () => {
    const bodies = textSearchBodies();
    await renderTextResults();
    state.sorting = byPriceAsc;

    await pick(null);

    expect(state.sorting).toBeNull();
    expect(bodies[0]).not.toHaveProperty("sorting");
  });

  it("keeps the sorting when the filters change", async () => {
    const bodies = textSearchBodies();
    await renderTextResults();
    state.sorting = byPriceAsc;

    document.dispatchEvent(
      new CustomEvent("vviinnFiltersChanged", {
        detail: {
          filters: [{ column: "color", values: ["red"] }],
          isTriggeredByVpsWidget: false,
        },
      }),
    );
    await flush();

    expect(bodies[0]).toMatchObject({ sorting: byPriceAsc });
  });

  it("returns to relevance for a new text search", async () => {
    const bodies = textSearchBodies();
    await renderTextResults();
    state.sorting = byPriceAsc;

    document.dispatchEvent(
      new CustomEvent("vviinnTextSearchStarted", {
        detail: { query: "lamp", isTriggeredByVpsWidget: false },
      }),
    );
    await flush();

    expect(state.sorting).toBeNull();
    expect(bodies[0]).toMatchObject({ query: "lamp" });
    expect(bodies[0]).not.toHaveProperty("sorting");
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
