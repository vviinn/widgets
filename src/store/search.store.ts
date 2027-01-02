import { createStore } from "@stencil/store";
import * as TE from "fp-ts/TaskEither";
import * as T from "fp-ts/Task";
import * as E from "fp-ts/Either";
import { identity, pipe } from "fp-ts/function";
import {
  AutoSuggestRequest,
  QueryCompletion,
  Recommendation,
  RequestStaticFilters,
  Stream,
  Redirect,
} from "../interfaces";
import {
  autoSuggestClient,
  visualSearchSessionClient,
  textSearchSessionClient,
  SearchType,
  productListingPageSessionClient,
} from "../searchSession/searchSession";

import { getTokenWithBody } from "../utils/token/tokenUtils";
import { checkFileWithExtention, resizeFileTo } from "./file-processing";
import { imageFromFileTask } from "../Image/fromFile";
import {
  ProductListingPageRequest,
  Rectangle,
  Sorting,
  TextSearchRequest,
  VisualSearchRequest,
  VisualSearchResponse,
} from "../interfaces";
import {
  ResponseDynamicFilterItem,
  RequestDynamicFilterItem,
} from "../campaign/VPRCampaignService";
import { setBodyAndHeaders } from "../network/utils";
import { encodeToBase64UTF8 } from "../utils/string/encodeToBase64UTF8";
import {
  addIfDefined,
  addIfNotEmpty,
  addNestedIfNotEmpty,
} from "../utils/collections/collectionsUtils";
import { divideOnSized } from "../geometry/Rectangle";
import { fileToB64 } from "../file";
import { ImageType, shouldResize } from "./image-processing";
import type { ObservableMap } from "@stencil/store";

type OnChangeHandler<T> = ObservableMap<T>["onChange"];
import { applyResponseFilters } from "./helpers/applyResponseFilters";
import { startSearch, startUpload } from "./helpers/searchSequence";
import { applyResultsPage } from "./helpers/applyResultsPage";
import { SearchSuccessEventData } from "../recommendation/events";
import { campaignTypeNames } from "../campaign/Campaign";
import { version } from "../../package.json";
import { isSafeLink } from "../helpers/url/isSafeLink";
import { withSafeLinks } from "./helpers/completions";

export type SearchStoreName = "widget" | "components" | "shopTheLook";
export type SearchStatus = "idle" | "loading" | "success" | "error";

type AppStateGlobalDefaults = {
  excluded: RequestStaticFilters["excluded"] | null;
  campaignId: string;
  campaignIdTextSearch: string;
  campaignIdVisualSearch: string;
};

type AppStateDefaults = {
  visualSearchId: string | null;
  textSearchId: string | null;
  /** Follows the search field as the shopper types, sent or not. */
  textSearchQuery: string | null;
  /** The query of the text search on screen: its next page and its filters go with it. */
  searchedTextQuery: string | null;
  searchType: SearchType | null;
  searchStatus: SearchStatus;
  resultLoaded: boolean;
  resultViewed: boolean;
  image: HTMLImageElement | null;
  imageBounds: Rectangle | null;
  searchArea: Rectangle | null;
  croppedImageUrl: string | null;
  visualSearchStarted: boolean;
  requestFilters: RequestDynamicFilterItem[];
  /** The order the shopper picked; null is relevance. A new search returns to relevance. */
  sorting: Sorting | null;
  productListingPageId: string | null;
  pageSize: number;
};

type ReceivedDataDefaults = {
  results: Recommendation[];
  sourceProduct: Recommendation | null;
  dynamicFilters: ResponseDynamicFilterItem[];
  detectedObjects: Rectangle[];
  stream: Stream | null;
  redirect: (Redirect & { query?: string; searchId?: string }) | null;
  resultsOffset: number;
  hasMoreResults: boolean;
  loadingMoreResults: boolean;
  /** Set from an upload until its hi-res search answers: a next page asked for earlier would make that answer stale. */
  hiResPending: boolean;
  /** The usage ID of the first page's response, for the events about the results as a whole. */
  usageId: string | null;
  /** The usage ID of the response that brought each product shown, by product ID. */
  productUsageIds: Record<string, string>;
};

export type SearchStore = AppStateGlobalDefaults &
  AppStateDefaults &
  ReceivedDataDefaults;

