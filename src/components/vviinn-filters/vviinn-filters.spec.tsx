import { newSpecPage } from "@stencil/core/testing";
import { VviinnExtendedFilters } from "./vviinn-extended-filters";
import { initializeLocale } from "../../locale";
import { resetStore, useSearchStore } from "../../store/search.store";
import { categoricalFilter } from "../../filters/testFixtures";

const state = useSearchStore(false).state;

const LONG_NAME = "Boxspringbetten ‹ Betten & Hochbetten/Kinder";

const categoryFilter = {
  ...categoricalFilter("category", [{ value: LONG_NAME, selected: false }]),
  label: "Hosen/Shorts & Co",
  isPrimary: true,
};

const render = async (component: any, html: string) => {
  const page = await newSpecPage({ components: [component], html });
  return { page, shadow: page.root.shadowRoot };
};

beforeEach(async () => {
  await initializeLocale("en");
  resetStore("components", "all");
  state.dynamicFilters = [categoryFilter];
});

describe("filter labels", () => {
  it("shows an option's full name on hover", async () => {
    const { page, shadow } = await render(
      VviinnExtendedFilters,
      `<vviinn-extended-filters locale="en" mode="preview"></vviinn-extended-filters>`,
    );
    shadow
      .querySelector<HTMLButtonElement>(".filters-modal-main-button")
      .click();
    await page.waitForChanges();

    const name = shadow.querySelector(".filters-more-modal-button > span");
    expect(name.getAttribute("title")).toBe(LONG_NAME);
    expect(name.textContent).toBe(LONG_NAME);
  });
});
