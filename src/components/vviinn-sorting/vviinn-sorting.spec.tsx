import { newSpecPage } from "@stencil/core/testing";
import { h } from "@stencil/core";
import { VviinnSorting } from "./vviinn-sorting";
import { initializeLocale } from "../../locale";
import type { Sorting } from "../../interfaces";

const render = async (sorting: Sorting | null = null, disabled = false) => {
  await initializeLocale("en");
  const picked = jest.fn();
  const page = await newSpecPage({
    components: [VviinnSorting],
    template: () => (
      <vviinn-sorting
        sorting={sorting}
        disabled={disabled}
        onVviinnSortingChange={(event: CustomEvent) => picked(event.detail)}
      />
    ),
  });
  const shadow = page.root.shadowRoot;
  const toggle = shadow.querySelector<HTMLButtonElement>(".toggle");
  const options = () =>
    Array.from(shadow.querySelectorAll<HTMLButtonElement>(".option"));
  const openList = async () => {
    toggle.click();
    await page.waitForChanges();
  };
  return { page, shadow, toggle, options, openList, picked };
};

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
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("tells the order picked and closes the list", async () => {
    const { page, options, openList, picked } = await render();
    await openList();

    options()[2].click();
    await page.waitForChanges();

    expect(picked).toHaveBeenCalledWith({ attribute: "price", order: "desc" });
    expect(options()).toHaveLength(0);
  });

  it("names the order on screen and clears it to relevance", async () => {
    const { shadow, picked } = await render({
      attribute: "price",
      order: "asc",
    });

    expect(shadow.querySelector(".label").textContent).toBe(
      "Price: Low to High",
    );
    shadow.querySelector<HTMLButtonElement>(".clear").click();

    expect(picked).toHaveBeenCalledWith(null);
  });

  it("shows no name and no clear button in relevance order", async () => {
    const { shadow } = await render();

    expect(shadow.querySelector(".label")).toBeNull();
    expect(shadow.querySelector(".clear")).toBeNull();
  });

  const escape = () =>
    new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      composed: true,
      cancelable: true,
    });

  it("closes only the list on Escape, keeping it from a modal around", async () => {
    const { page, options, openList } = await render();
    const modal = jest.fn();
    page.doc.addEventListener("keydown", modal);
    await openList();

    const event = escape();
    page.root.dispatchEvent(event);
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

  it("neither opens nor clears while disabled", async () => {
    const { shadow, options, openList, picked } = await render(
      { attribute: "price", order: "asc" },
      true,
    );

    await openList();
    shadow.querySelector<HTMLButtonElement>(".clear").click();

    expect(options()).toHaveLength(0);
    expect(picked).not.toHaveBeenCalled();
  });

  it("closes the list once disabled", async () => {
    const { page, options, openList } = await render();
    await openList();

    page.root.disabled = true;
    await page.waitForChanges();

    expect(options()).toHaveLength(0);
  });

  it("closes the list on a click outside", async () => {
    const { page, options, openList } = await render();
    await openList();

    page.body.click();
    await page.waitForChanges();

    expect(options()).toHaveLength(0);
  });
});