const appStateGlobalDefaults: AppStateGlobalDefaults = {
  excluded: null,
  campaignId: "",
  campaignIdTextSearch: "",
  campaignIdVisualSearch: "",
};

const appStateDefaults: AppStateDefaults = {
  visualSearchId: null,
  textSearchId: null,
  textSearchQuery: null,
  searchedTextQuery: null,
  searchType: null,
  searchStatus: "idle",
  resultLoaded: false,
  resultViewed: false,
  image: null,
  imageBounds: null,
  searchArea: null,
  croppedImageUrl: null,
  visualSearchStarted: false,
  requestFilters: [],
  sorting: null,
  productListingPageId: null,
  pageSize: 0,
};

const receivedDataDefaults: ReceivedDataDefaults = {
  results: [],
  sourceProduct: null,
  dynamicFilters: [],
  detectedObjects: [],
  stream: null,
  redirect: null,
  resultsOffset: 0,
  hasMoreResults: false,
  loadingMoreResults: false,
  hiResPending: false,
  usageId: null,
  productUsageIds: {},
};

const storeDefaults: SearchStore = {
  ...appStateGlobalDefaults,
  ...appStateDefaults,
  ...receivedDataDefaults,
};

const widgetStore = createStore<SearchStore>(storeDefaults);
const searchState = widgetStore.state;
const onChangeWidgetState: OnChangeHandler<SearchStore> = widgetStore.onChange;

const componentsStore = createStore<SearchStore>(storeDefaults);
const componentsState = componentsStore.state;
const onChangeComponentsState: OnChangeHandler<SearchStore> =
  componentsStore.onChange;

const shopTheLookDefaults: SearchStore = {
  ...storeDefaults,
};

const shopTheLookStore = createStore<SearchStore>(shopTheLookDefaults);
const shopTheLookState = shopTheLookStore.state;
const onChangeShopTheLookState: OnChangeHandler<SearchStore> =
  shopTheLookStore.onChange;

const useStore = (store: SearchStoreName): SearchStore => {
  switch (store) {
    case "widget":
      return searchState;
    case "components":
      return componentsState;
    case "shopTheLook":
      return shopTheLookState;
    default:
      throw new Error(`Unknown store name: ${store}`);
  }
};

/** A new result is on its way, so its load and view events are due again. */
export const resetResultEvents = (store: SearchStoreName) => {
  const state = useStore(store);
  state.resultLoaded = false;
  state.resultViewed = false;
};

export type ResetMode =
  | "appStateOnly"
  | "receivedDataOnly"
  | "appStateAndReceivedData"
  | "all";

/** `excludedFields` names the fields the reset leaves alone. */
export const resetStore = (
  store: SearchStoreName,
  mode: ResetMode = "appStateAndReceivedData",
  excludedFields: (keyof SearchStore)[] = [],
) => {
  const state = useStore(store);

  let resetPayload: Partial<SearchStore> = {};

  switch (mode) {
    case "appStateOnly":
      resetPayload = { ...appStateDefaults };
      break;

    case "receivedDataOnly":
      resetPayload = { ...receivedDataDefaults };
      break;

    case "appStateAndReceivedData":
      resetPayload = {
        ...appStateDefaults,
        ...receivedDataDefaults,
      };
      break;

    case "all":
      resetPayload = { ...storeDefaults };
      break;
  }

  for (const key of excludedFields) {
    delete resetPayload[key];
  }
  Object.assign(state, resetPayload);
};

const emitSearchSuccess = (
  storeName: SearchStoreName,
  state: SearchStore,
  campaignTypeId: "VPS" | "TPS",
) => {
  const requestId =
    campaignTypeId === "VPS"
      ? state.visualSearchId || ""
      : state.textSearchId || "";

  const eventData: SearchSuccessEventData = {
    results: state.results,
    dynamicFilters: state.dynamicFilters,
    detectedObjects: state.detectedObjects,
    requestId,
    ...addIfDefined(
      "query",
      state.searchType === "text"
        ? state.searchedTextQuery
        : state.textSearchQuery,
    ),
    storeName,
    campaignTypeId,
    campaignTypeName: campaignTypeNames[campaignTypeId],
    widgetVersion: version,
  };

  document.dispatchEvent(
    new CustomEvent("vviinnSearchSuccess", {
      detail: eventData,
      bubbles: true,
      composed: true,
    }),
  );
};

