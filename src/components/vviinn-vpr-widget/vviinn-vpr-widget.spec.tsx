// Swiper ships ESM only, which Jest 27 can't parse; Stencil's transformer doesn't hoist
// jest.mock, so it has to precede the component import.
jest.mock("swiper/modules", () => ({ Pagination: {} }));
jest.mock("swiper/element", () => ({ register: jest.fn() }));
jest.mock("../../store/store", () => ({
  ...jest.requireActual("../../store/store"),
  trackEvent: jest.fn(() => Promise.resolve()),
}));

import { newSpecPage } from "@stencil/core/testing";
import { VviinnVprWidget } from "./vviinn-vpr-widget";
import { VviinnCarousel } from "../vviinn-carousel/vviinn-carousel";
import { VviinnProductCard } from "../vviinn-product-card/vviinn-product-card";
import { trackEvent } from "../../store/store";
import type { FavoriteEventData } from "../../recommendation/events";

class NoopObserver {
  observe() {}
  disconnect() {}
}
Object.assign(globalThis, {
  ResizeObserver: NoopObserver,
  MutationObserver: NoopObserver,
});

type WithResponse = {
  handleRecommendationsSuccess: (response: unknown) => void;
};

const respond = (widget: unknown, productIds: string[], usageId?: string) =>
  (widget as WithResponse).handleRecommendationsSuccess({
    usageId,
    data: {
      products: productIds.map((productId) => ({
        productId,
        price: { actual: 100 },
      })),
    },
    interactions: { dynamicFilters: [] },
  });

const trackedEvents = () =>
  (trackEvent as jest.Mock).mock.calls.map(([event]) => event);

const setup = () =>
  newSpecPage({
    components: [VviinnVprWidget],
    html: `<vviinn-vpr-widget token="t" campaign-type="VPR"></vviinn-vpr-widget>`,
  });

it("reports the recommendations loaded once per response", async () => {
  const page = await newSpecPage({
    components: [VviinnVprWidget],
    html: `<vviinn-vpr-widget></vviinn-vpr-widget>`,
  });
  respond(page.rootInstance, ["a"]);
  respond(page.rootInstance, ["b"]);
  let loaded = 0;
  page.root.addEventListener("vviinnRecommendationsLoaded", () => loaded++);

  page.root.dispatchEvent(
    new CustomEvent("vviinnProductLoad", { detail: { productId: "b" } }),
  );

  expect(loaded).toBe(1);
});

describe("usage ID", () => {
  const productLoad = (productId: string) =>
    new CustomEvent("vviinnProductLoad", {
      detail: { productId, productRank: 0, campaignTypeId: "VPR" },
    });

  it("sends the result and product events with the usage ID of the response on screen", async () => {
    const page = await setup();
    respond(page.rootInstance, ["a"], "u1");
    (trackEvent as jest.Mock).mockClear();

    respond(page.rootInstance, ["b"], "u2");
    page.root.dispatchEvent(productLoad("b"));

    const [resultLoad, productLoadEvent] = trackedEvents();
    expect(resultLoad.usageId).toBe("u2");
    expect(productLoadEvent).toMatchObject({ product: "b", usageId: "u2" });
  });

  it("leaves the usage ID out when the response carries none", async () => {
    const page = await setup();
    respond(page.rootInstance, ["a"], "u1");
    (trackEvent as jest.Mock).mockClear();

    respond(page.rootInstance, ["a"]);
    page.root.dispatchEvent(productLoad("a"));

    expect(trackedEvents()).toHaveLength(2);
    trackedEvents().forEach((event) =>
      expect(event).not.toHaveProperty("usageId"),
    );
  });
});

it("sends a favourite to tracking when it is added, not when it is removed", async () => {
  const page = await setup();
  (trackEvent as jest.Mock).mockClear();
  const favourite = (action: FavoriteEventData["action"]) =>
    new CustomEvent("vviinnAddToFavorite", {
      detail: { productId: "a", productRank: 0, campaignTypeId: "VPR", action },
    });

  page.root.dispatchEvent(favourite("add"));
  page.root.dispatchEvent(favourite("remove"));

  expect(trackedEvents()).toEqual([
    expect.objectContaining({ typ: "add_to_wishlist_event", product: "a" }),
  ]);
  expect(trackedEvents()[0]).not.toHaveProperty("action");
});

it("reports every product of a new response, also one kept in its slot", async () => {
  const page = await newSpecPage({
    components: [VviinnVprWidget, VviinnCarousel, VviinnProductCard],
    html: `<vviinn-vpr-widget token="t" campaign-type="VPR" mode="continuity"></vviinn-vpr-widget>`,
  });
  // Mock-doc events stop at a shadow root; in a browser the cards' composed ones reach the widget.
  page.root.shadowRoot.addEventListener("vviinnProductLoad", (event) =>
    page.root.dispatchEvent(event),
  );
  respond(page.rootInstance, ["a", "b"], "u1");
  await page.waitForChanges();
  (trackEvent as jest.Mock).mockClear();
  let loaded = 0;
  page.root.addEventListener("vviinnRecommendationsLoaded", () => loaded++);

  respond(page.rootInstance, ["a", "c"], "u2");
  await page.waitForChanges();

  const productLoads = trackedEvents()
    .filter(({ typ }) => typ === "product_load_event")
    .map(({ product, rank, usageId }) => `${product}:${rank} ${usageId}`);
  expect(productLoads).toEqual(["a:0 u2", "c:1 u2"]);
  expect(loaded).toBe(1);
});
