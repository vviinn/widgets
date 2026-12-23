// Swiper ships ESM only, which Jest 27 can't parse; Stencil's transformer doesn't hoist
// jest.mock, so the mocks have to precede the component import.
jest.mock("swiper/modules", () => ({ Pagination: {} }));
jest.mock("swiper/element", () => ({ register: jest.fn() }));
jest.mock("../../store/store", () => ({
  ...jest.requireActual("../../store/store"),
  trackEvent: jest.fn(() => Promise.resolve()),
}));

import { newSpecPage, SpecPage } from "@stencil/core/testing";
import { VviinnVpsWidget } from "./vviinn-vps-widget";
import { trackEvent } from "../../store/store";
import { resetStore, useSearchStore } from "../../store/search.store";
import type { SearchType } from "../../searchSession/searchSession";
import type { BasicEventData } from "../../recommendation/events";
import type { Recommendation } from "../../interfaces/product";

const trackedEvents = () =>
  (trackEvent as jest.Mock).mock.calls.map(([event]) => event);

const widgetEvents = () =>
  trackedEvents().filter(({ typ }) => typ === "widget_event");

beforeEach(() => {
  jest.clearAllMocks();
  resetStore("widget");
  resetStore("components");
});

const closeWidget = async () => {
  const page = await newSpecPage({
    components: [VviinnVpsWidget],
    html: `<vviinn-vps-widget token="t"></vviinn-vps-widget>`,
  });
  // Mock-doc elements have no scroll(), which closing the modal calls
  page.root.shadowRoot
    .querySelectorAll("[id]")
    .forEach((element) => Object.assign(element, { scroll: () => {} }));

  page.root.shadowRoot.querySelector("vviinn-overlayed-modal").dispatchEvent(
    new CustomEvent("vviinnWidgetClose", {
      detail: { campaignTypeId: "VPS" },
    }),
  );
};

it.each<SearchType>(["text", "image"])(
  "reports its close as VPS after a %s search",
  async (searchType) => {
    useSearchStore(true).state.searchType = searchType;

    await closeWidget();

    expect(widgetEvents().pop()).toMatchObject({
      action: "close",
      widget: "VPS",
      campaignTypeName: "Visual Search",
    });
  },
);

it("describes its own search as visual when it leaves the results to the page, whatever the page searched", async () => {
  useSearchStore(false).state.searchType = "text";
  const page = await newSpecPage({
    components: [VviinnVpsWidget],
    html: `<vviinn-vps-widget token="t" show-results-in-modal="false"></vviinn-vps-widget>`,
  });
  const widget = page.rootInstance as unknown as {
    getBasicEventData: () => BasicEventData;
  };

  expect(widget.getBasicEventData()).toMatchObject({ campaignTypeId: "VPS" });
});

describe("selected filters on a phone with the sorting", () => {
  beforeEach(() => {
    jest
      .spyOn(Object.getPrototypeOf(window), "matchMedia")
      .mockImplementation((media: string) => ({
        media,
        matches: true,
        addEventListener: () => {},
        removeEventListener: () => {},
      }));
  });

  afterEach(() => jest.restoreAllMocks());

  const renderResultSlide = async () => {
    const page = await newSpecPage({
      components: [VviinnVpsWidget],
      html: `<vviinn-vps-widget token="t" sorting-show></vviinn-vps-widget>`,
    });
    // Its watcher scrolls the modal's body, which isn't rendered here
    Object.assign(page.rootInstance, {
      slidePositionWatcher: () => {},
      slidePosition: 1,
    });
    await page.waitForChanges();
    return page;
  };

  const filtersUnderSearch = (page: SpecPage) =>
    page.root.shadowRoot.querySelector(
      ".source-wrapper vviinn-selected-filters",
    );

  it("joins the sorting chip above the results", async () => {
    useSearchStore(true).state.results = [
      { productId: "p1" } as Recommendation,
    ];
    const page = await renderResultSlide();

    expect(filtersUnderSearch(page)).toBeNull();
    // vviinn-results isn't registered here, so its props land as attributes
    expect(
      page.root.shadowRoot
        .querySelector("vviinn-results")
        .hasAttribute("selectedfiltersshow"),
    ).toBe(true);
  });

  it("goes back under the search when a filter leaves no results", async () => {
    const { state } = useSearchStore(true);
    state.results = [{ productId: "p1" } as Recommendation];
    const page = await renderResultSlide();

    state.results = [];
    await page.waitForChanges();

    expect(filtersUnderSearch(page)).not.toBeNull();
    expect(
      page.root.shadowRoot
        .querySelector("vviinn-results")
        .hasAttribute("selectedfiltersshow"),
    ).toBe(false);
  });
});