const updateVisualSearchState =
  (store: SearchStoreName, isHiResUpdate: boolean, offset: number) =>
  async (response: VisualSearchResponse) => {
    const state = useStore(store);

    if (store === "shopTheLook") {
      state.visualSearchId = response.requestId;
      return;
    }

    // A hi-res update refines the same search: it sends no new result load, and the events
    // after the replacement carry its usage ID, or the upload's when it has none
    const usageId = isHiResUpdate
      ? (response.usageId ?? state.usageId)
      : response.usageId;
    applyResultsPage(state, response.data.products, offset, usageId);
    if (offset > 0) return;

    const detectedObjects = response.interactions.suggestedSearchAreas.map(
      ({ rectangle }) => rectangle,
    );
    if (detectedObjects.length > 0) state.detectedObjects = detectedObjects;

    state.visualSearchId = response.requestId;
    applyResponseFilters(state, response.interactions.dynamicFilters);
    const { redirect } = response.interactions;
    state.redirect = isSafeLink(redirect?.url)
      ? { ...redirect, searchId: response.requestId }
      : null;

    state.stream = response?.stream ?? null;
    state.searchStatus = "success";

    if (!isHiResUpdate) emitSearchSuccess(store, state, "VPS");
  };

const updateImageState =
  (store: SearchStoreName, isStale: () => boolean) => (file: File) =>
    pipe(
      TE.fromTask(imageFromFileTask(file)),
      TE.map((image) => {
        if (!isStale()) useStore(store).image = image;
        return file;
      }),
    );

const handleSearchError =
  (store: SearchStoreName, isStale: () => boolean) =>
  <E>(error: E): E => {
    // A stale failure would wipe the newer request's results and show an error over them.
    if (isStale()) return error;

    // Keep dynamicFilters: they pair with requestFilters, which this reset leaves in place.
    // Dropping only the facets would leave a filter applied with no chip to undo it.
    resetStore(store, "receivedDataOnly", ["dynamicFilters"]);
    const state = useStore(store);
    state.searchStatus = "error";
    return error;
  };

/** A failed next page leaves the list as it is, so the shopper can try again. */
const handleNextPageError =
  (store: SearchStoreName, isStale: () => boolean) =>
  <E>(error: E): E => {
    if (!isStale()) useStore(store).loadingMoreResults = false;
    return error;
  };

const handleRequestError = (
  store: SearchStoreName,
  offset: number,
  isStale: () => boolean,
) =>
  offset > 0
    ? handleNextPageError(store, isStale)
    : handleSearchError(store, isStale);

/** Where a search request goes and which campaign it is attributed to. */
export type SearchRequestOptions = {
  apiPath?: string;
  campaignId?: string | null;
};

const processVisualSearch = (
  store: SearchStoreName,
  body: VisualSearchRequest,
  token: string,
  isStale: () => boolean,
  apiPath?: string,
) => {
  const isHiResUpdate = "highResolutionImage" in body.query;
  const offset = body.offset ?? 0;

  return pipe(
    getTokenWithBody<VisualSearchRequest>(token, body),
    setBodyAndHeaders,
    TE.fromEither,
    TE.chain((request) => visualSearchSessionClient(request, apiPath)),
    TE.map((sessionResponse) => {
      if (isStale()) return sessionResponse;

      updateVisualSearchState(store, isHiResUpdate, offset)(sessionResponse);
      return sessionResponse;
    }),
    // A failed hi-res update leaves the upload's results as they are
    TE.mapLeft(
      isHiResUpdate ? identity : handleRequestError(store, offset, isStale),
    ),
  );
};

type UploadImageOptions = SearchRequestOptions & {
  imageType?: ImageType;
  searchId?: string;
};

