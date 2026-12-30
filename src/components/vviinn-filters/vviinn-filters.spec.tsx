import { newSpecPage } from "@stencil/core/testing";
import { VviinnFilters } from "./vviinn-filters";
import { VviinnSelectedFilters } from "./vviinn-selected-filters";
import { initializeLocale } from "../../locale";
import { resetStore, useSearchStore } from "../../store/search.store";
import { appliedFilter, categoricalFilter } from "../../filters/testFixtures";

const state = useSearchStore(false).state;

const NAME = "Boxspringbetten ‹ Betten & Hochbetten/Kinder";

const categoryFilter = {
  ...categoricalFilter("category", [{ value: NAME, selected: false }]),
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

  it("names a selected filter for screen readers without HTML entities", async () => {
    state.requestFilters = [appliedFilter("category", [NAME])];
    const { shadow } = await render(
      VviinnSelectedFilters,
      `<vviinn-selected-filters locale="en"></vviinn-selected-filters>`,
    );

    const labels = Array.from(
      shadow.querySelectorAll(".filters-more-modal-button"),
      (chip) => chip.getAttribute("aria-label"),
    );
    expect(labels).toContain(`Remove filter: ${NAME}`);
  });
});
