import type { SearchStore } from "../search.store";

/** The first page and an upload's hi-res pass have answered, so the search on screen can be reordered or continued. */
export const isSearchSettled = ({
  searchStatus,
  hiResPending,
}: Pick<SearchStore, "searchStatus" | "hiResPending">) =>
  searchStatus === "success" && !hiResPending;