const uploadImageFile =
  (
    store: SearchStoreName,
    token: string,
    isStale: () => boolean,
    { apiPath, campaignId, imageType = "image", searchId }: UploadImageOptions,
  ) =>
  (file: File) => {
    const state = useStore(store);
    return pipe(
      TE.fromEither(checkFileWithExtention(file)),
      TE.chainTaskK(resizeFileTo(imageType)),
      TE.chain(updateImageState(store, isStale)),
      TE.chain((resizedFile) =>
        pipe(
          TE.tryCatch(
            async () => ({
              query: {
                [imageType]: (await fileToB64(resizedFile)).split(",")[1],
              },
              objectDetection: {
                include: imageType === "image",
              },
              ...addNestedIfNotEmpty("staticFilters", {
                ...addIfNotEmpty("excluded", state.excluded),
              }),
              ...addIfDefined("requestId", searchId),
              ...addIfNotEmpty(
                "campaign",
                campaignId || state.campaignIdVisualSearch || state.campaignId,
              ),
            }),
            (error) => ({
              kind: "network error",
              inner: error,
            }),
          ),
          TE.chain((body) =>
            processVisualSearch(store, body, token, isStale, apiPath),
          ),
        ),
      ),
    );
  };

export const makeVisualSearchByUrlRequest = async (
  store: SearchStoreName,
  imageUrl: string,
  token: string,
  { apiPath, campaignId }: SearchRequestOptions = {},
) => {
  const state = useStore(store);

  const body: VisualSearchRequest = {
    query: {
      url: imageUrl,
    },
    objectDetection: {
      include: true,
    },
    ...addNestedIfNotEmpty("staticFilters", {
      ...addIfNotEmpty("excluded", state.excluded),
    }),
    ...addIfNotEmpty(
      "campaign",
      campaignId || state.campaignIdVisualSearch || state.campaignId,
    ),
  };

  return processVisualSearch(store, body, token, startSearch(store), apiPath)();
};

/** Refines the upload's results in the background. */
const startHiResUpdate = (
  store: SearchStoreName,
  token: string,
  options: UploadImageOptions,
  file: File,
  isStale: () => boolean,
) => {
  pipe(
    uploadImageFile(store, token, isStale, {
      ...options,
      imageType: "highResolutionImage",
    })(file),
    TE.mapLeft((error) =>
      console.error("Failed to upload hi-res image:", error),
    ),
  )().finally(() => {
    if (!isStale()) useStore(store).hiResPending = false;
  });
};

export const makeUploadFileRequest =
  (store: SearchStoreName, token: string, options: SearchRequestOptions = {}) =>
  async (file: File) => {
    const state = useStore(store);
    const isStale = startSearch(store);
    const isHiResStale = store === "shopTheLook" ? startUpload(store) : isStale;

    if (store !== "shopTheLook") {
      startLoading(state, 0, "image");
      Object.assign(state, {
        image: null,
        detectedObjects: [],
        textSearchQuery: null,
        visualSearchStarted: true,
        hiResPending: true,
      });
    }

    const session = await uploadImageFile(
      store,
      token,
      isStale,
      options,
    )(file)();
    const searchId = E.isRight(session) ? session.right.requestId : null;

    const shouldProcessHiRes =
      !!searchId &&
      !isHiResStale() &&
      (await pipe(
        TE.fromTask(imageFromFileTask(file)),
        TE.map((img) => shouldResize(img, "highResolutionImage")),
        TE.getOrElse(() => T.of(false)),
      )());

    // A newer search took over: the results on screen are not this photo's
    if (isHiResStale()) return session;

    if (shouldProcessHiRes)
      startHiResUpdate(
        store,
        token,
        { ...options, searchId },
        file,
        isHiResStale,
      );
    else state.hiResPending = false;

    return session;
  };

type PageOptions = {
  /** Number of results already received; set to load the page after them. */
  offset?: number;
};

export type VisualSearchOptions = SearchRequestOptions &
  PageOptions & {
    /**
     * Searching a new area: the applied filters belong to the previous result set, so they are
     * left out of this request. They stay in the store until the response reconciles them, so
     * the UI keeps showing the last selection the server confirmed.
     */
    dropAppliedFilters?: boolean;
  };

/** Each search kind runs its own campaign, so its page size is learnt anew. */
const setSearchType = (state: SearchStore, searchType: SearchType | null) => {
  if (state.searchType !== searchType) state.pageSize = 0;
  state.searchType = searchType;
};

/** A next page keeps the list on screen while it loads, so it never enters the loading status. */
const startLoading = (
  state: SearchStore,
  offset: number,
  searchType: SearchType | null,
) => {
  if (offset > 0) {
    state.loadingMoreResults = true;
    return;
  }
  // A next page or hi-res search still loading belongs to the results this search replaces
  state.loadingMoreResults = false;
  state.hiResPending = false;
  setSearchType(state, searchType);
  state.searchStatus = "loading";
};

