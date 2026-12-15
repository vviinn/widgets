// Swiper ships ESM only, which Jest 27 can't parse; Stencil's transformer doesn't hoist
// jest.mock, so the mocks have to precede the component import.
jest.mock("swiper/modules", () => ({ Pagination: {} }));
jest.mock("swiper/element", () => ({ register: jest.fn() }));
jest.mock("../../store/store", () => ({
  ...jest.requireActual("../../store/store"),
  trackEvent: jest.fn(() => Promise.resolve()),
}));

import { newSpecPage } from "@stencil/core/testing";
import { VviinnVpsWidget } from "./vviinn-vps-widget";
import { resetStore, useSearchStore } from "../../store/search.store";
import type { BasicEventData } from "../../recommendation/events";

beforeEach(() => {
  jest.clearAllMocks();
  resetStore("widget");
  resetStore("components");
});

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
