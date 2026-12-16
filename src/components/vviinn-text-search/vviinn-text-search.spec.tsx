import { newSpecPage } from "@stencil/core/testing";
import { VviinnTextSearch } from "./vviinn-text-search";
import { resetStore } from "../../store/search.store";
import type { TextSearchEventData } from "../../recommendation/events";

beforeEach(() => resetStore("components"));

it("marks the search of the query it loads with as the page's initial query", async () => {
  const page = await newSpecPage({ components: [VviinnTextSearch], html: "" });
  const started: TextSearchEventData[] = [];
  page.doc.addEventListener("vviinnTextSearchStarted", (event) =>
    started.push((event as CustomEvent<TextSearchEventData>).detail),
  );

  await page.setContent(
    `<vviinn-text-search token="t" search-query="kleid"></vviinn-text-search>`,
  );

  expect(started).toEqual([
    expect.objectContaining({ query: "kleid", isInitialQuery: true }),
  ]);
});
