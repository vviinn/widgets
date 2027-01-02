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
// Mock-doc ignores the signal, so a removed vviinn-results would go on hearing the document
jest.mock("../../dom", () => ({
  ...jest.requireActual("../../dom"),
  addEventListenersWithSignal: (
    target: EventTarget,
    listeners: [string, EventListener][],
    signal: AbortSignal,
  ) =>
    listeners.forEach(([name, listener]) =>
      target.addEventListener(name, (event) => {
        if (!signal.aborted) listener(event);
      }),
    ),
}));

import * as E from "fp-ts/Either";
import { newSpecPage, SpecPage } from "@stencil/core/testing";
import { VviinnVpsWidget } from "./vviinn-vps-widget";
import { VviinnResults } from "../vviinn-results/vviinn-results";
import { VviinnTextSearch } from "../vviinn-text-search/vviinn-text-search";
import { trackEvent } from "../../store/store";
import { resetStore, useSearchStore } from "../../store/search.store";
import {
  autoSuggestClient,
  textSearchSessionClient,
} from "../../searchSession/searchSession";
import type { Recommendation } from "../../interfaces";

class NoopObserver {
  observe() {}
  disconnect() {}
}
Object.assign(globalThis, {
  ResizeObserver: NoopObserver,
  MutationObserver: NoopObserver,
});

const { state } = useSearchStore(true);

const product = (productId: string) =>
  ({ productId, price: { actual: 100 } }) as Recommendation;

const textResponse = (usageId: string) =>
  E.right({
    data: { products: [product(usageId)] },
    interactions: { dynamicFilters: [] },
    requestId: `request-${usageId}`,
    usageId,
  });

/** Text search requests in the order sent, each open until the test answers it. */
let requests: ((response: E.Either<unknown, unknown>) => void)[] = [];

const allEvents = () =>
  (trackEvent as jest.Mock).mock.calls.map(([event]) => event);

/** Each tracked event as "type", or "type:action" for the widget's own. */
const eventNames = () =>
  allEvents().map(({ typ, action }) => (action ? `${typ}:${action}` : typ));

const searchEvents = () =>
  allEvents().filter(({ action }) => action === "search");

const forgetEvents = () => (trackEvent as jest.Mock).mockClear();

let page: SpecPage;

/** Mock-doc events stop at a shadow root; in a browser these composed ones go on to the widget. */
const passEventsThroughShadowRoot = () =>
  [
    "vviinnTextSearchStarted",
    "widgetTextSearchFinished",
    "vviinnResultLoad",
    "vviinnResultView",
  ].forEach((name) =>
    page.root.shadowRoot.addEventListener(name, (event) =>
      page.root.dispatchEvent(event),
    ),
  );

const settle = async () => {
  await new Promise((resolve) => setTimeout(resolve));
  await page.waitForChanges();
};

const openWidget = async (attributes = "") => {
  page = await newSpecPage({
    components: [VviinnVpsWidget, VviinnResults, VviinnTextSearch],
    html: `<vviinn-vps-widget id="w1" token="t" text-search-show ${attributes}></vviinn-vps-widget>`,
  });
  passEventsThroughShadowRoot();
  // They scroll the modal's body, which isn't rendered here
  Object.assign(page.rootInstance, {
    slidePositionWatcher: () => {},
    resetScroll: () => {},
  });
  forgetEvents();
};

const modal = () =>
  page.root.shadowRoot.querySelector("vviinn-overlayed-modal");

const closeWidget = async () => {
  modal().dispatchEvent(
    new CustomEvent("vviinnWidgetClose", {
      detail: { campaignTypeId: "VPS" },
    }),
  );
  await settle();
};

const reopenWidget = async () => {
  page.rootInstance.active = true;
  await settle();
};

/** By Enter: the button is disabled while a search loads. */
const submit = async (query: string) => {
  state.textSearchQuery = query;
  page.root.shadowRoot
    .querySelector("vviinn-text-search")
    .shadowRoot.querySelector("input")
    .dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
  await settle();
};

const respond = async (index: number, usageId: string) => {
  requests[index](textResponse(usageId));
  await settle();
};

const showImageResults = async (usageId: string) => {
  Object.assign(state, {
    searchType: "image",
    searchStatus: "success",
    results: [product(usageId)],
    usageId,
  });
  page.rootInstance.slidePosition = 1;
  await settle();
};

beforeEach(() => {
  jest.clearAllMocks();
  requests = [];
  resetStore("widget", "all");
  resetStore("components", "all");
  (textSearchSessionClient as jest.Mock).mockImplementation(
    () => () => new Promise((resolve) => requests.push(resolve)),
  );
  (autoSuggestClient as jest.Mock).mockImplementation(
    ({ body }) =>
      async () =>
        E.right({ data: { query: JSON.parse(body).query, completions: [] } }),
  );
});

