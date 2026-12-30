import { newSpecPage } from "@stencil/core/testing";
import { VviinnFilters } from "./vviinn-filters";
import { VviinnExtendedFilters } from "./vviinn-extended-filters";
import { VviinnSelectedFilters } from "./vviinn-selected-filters";
import { initializeLocale } from "../../locale";
import { resetStore, useSearchStore } from "../../store/search.store";
import { appliedFilter, categoricalFilter } from "../../filters/testFixtures";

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
  // vviinn-filters has no locale of its own: the components around it load the translations
  await initializeLocale("en");
  resetStore("components", "all");
  state.dynamicFilters = [categoryFilter];
});

describe("filter labels", () => {
  it("names the filter button and its options without HTML entities", async () => {
    const { page, shadow } = await render(
      VviinnFilters,
      `<vviinn-filters></vviinn-filters>`,
    );
    const button = shadow.querySelector<HTMLButtonElement>(
      ".filters-main-button",
    );
    expect(button.getAttribute("aria-label")).toBe("Hosen/Shorts & Co filter");

    button.click();
    await page.waitForChanges();

    expect(
      shadow.querySelector(".filters-footer").getAttribute("aria-label"),
    ).toContain("Hosen/Shorts & Co");
    expect(shadow.querySelector("[aria-live]").textContent).toContain(
      "Hosen/Shorts & Co",
    );
  });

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

  it("names a selected filter in full on hover and for screen readers", async () => {
    state.requestFilters = [appliedFilter("category", [LONG_NAME])];
    const { shadow } = await render(
      VviinnSelectedFilters,
      `<vviinn-selected-filters locale="en"></vviinn-selected-filters>`,
    );

    const name = shadow.querySelector(`[title="${LONG_NAME}"]`);
    expect(name).not.toBeNull();
    expect(name.closest("button").getAttribute("aria-label")).toBe(
      `Remove filter: ${LONG_NAME}`,
    );
  });
});
