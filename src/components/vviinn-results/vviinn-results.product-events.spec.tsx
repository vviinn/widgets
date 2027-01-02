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

const observers = new Set<(isIntersecting: boolean) => void>();
const scrollIntoView = () =>
  [...observers].forEach((notify) => {
    notify(true);
  });
jest.mock("../../dom/intersectionObserver", () => ({
  ...jest.requireActual("../../dom/intersectionObserver"),
  setupIntersectionObserver: (
    _: Element,
    { onIntersectionChange }: IntersectionObserverConfig,
  ) => {
    observers.add(onIntersectionChange);
    return { disconnect: () => observers.delete(onIntersectionChange) };
  },
}));

import * as E from "fp-ts/Either";
import { newSpecPage, SpecPage } from "@stencil/core/testing";
import { VviinnResults } from "./vviinn-results";
import { VviinnProductCard } from "../vviinn-product-card/vviinn-product-card";
import { trackEvent } from "../../store/store";
import {
  makeTextSearchRequest,
  resetResultEvents,
  resetStore,
  useSearchStore,
} from "../../store/search.store";
import { textSearchSessionClient } from "../../searchSession/searchSession";
import type { Recommendation } from "../../interfaces";
import type { IntersectionObserverConfig } from "../../dom/intersectionObserver";

class NoopObserver {
  observe() {}
  disconnect() {}
}
Object.assign(globalThis, {
  ResizeObserver: NoopObserver,
  MutationObserver: NoopObserver,
});

const { state } = useSearchStore(false);

const products = (...ids: string[]) =>
  ids.map(
    (productId) => ({ productId, price: { actual: 100 } }) as Recommendation,
  );

/** Each tracked event as "load a:0 u1": kind, product, rank and usage ID. */
const takeEvents = () => {
  const { calls } = (trackEvent as jest.Mock).mock;
  const events = calls.map(([{ typ, product, rank, usageId }]) =>
    typ.startsWith("product_")
      ? `${typ.split("_")[1]} ${product}:${rank} ${usageId}`
      : `${typ} ${usageId}`,
  );
  (trackEvent as jest.Mock).mockClear();
  return events;
};

let page: SpecPage;

/** Mock-doc events stop at a shadow root; in a browser the cards' composed ones reach the results. */
const passEventsThroughShadowRoot = () =>
  ["vviinnProductLoad", "vviinnProductView"].forEach((name) =>
    page.root.shadowRoot.addEventListener(name, (event) =>
      page.root.dispatchEvent(event),
    ),
  );

/** vviinn-image isn't registered here, so the cards get their images by hand. */
const loadImages = () =>
  page.root.shadowRoot
    .querySelectorAll("vviinn-product-card")
    .forEach((card) => {
      const image = card.shadowRoot.querySelector("vviinn-image");
      if (!card.hasAttribute("data-image-loaded"))
        image.imageRef(page.doc.createElement("img"));
      card.setAttribute("data-image-loaded", "");
    });

const search = async (usageId: string, ids: string[], offset = 0) => {
  (textSearchSessionClient as jest.Mock).mockReturnValue(async () =>
    E.right({
      data: { products: products(...ids) },
      requestId: "r1",
      usageId,
    }),
  );
  if (offset === 0) resetResultEvents("components");
  await makeTextSearchRequest("components", "sofa", "t", { offset });
  await page.waitForChanges();
  loadImages();
};

beforeEach(async () => {
  jest.clearAllMocks();
  observers.clear();
  resetStore("components");
  page = await newSpecPage({
    components: [VviinnResults, VviinnProductCard],
    html: `<vviinn-results token="t"></vviinn-results>`,
  });
  passEventsThroughShadowRoot();
  await search("u1", ["a", "b", "c"]);
  scrollIntoView();
  takeEvents();
});

it("reports every card of a new response: kept in place, moved and new", async () => {
  await search("u2", ["a", "c", "d"]);

  expect(takeEvents().sort()).toEqual([
    "load a:0 u2",
    "load c:1 u2",
    "load d:2 u2",
    "result_load_event u2",
  ]);

  scrollIntoView();

  expect(takeEvents().sort()).toEqual([
    "result_view_event u2",
    "view a:0 u2",
    "view c:1 u2",
    "view d:2 u2",
  ]);
});

it("sends the result view when the new response changes nothing on screen", async () => {
  await search("u2", ["a", "b", "c"]);
  scrollIntoView();

  expect(takeEvents()).toContain("result_view_event u2");
});

it("reports only the added cards of a next page", async () => {
  await search("u2", ["d", "e"], 3);
  scrollIntoView();

  expect(takeEvents().sort()).toEqual([
    "load d:3 u2",
    "load e:4 u2",
    "view d:3 u2",
    "view e:4 u2",
  ]);
});

it("reports nothing when it renders again without a new response", async () => {
  page.root.currencySign = "CHF";
  await page.waitForChanges();
  scrollIntoView();

  expect(takeEvents()).toEqual([]);
});

it("reports only the new cards when a hi-res pass refines the results", async () => {
  Object.assign(state, {
    results: products("b", "a", "d"),
    usageId: "u2",
    productUsageIds: { a: "u2", b: "u2", d: "u2" },
  });
  await page.waitForChanges();
  loadImages();
  scrollIntoView();

  expect(takeEvents()).toEqual(["load d:2 u2", "view d:2 u2"]);
});

it("keeps the product events of a closed widget from tracking and from the page", async () => {
  const onPage: string[] = [];
  ["vviinnProductLoad", "vviinnProductView"].forEach((name) =>
    page.body.addEventListener(name, () => onPage.push(name)),
  );
  await search("u2", ["a", "d"]);
  scrollIntoView();
  expect(onPage).toHaveLength(4);
  onPage.length = 0;
  takeEvents();

  page.root.resultsVisible = false;
  await search("u3", ["a", "e"]);
  scrollIntoView();

  expect(takeEvents()).toEqual([]);
  expect(onPage).toEqual([]);
});