describe("closing the widget", () => {
  it("sends only the close after a text search", async () => {
    await openWidget();
    await submit("sofa");
    await respond(0, "u1");
    expect(eventNames()).toContain("result_load_event");
    forgetEvents();

    await closeWidget();

    expect(eventNames()).toEqual(["widget_event:close"]);
  });

  it("sends only the close after an image search", async () => {
    await openWidget();
    await showImageResults("u1");
    expect(eventNames()).toEqual(["result_load_event"]);
    forgetEvents();

    await closeWidget();

    expect(eventNames()).toEqual(["widget_event:close"]);
  });

  it("sends only the close without a search", async () => {
    await openWidget();

    await closeWidget();

    expect(eventNames()).toEqual(["widget_event:close"]);
  });

  it("sends nothing for a search among the results that answers after the close", async () => {
    await openWidget();
    await submit("sofa");
    await respond(0, "u1");
    await submit("chair");
    forgetEvents();

    await closeWidget();
    await respond(1, "u2");

    expect(eventNames()).toEqual(["widget_event:close"]);
  });

  it("sends nothing for a search still waiting for its suggestions at the close", async () => {
    await openWidget();
    await submit("sofa");
    await respond(0, "u1");
    let answerSuggestions: (response: unknown) => void;
    (autoSuggestClient as jest.Mock).mockImplementation(
      () => () => new Promise((resolve) => (answerSuggestions = resolve)),
    );
    await submit("chair");
    forgetEvents();

    await closeWidget();
    answerSuggestions(E.left({ kind: "network error" }));
    await settle();
    await respond(1, "u2");

    expect(eventNames().filter((name) => name.startsWith("result_"))).toEqual(
      [],
    );
  });

  it("sends nothing for a start screen search that answers after the close", async () => {
    await openWidget();
    await submit("sofa");
    forgetEvents();

    await closeWidget();
    await respond(0, "u1");

    expect(eventNames()).toEqual(["widget_event:close"]);
  });

  it("sends the load of a search that answers once the widget is open again", async () => {
    await openWidget();
    await submit("sofa");
    await closeWidget();
    await reopenWidget();
    forgetEvents();

    await respond(0, "u1");

    expect(eventNames()).toEqual(["result_load_event"]);
  });

  it("sends the load and the view of a search after reopening", async () => {
    await openWidget();
    await submit("sofa");
    await respond(0, "u1");
    await closeWidget();
    await reopenWidget();
    forgetEvents();

    await submit("chair");
    await respond(1, "u2");
    page.root.shadowRoot.querySelector("vviinn-results").dispatchEvent(
      new CustomEvent("vviinnProductView", {
        detail: { productId: "u2", productRank: 0, campaignTypeId: "TPS" },
      }),
    );

    const resultEvents = allEvents().filter(({ typ }) =>
      typ.startsWith("result_"),
    );
    expect(resultEvents).toEqual([
      expect.objectContaining({ typ: "result_load_event", usageId: "u2" }),
      expect.objectContaining({ typ: "result_view_event", usageId: "u2" }),
    ]);
  });

  it("sends one load for a new photo in upload mode", async () => {
    await openWidget(`mode="upload"`);
    await showImageResults("u1");
    forgetEvents();

    await closeWidget();
    await new Promise((resolve) => setTimeout(resolve, 550));
    await settle();
    expect(eventNames()).toEqual(["widget_event:close"]);
    forgetEvents();

    page.rootInstance.trackInitialSearch();
    await showImageResults("u2");
    await reopenWidget();

    expect(eventNames()).toEqual([
      "search_event",
      "widget_event:open",
      "result_load_event",
    ]);
  });

  it("leaves the page's results alone when the widget has none of its own", async () => {
    await openWidget(`show-results-in-modal="false"`);
    const pageState = useSearchStore(false).state;

    await closeWidget();

    expect(pageState.resultLoaded).toBe(false);
    expect(pageState.resultViewed).toBe(false);
  });
});

describe("text search event", () => {
  it("sends the first search from the start screen once, like one among the results", async () => {
    await openWidget();

    await submit("sofa");
    await respond(0, "u1");
    await submit("chair");

    const [fromStartScreen, amongResults, ...others] = searchEvents();
    expect(others).toEqual([]);
    expect(fromStartScreen).toMatchObject({
      typ: "widget_event",
      widget: "TPS",
      widgetId: "w1",
    });
    expect(fromStartScreen).toEqual(amongResults);
  });

  it("sends a query submitted again while it loads once", async () => {
    await openWidget();

    await submit("sofa");
    await submit("sofa");

    expect(searchEvents()).toHaveLength(1);
  });

  it("sends another query submitted while the first one loads", async () => {
    await openWidget();

    await submit("sofa");
    await submit("chair");
    await respond(0, "u1");
    await respond(1, "u2");

    expect(searchEvents()).toHaveLength(2);
    expect(
      allEvents().filter(({ typ }) => typ === "result_load_event"),
    ).toEqual([expect.objectContaining({ usageId: "u2" })]);
  });

  it("sends each attempt when the first one fails", async () => {
    await openWidget();
    await submit("sofa");
    requests[0](E.left({ kind: "network error" }));
    await settle();
    page.rootInstance.resetState();
    await settle();

    await submit("sofa");

    expect(searchEvents()).toHaveLength(2);
  });

  it("sends a start screen search after going back from the results", async () => {
    await openWidget();
    await submit("sofa");
    await respond(0, "u1");
    page.rootInstance.resetState();
    await settle();
    forgetEvents();

    await submit("sofa");

    expect(searchEvents()).toHaveLength(1);
  });

  it("sends nothing for a query that redirects", async () => {
    await openWidget();
    (autoSuggestClient as jest.Mock).mockImplementation(
      () => async () =>
        E.right({
          data: {
            query: "sale",
            completions: [
              { suggestion: "sale", url: "https://shop.test/sale" },
            ],
          },
        }),
    );
    page.root.shadowRoot
      .querySelector("vviinn-text-search")
      .addEventListener("vviinnRedirect", (event) => event.preventDefault());

    await submit("sale");

    expect(searchEvents()).toEqual([]);
  });

  it("leaves the search to the page's results when the widget has none of its own", async () => {
    await openWidget(`show-results-in-modal="false"`);
    useSearchStore(false).state.textSearchQuery = "sofa";

    await submit("sofa");

    expect(searchEvents()).toEqual([]);
  });
});
