import { newSpecPage, SpecPage } from "@stencil/core/testing";
import { VviinnSorting } from "./vviinn-sorting";
import { resetStore, useSearchStore } from "../../store/search.store";
import type { Recommendation } from "../../interfaces";

const state = useSearchStore(false).state;
const widgetState = useSearchStore(true).state;

const products = (...ids: string[]) =>
  ids.map((productId) => ({ productId }) as Recommendation);

/** Renders over a search that answered with two products, unless given other results. */
const render = async (results = products("a", "b")) => {
  Object.assign(state, { searchStatus: "success", results });
  const page = await newSpecPage({
    components: [VviinnSorting],
    html: `<vviinn-sorting locale="en"></vviinn-sorting>`,
  });
  const picked = jest.fn();
  page.doc.addEventListener("vviinnSortingChanged", (event: CustomEvent) =>
    picked(event.detail),
  );
  const shadow = page.root.shadowRoot;
  const toggle = () => shadow.querySelector<HTMLButtonElement>(".toggle");
  const options = () =>
    Array.from(shadow.querySelectorAll<HTMLButtonElement>(".option"));
  const openList = async () => {
    toggle().click();
    await page.waitForChanges();
  };
  return { page, shadow, toggle, options, openList, picked };
};

beforeEach(() => {
  resetStore("components", "all");
  resetStore("widget", "all");
});

afterEach(() => jest.restoreAllMocks());

describe("vviinn-sorting", () => {
  it("lists the orders once the chip is clicked", async () => {
    const { toggle, options, openList } = await render();
    expect(options()).toHaveLength(0);

    await openList();

    expect(options().map((option) => option.textContent)).toEqual([
      "Relevance",
      "Price: Low to High",
      "Price: High to Low",
      "Name",
    ]);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
  });

  it("tells the page the order picked and closes the list", async () => {
    const { page, options, openList, picked } = await render();
    await openList();

    options()[2].click();
    await page.waitForChanges();

    expect(picked).toHaveBeenCalledWith({
      sorting: { attribute: "price", order: "desc" },
      isTriggeredByVpsWidget: false,
    });
    expect(options()).toHaveLength(0);
  });

  it("tells nothing when the order picked is the one on screen", async () => {
    state.sorting = { attribute: "price", order: "desc" };
    const { options, openList, picked } = await render();
    await openList();

    options()[2].click();

    expect(picked).not.toHaveBeenCalled();
  });

  it("names the order of the search on screen and clears it to relevance", async () => {
    state.sorting = { attribute: "price", order: "asc" };
    const { shadow, picked } = await render();

    expect(shadow.querySelector(".label").textContent).toBe(
      "Price: Low to High",
    );
    shadow.querySelector<HTMLButtonElement>(".clear").click();

    expect(picked).toHaveBeenCalledWith({
      sorting: null,
      isTriggeredByVpsWidget: false,
    });
  });

  it("shows no name and no clear button in relevance order", async () => {
    const { shadow } = await render();

    expect(shadow.querySelector(".label")).toBeNull();
    expect(shadow.querySelector(".clear")).toBeNull();
  });

  it("follows the store of its own shape, not the widget's", async () => {
    widgetState.sorting = { attribute: "price", order: "asc" };
    const { shadow } = await render();

    expect(shadow.querySelector(".label")).toBeNull();
  });

  it("shows nothing while there are no results to sort", async () => {
    const { toggle } = await render([]);

    expect(toggle()).toBeNull();
  });

  it.each([
    ["a first page loads", { searchStatus: "loading" as const }],
    ["the upload's hi-res search is pending", { hiResPending: true }],
  ])("neither opens nor clears while %s", async (_, pending) => {
    state.sorting = { attribute: "price", order: "asc" };
    const { page, shadow, options, openList, picked } = await render();
    Object.assign(state, pending);
    await page.waitForChanges();

    await openList();
    shadow.querySelector<HTMLButtonElement>(".clear").click();

    expect(options()).toHaveLength(0);
    expect(picked).not.toHaveBeenCalled();
  });

  it("closes the list once a first page starts loading", async () => {
    const { page, options, openList } = await render();
    await openList();

    state.searchStatus = "loading";
    await page.waitForChanges();

    expect(options()).toHaveLength(0);
  });

  const escape = () =>
    new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      composed: true,
      cancelable: true,
    });

  it("closes only the list on Escape wherever the focus is, keeping it from a modal around", async () => {
    const { page, options, openList } = await render();
    await openList();
    // Mock-doc has no capture phase and runs every listener of a node, so the window stands for the modal's document
    const modal = jest.fn();
    page.win.addEventListener("keydown", modal);

    const event = escape();
    page.body.dispatchEvent(event);
    await page.waitForChanges();

    expect(options()).toHaveLength(0);
    expect(modal).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it("lets Escape through while the list is closed", async () => {
    const { page } = await render();
    const modal = jest.fn();
    page.doc.addEventListener("keydown", modal);

    page.root.dispatchEvent(escape());

    expect(modal).toHaveBeenCalled();
  });

  it("closes the list on a click outside", async () => {
    const { page, options, openList } = await render();
    await openList();

    page.body.click();
    await page.waitForChanges();

    expect(options()).toHaveLength(0);
  });

  it.each([
    ["a parent scrolls", (page: SpecPage) => page.body, "scroll"],
    ["the page scrolls", (page: SpecPage) => page.win, "scroll"],
    ["the window resizes", (page: SpecPage) => page.win, "resize"],
  ])(
    "closes the list once %s, which would leave it away from the chip",
    async (_, target, type) => {
      const { page, options, openList } = await render();
      await openList();

      target(page).dispatchEvent(new Event(type));
      await page.waitForChanges();

      expect(options()).toHaveLength(0);
    },
  );

  it.each([
    ["under the chip", 100, "100px"],
    [
      "to the left, from the chip's right edge, near the right of the screen",
      900,
      "780px",
    ],
  ])("opens the list %s", async (_, chipLeft, listLeft) => {
    const { page, openList } = await render();
    Object.defineProperty(page.doc.documentElement, "clientWidth", {
      value: 1000,
      configurable: true,
    });
    const chip = page.root.shadowRoot.querySelector(".chip");
    const rect = (left: number, width: number) =>
      ({ left, right: left + width, top: 0, bottom: 36, width }) as DOMRect;
    jest
      .spyOn(Object.getPrototypeOf(chip), "getBoundingClientRect")
      .mockImplementation(function (this: Element) {
        return this === chip ? rect(chipLeft, 40) : rect(0, 160);
      });
    await openList();

    const list = page.root.shadowRoot.querySelector<HTMLElement>(".options");
    expect(list.style.left).toBe(listLeft);
  });
});