export const makeVisualSearchRequest = async (
  store: SearchStoreName,
  searchId: string | null,
  token: string,
  {
    apiPath,
    campaignId,
    dropAppliedFilters,
    offset = 0,
  }: VisualSearchOptions = {},
) => {
  const state = useStore(store);
  if (offset === 0) state.textSearchQuery = null;
  // A new area is a new search, and a new search starts in relevance order
  if (dropAppliedFilters) state.sorting = null;
  startLoading(state, offset, "image");
  state.visualSearchStarted = true;

  let searchRectangle: Rectangle | null = null;
  let fetchDetectedObjects = false;

  if (state.searchArea) {
    if (store === "shopTheLook") {
      searchRectangle = state.searchArea;
    } else if (state.searchArea && state.imageBounds) {
      const scaled = divideOnSized(state.imageBounds)(state.searchArea);
      searchRectangle = {
        width: scaled.width,
        height: scaled.height,
        left: scaled.left,
        top: scaled.top,
      };
    }
  } else {
    searchRectangle = null;
    fetchDetectedObjects = true;
  }

  const body: VisualSearchRequest = {
    ...addIfDefined("requestId", searchId ?? state.visualSearchId),
    ...addIfNotEmpty(
      "campaign",
      campaignId || state.campaignIdVisualSearch || state.campaignId,
    ),
    ...addIfNotEmpty(
      "dynamicFilters",
      dropAppliedFilters ? [] : state.requestFilters,
    ),
    ...(offset > 0 ? { offset } : {}),
    ...addIfDefined("sorting", state.sorting),
    query: {
      ...addIfDefined("searchArea", searchRectangle),
    },
    ...addNestedIfNotEmpty("staticFilters", {
      ...addIfNotEmpty("excluded", state.excluded),
    }),
    objectDetection: {
      include: fetchDetectedObjects && offset === 0,
    },
  };
  return processVisualSearch(store, body, token, startSearch(store), apiPath)();
};

export const setTextSearchQuery = (
  store: SearchStoreName,
  query: string | null | undefined,
) => {
  const state = useStore(store);
  state.textSearchQuery = query || null;
};

/** Where a text or listing search goes and which page of which result set to load. */
export type PagedSearchOptions = PageOptions & {
  apiPath?: string;
  requestId?: string | null;
  resultsCount?: number;
};

export type ProductListingPageOptions = PagedSearchOptions & {
  dynamicFilters?: RequestDynamicFilterItem[];
  sorting?: Sorting | null;
};

export const makeTextSearchRequest = async (
  store: SearchStoreName,
  query: string,
  token: string,
  { apiPath, requestId, resultsCount, offset = 0 }: PagedSearchOptions = {},
) => {
  const state = useStore(store);
  if (offset === 0) {
    // A refresh of the search on screen leaves a draft in the field alone
    if (!requestId) state.textSearchQuery = query;
    state.searchedTextQuery = query;
  }
  startLoading(state, offset, "text");

  const body: TextSearchRequest = {
    query,
    ...addIfDefined("requestId", requestId),
    ...addIfDefined("resultsCount", resultsCount),
    ...(offset > 0 ? { offset } : {}),
    ...addIfNotEmpty("dynamicFilters", state.requestFilters),
    ...addIfDefined("sorting", state.sorting),
    ...addIfNotEmpty("campaign", state.campaignIdTextSearch),
    ...addNestedIfNotEmpty("staticFilters", {
      ...addIfNotEmpty("excluded", state.excluded),
    }),
  };

  const isStale = startSearch(store);

  return pipe(
    getTokenWithBody<TextSearchRequest>(token, body),
    setBodyAndHeaders,
    TE.fromEither,
    TE.chain((request) => textSearchSessionClient(request, apiPath)),
    TE.map((sessionResponse) => {
      if (isStale()) return sessionResponse;

      applyResultsPage(
        state,
        sessionResponse?.data?.products ?? [],
        offset,
        sessionResponse?.usageId,
      );
      if (offset > 0) return sessionResponse;

      state.textSearchId = sessionResponse.requestId;
      applyResponseFilters(
        state,
        sessionResponse?.interactions?.dynamicFilters,
      );

      state.stream = sessionResponse?.stream ?? null;
      state.searchStatus = "success";
      emitSearchSuccess(store, state, "TPS");
      return sessionResponse;
    }),
    TE.mapLeft(handleRequestError(store, offset, isStale)),
  )();
};

