import type { SearchStore } from "../search.store";

type LastTextSearchState = Pick<
  SearchStore,
  "searchType" | "searchedTextQuery"
>;

/** An image or listing search in between leaves searchedTextQuery behind, yet replaces the text results. */
export const isLastTextSearch = (
  { searchType, searchedTextQuery }: LastTextSearchState,
  query: string,
) => searchType === "text" && searchedTextQuery === query;

/** Submitting the query that is still loading repeats the same search. */
export const isTextSearchLoading = (
  state: LastTextSearchState & Pick<SearchStore, "searchStatus">,
  query: string,
) => state.searchStatus === "loading" && isLastTextSearch(state, query);
