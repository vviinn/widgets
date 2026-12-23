import type { Sorting } from "../../interfaces";

export type SortingOption = {
  /** Key of the option's label under `sorting` in the translations. */
  labelKey: string;
  /** Null is relevance, the order the search returns. */
  sorting: Sorting | null;
};

export const SORTING_OPTIONS: SortingOption[] = [
  { labelKey: "relevance", sorting: null },
  { labelKey: "priceAsc", sorting: { attribute: "price", order: "asc" } },
  { labelKey: "priceDesc", sorting: { attribute: "price", order: "desc" } },
  { labelKey: "name", sorting: { attribute: "title", order: "asc" } },
];
