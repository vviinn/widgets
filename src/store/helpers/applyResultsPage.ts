import type { Recommendation } from "../../interfaces";

/** The fields a results page writes; a subset of SearchStore so the rule can be tested on its own. */
export type ResultsPageState = {
  results: Recommendation[];
  pageSize: number;
  resultsOffset: number;
  hasMoreResults: boolean;
  loadingMoreResults: boolean;
  /** The usage ID of the first page's response, for the events about the results as a whole. */
  usageId: string | null;
  /** The usage ID of the response that brought each product shown, by product ID. */
  productUsageIds: Record<string, string>;
  /** Moves with each new set of results, so every card reports its product again. */
  resultsVersion: number;
};

/**
 * The page at offset 0 replaces the list, a later page extends it. The response carries no page
 * size, so the largest page seen is taken as one: a shorter, empty or all-duplicate page ends the
 * list (an API without paging repeats the first page), and a short first page shows Show more once.
 * `resultsOffset` counts what the server sent, duplicates included: the next page starts there.
 * A product keeps the usage ID of the response that first brought it.
 * A refinement, the hi-res pass of an upload, replaces the list but is not a new set of results.
 */
export const applyResultsPage = (
  state: ResultsPageState,
  products: Recommendation[],
  offset: number,
  usageId?: string | null,
  isRefinement: boolean = false,
) => {
  let newProducts = products;
  let knownUsageIds = state.productUsageIds;

  if (offset === 0) {
    state.results = products;
    state.pageSize = Math.max(state.pageSize, products.length);
    state.usageId = usageId ?? null;
    knownUsageIds = {};
    if (!isRefinement) state.resultsVersion += 1;
  } else {
    const shownIds = new Set(state.results.map(({ productId }) => productId));
    newProducts = products.filter(({ productId }) => !shownIds.has(productId));
    state.results = [...state.results, ...newProducts];
  }

  state.productUsageIds = usageId
    ? {
        ...knownUsageIds,
        ...Object.fromEntries(
          newProducts.map(({ productId }) => [productId, usageId]),
        ),
      }
    : knownUsageIds;

  state.resultsOffset = offset + products.length;
  state.hasMoreResults =
    newProducts.length > 0 && products.length >= state.pageSize;
  state.loadingMoreResults = false;
};
