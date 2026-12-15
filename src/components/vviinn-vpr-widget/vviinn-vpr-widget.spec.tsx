// Swiper ships ESM only, which Jest 27 can't parse; Stencil's transformer doesn't hoist
// jest.mock, so it has to precede the component import.
jest.mock("swiper/modules", () => ({ Pagination: {} }));
jest.mock("swiper/element", () => ({ register: jest.fn() }));
jest.mock("../../store/store", () => ({
  ...jest.requireActual("../../store/store"),
  trackEvent: jest.fn(() => Promise.resolve()),
}));

let recommendationsAnswer: E.Either<unknown, unknown>;
// The service is curried over body, headers and API path before it runs
jest.mock("../../campaign/CampaignService", () => ({
  getRecommendationsService: () => () => () => () => () =>
    Promise.resolve(recommendationsAnswer),
}));

import * as E from "fp-ts/Either";
import { newSpecPage } from "@stencil/core/testing";
import { VviinnVprWidget } from "./vviinn-vpr-widget";
import { trackEvent } from "../../store/store";
import type { FavoriteEventData } from "../../recommendation/events";

type WithResponse = {
  handleRecommendationsSuccess: (response: unknown) => void;
};

const response = (productIds: string[], usageId?: string) => ({
  usageId,
  data: { products: productIds.map((productId) => ({ productId })) },
  interactions: { dynamicFilters: [] },
});

const respond = (widget: unknown, productIds: string[], usageId?: string) =>
  (widget as WithResponse).handleRecommendationsSuccess(
    response(productIds, usageId),
  );

const trackedEvents = () =>
  (trackEvent as jest.Mock).mock.calls.map(([event]) => event);

const setup = (attributes = "") =>
  newSpecPage({
    components: [VviinnVprWidget],
    html: `<vviinn-vpr-widget token="t" campaign-type="VPR" ${attributes}></vviinn-vpr-widget>`,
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

describe("no result", () => {
  const load = async (answer: E.Either<unknown, unknown>) => {
    recommendationsAnswer = answer;
    await setup(`product-id="p"`);
  };
  const resultEvents = () =>
    trackedEvents().filter(({ typ }) =>
      ["result_load_event", "no_result_event"].includes(typ),
    );

  beforeEach(() => (trackEvent as jest.Mock).mockClear());

  it("sends no result without a usage ID when the recommendations fail", async () => {
    await load(E.left({ kind: "network error" }));

    expect(resultEvents()).toEqual([
      expect.objectContaining({ typ: "no_result_event", widget: "VPR" }),
    ]);
    expect(resultEvents()[0]).not.toHaveProperty("usageId");
  });

  it("sends no result instead of the result load when no product is recommended", async () => {
    await load(E.right(response([], "u1")));

    expect(resultEvents()).toEqual([
      expect.objectContaining({ typ: "no_result_event", usageId: "u1" }),
    ]);
  });

  it("sends only the result load when products are recommended", async () => {
    await load(E.right(response(["a"], "u1")));

    expect(resultEvents()).toEqual([
      expect.objectContaining({ typ: "result_load_event", usageId: "u1" }),
    ]);
  });
});