/** The listing request alone, for a caller that keeps the results to itself. */
export const fetchProductListingPage = (
  column: string,
  value: string,
  token: string,
  {
    apiPath,
    requestId,
    resultsCount,
    dynamicFilters,
    sorting,
    offset = 0,
  }: ProductListingPageOptions = {},
) => {
  const requestValue =
    column === "product_type" || column === "google_product_category"
      ? pipe(
          value,
          (string) => string.split(" > ").join(">"),
          encodeToBase64UTF8,
          (base64String) => base64String.split("=")[0],
        )
      : value;

  const body: ProductListingPageRequest = {
    staticFilters: {
      included: [
        {
          column,
          values: [requestValue],
        },
      ],
    },
    ...addIfDefined("resultsCount", resultsCount),
    ...addIfDefined("dynamicFilters", dynamicFilters),
    ...addIfDefined("requestId", requestId),
    ...(offset > 0 ? { offset } : {}),
    ...addIfDefined("sorting", sorting),
  };

  return pipe(
    getTokenWithBody<ProductListingPageRequest>(token, body),
    setBodyAndHeaders,
    TE.fromEither,
    TE.chainW((request) => productListingPageSessionClient(request, apiPath)),
  );
};

export const makeProductListingPageRequest = async (
  column: string,
  value: string,
  token: string,
  options: ProductListingPageOptions = {},
) => {
  const offset = options.offset ?? 0;
  const state = useStore("components");
  startLoading(state, offset, null);
  const isStale = startSearch("components");

  return await pipe(
    fetchProductListingPage(column, value, token, {
      ...options,
      sorting: state.sorting,
    }),
    TE.map((sessionResponse) => {
      if (isStale()) return sessionResponse;

      applyResultsPage(
        state,
        sessionResponse?.data?.products ?? [],
        offset,
        sessionResponse?.usageId,
      );
      if (offset > 0) return sessionResponse;

      state.productListingPageId = sessionResponse?.requestId ?? null;
      applyResponseFilters(
        state,
        sessionResponse?.interactions?.dynamicFilters,
      );
      state.searchStatus = "success";
      emitSearchSuccess("components", state, "TPS");
      return sessionResponse;
    }),
    TE.mapLeft(handleRequestError("components", offset, isStale)),
  )();
};

export const useSearchStore = (
  showInWidget: boolean,
): {
  state: SearchStore;
  onChange: OnChangeHandler<SearchStore>;
  storeName: SearchStoreName;
} =>
  showInWidget
    ? {
        state: searchState,
        onChange: onChangeWidgetState,
        storeName: "widget",
      }
    : {
        state: componentsState,
        onChange: onChangeComponentsState,
        storeName: "components",
      };

export const makeAutoSuggestRequest = async (
  store: SearchStoreName,
  query: string,
  token: string,
  apiPath?: string,
  onCompletions?: (completions: QueryCompletion[]) => void,
) => {
  const state = useStore(store);
  const body: AutoSuggestRequest = {
    query,
  };

  return pipe(
    getTokenWithBody<AutoSuggestRequest>(token, body),
    setBodyAndHeaders,
    TE.fromEither,
    TE.chain((request) => autoSuggestClient(request, apiPath)),
    TE.map((response) => {
      if (
        response.data.query.trim().toLowerCase() !==
        state.textSearchQuery?.trim().toLowerCase()
      )
        return response;

      const completions = withSafeLinks(response.data.completions ?? []);
      onCompletions?.(completions);

      const matchingCompletion = completions.find(
        (completion) =>
          completion.suggestion.trim().toLowerCase() ===
            query.trim().toLowerCase() && completion?.url,
      );

      if (matchingCompletion?.url) {
        state.redirect = { url: matchingCompletion.url, query };
      } else {
        state.redirect = null;
      }

      return response;
    }),
    TE.mapLeft((error) => error),
  )();
};

export {
  onChangeComponentsState,
  onChangeWidgetState,
  onChangeShopTheLookState,
  searchState,
  componentsState,
  shopTheLookState,
};
