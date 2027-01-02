import {
  Component,
  Host,
  h,
  Prop,
  Element,
  Event,
  EventEmitter,
  forceUpdate,
  Listen,
  State,
  Watch,
} from "@stencil/core";
import * as E from "fp-ts/Either";
import { pipe } from "fp-ts/lib/function";
import {
  AddToBasketEvent,
  FilterEvent,
  ResultLoadEvent,
  ResultViewEvent,
  Widget,
} from "vviinn-tracking-client-ts";
import { version } from "../../../package.json";
import {
  fetchProductListingPage,
  makeProductListingPageRequest,
  makeVisualSearchRequest,
  makeTextSearchRequest,
  PagedSearchOptions,
  ProductListingPageOptions,
  setTextSearchQuery,
  SearchStore,
  SearchStoreName,
  resetResultEvents,
  resetStore,
  useSearchStore,
  VisualSearchOptions,
} from "../../store/search.store";
import { trackEvent } from "../../store/store";
import { isTrackingEnabled } from "../../store/tracking";
import {
  BasicEventData,
  ImageUploadEventData,
  Locale,
  Recommendation,
} from "../../components";
import { ErrorType } from "../vviinn-error";
import { campaignTypeNames } from "../../campaign/Campaign";
import { TextSearchResponse } from "../../interfaces";
import { isSearchSettled } from "../../store/helpers/isSearchSettled";
import {
  isLastTextSearch,
  isTextSearchLoading,
} from "../../store/helpers/lastTextSearch";
import {
  ChangedFiltersEvent,
  DynamicFilterInternalData,
  FavoriteEvent,
  ProductCardEvent,
  ProductCardEventData,
  ProductEvent,
  ProductEventType,
  ResultEventType,
  TextSearchEvent,
  TextSearchEventData,
  TriggerSourceEvent,
  TriggerSourceEventData,
  SortingChangedEventData,
} from "../../recommendation/events";
import {
  createFilterEvent,
  createProductEventByType,
  createResultEventByType,
  createAddToBasketEvent,
  createAddToWishlistEvent,
} from "../../tracking";
import { trackTextSearch } from "../../tracking/searchTracking";
import { getUiSessionId } from "../../tracking/session";
import { initializeLocale } from "../../locale";
import {
  productCardSlotNames,
  slotChangeListener,
  vprIconSlotName,
} from "../customized-slots";
import { getCustomLabels } from "../../recommendation";
import {
  parseResultsPageParams,
  parseResultsPageParamNames,
  isOnResultsPage,
} from "../../helpers/url/resultsPageUrl";
import {
  productCardParts,
  productCardsGridPart,
  showMoreButtonPart,
  listCardParts,
  contentCardParts,
  sortingParts,
  resultsToolbarPart,
  selectedFiltersParts,
} from "../../cssParts";
import {
  findSlotElements,
  getSlotNames,
  addEventListenersWithSignal,
  focusFirstInShadow,
} from "../../dom";
import {
  LoadMoreMode,
  OneClickDiscoveryMode,
  oneClickDiscoveryModes,
} from "../../widget/types";
import {
  NEXT_PAGE_SWAP_TIMEOUT,
  RESULTS_WIDGET_IMAGE_RESOLUTION_WIDTH,
  SCROLL_TO_DISCOVERY_DELAY,
} from "../../widget/constants";
import {
  addIfNotEmpty,
  mostFrequent,
} from "../../utils/collections/collectionsUtils";
import { RESULTS_CALCULATED_COLUMNS_CSS_VAR } from "../vviinn-carousel/constants";
import { renderExternalCSS } from "../../utils/cssUrl/cssUrlHelper";
import { openProductLink } from "../../helpers/navigation/openProductLink";
import { NextPageSkeletons, ShowMoreButton } from "./render-helpers";

export type ReplaceSlotsContentInParent = (
  childrenElement?: HTMLElement,
) => void;

/**
 * @part products - Products container.
 * @part product-card - Product Card itself.
 * @part image-container - Product Card's image container.
 * @part content-container - Product Card's content container.
 * @part basket-button-container - Product Card's basket button container.
 * @part brand - Brand inside Product Card.
 * @part product-type - Product Type inside Product Card.
 * @part currency - Currency related to price.
 * @part deeplink - Anchor element around product title. Rendered only if "deeplink" property is filled.
 * @part image - Product Card image.
 * @part image-link - Anchor element around product image. Rendered only if "deeplink" property is filled.
 * @part image-picture - Picture element for image.
 * @part image-placeholder - Placeholder shown when no image is available.
 * @part price-amount-regular - Numeric part of the price.
 * @part price-amount-sale - Numeric part of the price.
 * @part price-amount-outdated - Numeric part of the price.
 * @part price-amount-base-sale - Numeric part of the base price.
 * @part price-amount-base-outdated - Numeric part of the base price.
 * @part price-amount-base-regular - Numeric part of the base price.
 * @part price-outdated - Block for outdated price. Rendered when the product contains the sale price.
 * @part price-regular - Block for a price if no sale price is presented.
 * @part price-sale - Block for sale price. Rendered only if the sale price is presented.
 * @part price-prefix - Block rendered before each price element (for ex. "from").
 * @part title - Title inside Product Card.
 * @part basket-button - Add to Basket button.
 * @part basket-button-container - Product Card's basket button container.
 * @part favorite-button - Favorite button.
 * @part product-card-actions - Product Card actions wrapper.
 * @part product-card-actions-top - Product Card top actions wrapper.
 * @part energy-label-container - Energy label container.
 * @part energy-label-icon - Icon with an energy class.
 * @part energy-label-product-type - Product type.
 * @part energy-label-data-sheet-link - Data sheet link.
 * @part product-images-pagination - Container for product images pagination dots (mobile only).
 * @part product-images-pagination-bullet - Individual pagination dot.
 * @part product-images-pagination-bullet-active - Active pagination dot.
 *
 * @part custom-label-0 - Custom label with index 0.
 * @part custom-label-1 - Custom label with index 1.
 * @part custom-label-2 - Custom label with index 2.
 * @part custom-label-3 - Custom label with index 3.
 * @part custom-label-4 - Custom label with index 4.
 *
 * @part list-card - List card container (for entity-type="list").
 * @part list-card-content-container - List card's content container.
 * @part list-label - List card's label (e.g., "Category").
 * @part list-title - List card's title.
 * @part list-card-image-container - List card's image container.
 * @part list-card-image - List card's image element.
 * @part list-card-image-picture - List card's image picture element.
 *
 * @part content-card - Content card container (for entity-type="content").
 * @part content-card-content-container - Content card's content container.
 * @part content-label - Content card's label.
 * @part content-title - Content card's title.
 * @part content-link - Content card's link.
 * @part content-card-image - Content card's image element.
 * @part content-card-image-container - Content card's image container.
 * @part content-card-image-picture - Content card's image picture element.
 *
 * @part show-more-button - Button that loads the next results. Rendered only if `load-more` is `button`.
 * @part results-toolbar - Row above the results that holds the sorting and the selected filters. Rendered only if `sorting-show` or `selected-filters-show` is set.
 * @part sorting-chip - Chip that opens the sorting options and, once one is picked, names it.
 * @part sorting-chip-label - Name of the picked sorting option inside the chip.
 * @part sorting-options - List of the sorting options.
 * @part sorting-option - Button of a sorting option.
 * @part selected-filters-list - List of selected filters.
 * @part filters-sub-row - Row of the sub filters.
 * @part filters-option-button - Button of the sub filter.
 * @part filters-option-image - Image of the sub filter.
 * @part filters-option-color-dot - Color Dot of the sub filter.
 * @part filters-option-text - Text of the sub filter.
 * @part filters-option-icon-wrapper - Icon Wrapper of the sub filter.
 *
 * @slot vviinn-results-vpr-icon - One-Click Discovery icon, hidden when `one-click-discovery-mode` is `unset`.
 * @slot vviinn-show-more-button-text - Text of the button that loads the next results. Rendered only if `load-more` is `button`.
 * @slot vviinn-favorite-icon - Icon of Favorite button.
 * @slot vviinn-favorite-icon-pressed - Icon of pressed Favorite button.
 * @slot vviinn-basket-button-text - Text of Add to Basket button.
 * @slot vviinn-basket-button-icon - Icon of Add to Basket button.
 * @slot vviinn-basket-button-text-pressed - Text of pressed Add to Basket button.
 * @slot vviinn-basket-button-icon-pressed - Icon of pressed Add to Basket button.
 * @slot vviinn-custom-label-0 - Custom label with index 0.
 * @slot vviinn-custom-label-1 - Custom label with index 1.
 * @slot vviinn-custom-label-2 - Custom label with index 2.
 * @slot vviinn-custom-label-3 - Custom label with index 3.
 * @slot vviinn-custom-label-4 - Custom label with index 4.
 * @slot vviinn-image-placeholder-icon - Icon or content for the image placeholder.
 */
@Component({
  tag: "vviinn-results",
  styleUrl: "vviinn-results.css",
  shadow: true,
})
export class VviinnResults {
  @Element() el: HTMLElement;

  /** Recommended product renders on the page */
  @Event() vviinnProductLoad: EventEmitter<ProductCardEventData>;
  /** Recommended product appears in the viewport */
  @Event() vviinnProductView: EventEmitter<ProductCardEventData>;
  /** Click on the product's link */
  @Event() vviinnProductClick: EventEmitter<ProductCardEventData>;
  /** The search result renders on the page */
  @Event() vviinnResultLoad: EventEmitter<BasicEventData>;
  /** The search result appears in the viewport */
  @Event() vviinnResultView: EventEmitter<BasicEventData>;

  /** Cropper state should be resetted */
  /** @internal */
  @Event() vviinnCropperResetState: EventEmitter<TriggerSourceEventData>;

  /** Triggered when a text search request fails */
  @Event() vviinnNoResult: EventEmitter<BasicEventData>;

  /** Vviinn customer's token (required) */
  @Prop() token: string;
  /** The currency sign is displayed after the price */
  @Prop() currencySign?: string;
  /** Locale for text localization */
  @Prop() locale?: Locale;
  /** Locale for number formatting. Falls back to locale */
  @Prop() numberLocale?: string;
  /** Campaign ID used for Text Search */
  @Prop() campaignIdTextSearch: string = "";
  /** Campaign ID used for Visual Search */
  @Prop() campaignIdVisualSearch: string = "";
  /** Prefix is displayed before the price */
  @Prop() pricePrefix?: string;
  /** Search ID for results request */
  @Prop() searchId?: string;
  /** URL of the results page. When set, the component parses URL parameters (query, searchId) on load. */
  @Prop() resultsPageUrl?: string;
  /** Custom URL param names parsed from results page URL. Default: "query=query&searchId=searchId". */
  @Prop() resultsPageParams?: string;
  /** uiSessionId from vps-widget */
  /** @internal */
  @Prop({ mutable: true }) uiSessionId?: string;
  /** Resolution width of an image in the product card */
  @Prop() imageResolutionWidth?: number = RESULTS_WIDGET_IMAGE_RESOLUTION_WIDTH;
  /** Show multiple images: swiper on mobile, hover on desktop in product cards */
  @Prop() showMultipleImages: boolean = false;
  /** Toggle for opening product link in new tab or not */
  @Prop() productDetailsNewTab?: boolean = false;
  /** Toggle for redirection to PDP on product's click */
  @Prop() productDetailsRedirect?: boolean = true;
  /** Show or hide Add to Basket buttons */
  @Prop() addToBasketShow: boolean = false;
  /** Show or hide Favorite button */
  @Prop() favoriteShow: boolean = false;
  /** Query to perform a text search. It is recommended to use the search-query prop for vviinn-text-search instead, when using the Search Bar on the same page. */
  @Prop() textSearchQuery?: string;
  /** Column for performing Product Listing Page request */
  @Prop() filterColumn?: string = "product_type";
  /** Value for performing Product Listing Page request */
  @Prop() filterValue?: string;
  /** Number of results displayed for text search and product listing page (less or equal to the value, set in the campaign) */
  @Prop() resultsCount?: number;
  /** Wrap the Product Card's price values in the container. */
  @Prop() addPriceContainer?: boolean = false;
  /**
   * Load the next results: `button` shows a button below the results.
   * @since 2.230.0
   */
  @Prop() loadMore: LoadMoreMode = "none";
  /**
   * Show a chip that sorts the results by price or name.
   * @since 2.232.0
   */
  @Prop() sortingShow: boolean = false;
  /**
   * Show the selected filters in the row above the results, next to the sorting chip.
   * @since 2.232.0
   */
  @Prop() selectedFiltersShow: boolean = false;

  /** One-Click Discovery Mode */
  @Prop() oneClickDiscoveryMode?: OneClickDiscoveryMode = "append-grid";
  /** Comma-separated list of campaign IDs */
  @Prop() oneClickDiscoveryCampaigns: string = "";
  /** URL to external CSS file for custom styling */
  @Prop() cssUrl: string | null = null;
  /** API endpoint URL (optional, defaults to production) */
  @Prop() apiPath?: string;

  /** True when we use vviinn-results inside the widget */
  /** @internal */
  @Prop() showInWidget?: boolean = false;
  /** Element Id, passed from vps-button */
  /** @internal */
  @Prop() buttonElementId?: string;
  /** Element Id, passed from vps-widget */
  /** @internal */
  @Prop({ mutable: true }) widgetElementId?: string;
  /** @internal */
  @Prop() showAspectRatioError?: boolean;
  /** @internal */
  @Prop() resetWidgetState?: () => void;
  /** @internal */
  @Prop() replaceSlotsContentInWidget?: ReplaceSlotsContentInParent;
  /** @internal */
  @Prop() replaceSlotsContentInButton?: ReplaceSlotsContentInParent;
  /** @internal */
  @Prop() parentSlots?: HTMLSlotElement[] = [];
  /** Works for product-listing-page request */
  /** @internal */
  @Prop() useInnerState?: boolean = false;
  /** @internal */
  @Prop() scrollableModalBody?: HTMLElement;
  /** False while the widget is closed: its results stay mounted, but nobody sees them */
  /** @internal */
  @Prop() resultsVisible: boolean = true;

  @State() slotsReplaced: boolean;
  @State() oneClickDiscoveryAppendIndex: number;

  /** Skeletons stay from the start of a page load until its cards are ready to take their place. */
  @State() showNextPageSkeletons: boolean = false;

  @State() oneClickDiscoverySelectedIndex: number;
  @State() innerResults: Recommendation[] = [];

  private passedSlotNames?: string[] = [];
  private slots?: HTMLSlotElement[] = [];
  private state?: SearchStore;
  private storeName?: SearchStoreName;
  private disposeStoreListener?: () => void;
  private resizeObserver: ResizeObserver = new ResizeObserver(() => {
    this.calculateColumns();
    this.calculateCardHeight();
  });

  private updateCampaignIds = () => {
    this.state.campaignIdTextSearch = this.campaignIdTextSearch;
    this.state.campaignIdVisualSearch = this.campaignIdVisualSearch;
  };

  private calculateColumns = () => {
    const container = this.el.shadowRoot?.querySelector(".products");
    if (!container) return 0;

    const cards = Array.from(container.querySelectorAll("vviinn-product-card"));
    if (cards.length === 0) return 0;

    const firstRowTop = cards[0].offsetTop;

    const columns = cards.filter(
      (card) => card.offsetTop === firstRowTop,
    ).length;

    this.el.style.setProperty(
      RESULTS_CALCULATED_COLUMNS_CSS_VAR,
      columns.toString(),
    );
  };

  private calculateCardHeight = () => {
    const firstCard = this.el.shadowRoot.querySelector("vviinn-product-card");
    if (firstCard) {
      const height = firstCard.getBoundingClientRect().height;
      this.el.style.setProperty(
        "--product-card-calculated-height",
        `${height}px`,
      );
    }
  };

  /** @internal */
  @Event({ bubbles: true, composed: true })
  globalSlotsChanged: EventEmitter<any>;

  /** Selected filters should be resetted */
  /** @internal */
  @Event() vviinnSelectedFiltersReset: EventEmitter<TriggerSourceEventData>;

  private getResults() {
    return (this.useInnerState ? this.innerResults : this.state.results) ?? [];
  }

  /** The usage ID of the response that brought the product; without a product, of the results on screen. */
  private getUsageId(productId?: Recommendation["productId"]) {
    if (this.useInnerState) return this.innerUsageId;
    return productId
      ? this.state.productUsageIds[productId]
      : this.state.usageId;
  }

  // The inner-state listing isn't in the store, so the searches counted there don't concern its cards
  private getResultsVersion() {
    return this.useInnerState ? undefined : this.state.resultsVersion;
  }

  private replaceSlotsContent() {
    this.globalSlotsChanged.emit({
      slots: this.slots,
      element: this.el,
    });
  }

  private isSlotPassedToComponent = (name: string) =>
    this.passedSlotNames.includes(name);

  private renderProductCardSlots = () => {
    return productCardSlotNames
      .filter(this.isSlotPassedToComponent)
      .map((name) => (
        <span slot={name}>
          <slot name={name} />
        </span>
      ));
  };

  private renderVprIconSlot = () =>
    this.isSlotPassedToComponent(vprIconSlotName) ? (
      <slot name={vprIconSlotName} />
    ) : null;

  private resetDiscoveryAppendIndexes = () => {
    this.oneClickDiscoveryAppendIndex = undefined;
    this.oneClickDiscoverySelectedIndex = undefined;
  };

  private eventAbortController?: AbortController;

  /** Set when the Show more button had focus, so focus moves to the first new card. */
  private focusNewCardAfterLoad = false;

  /** Set by a Show more click until the page scrolls to the skeletons. */
  private revealPending = false;

  /** Index where the page loaded by Show more starts. */
  private nextPageIndex?: number;

  /** The most common card height on screen: a card stretches to its row, and the next page of the same search tends to fill its rows alike; the last row alone can be short and skew it. */
  private nextPageSkeletonHeight?: number;

  /** Set when the page has arrived and its cards still have to get ready behind the skeletons. */
  private nextPageArrived = false;

  /** Counts next page loads, so a swap that ends late leaves a newer load's skeletons alone. */
  private nextPageLoad = 0;

  /** Counts inner-state listing loads, so a late answer leaves newer filters' results alone. */
  private innerListingLoad = 0;

  /** The usage ID of the inner-state listing's response, which comes as a single page. */
  private innerUsageId: string | null = null;

  private getCampaignType = () =>
    this.state.searchType === "text" ? "TPS" : "VPS";

  private isTextSearch = () => this.state.searchType === "text";

  // Cards of an appended one-click discovery bubble up here too; their vviinn-vpr-widget tracks them.
  // Their events keep bubbling, since merchants may listen for them on the document.
  private isOwnCard = ({ campaignTypeId }: ProductCardEventData) =>
    campaignTypeId === "VPS" || campaignTypeId === "TPS";

  private createTrackingEventBody(detail: ProductCardEventData) {
    const { productRank, productId, campaignTypeId, clickEvent, ...rest } =
      detail;
    return {
      session_id: this.uiSessionId,
      rank: productRank,
      product: productId,
      ...addIfNotEmpty("usageId", this.getUsageId(productId)),
      ...rest,
    };
  }

  async componentWillLoad() {
    slotChangeListener(this, this.el);
    this.slots = findSlotElements(this.el);
    this.passedSlotNames = getSlotNames([...this.parentSlots, ...this.slots]);

    if (!this.showInWidget) {
      await initializeLocale(this.locale);
    }
  }

  componentDidRender() {
    this.swapInNextPage();
    this.revealNextPage();
    this.restoreFocusAfterLoad();

    this.replaceSlotsContentInButton
      ? this.replaceSlotsContentInButton(this.el)
      : this.showInWidget
        ? this.replaceSlotsContentInWidget(this.el)
        : this.replaceSlotsContent();
  }

  componentDidLoad() {
    this.resizeObserver.observe(this.el);
    this.calculateColumns();
    this.calculateCardHeight();
  }

  private skipStateChanges = (isTriggeredByVpsWidget: boolean) =>
    this.showInWidget !== isTriggeredByVpsWidget;

  private async getTextSearchResults({
    query: queryToUse = this.state.textSearchQuery,
    requestId,
    offset = 0,
  }: Pick<PagedSearchOptions, "requestId" | "offset"> & {
    query?: string;
  } = {}) {
    if (!queryToUse) return;

    if (offset === 0 && !requestId?.length) {
      resetStore(this.storeName, "appStateOnly");
      this.updateCampaignIds();

      this.vviinnCropperResetState.emit({
        isTriggeredByVpsWidget: this.showInWidget,
      });
      this.vviinnSelectedFiltersReset.emit({
        isTriggeredByVpsWidget: this.showInWidget,
      });
    }

    return pipe(
      await makeTextSearchRequest(this.storeName, queryToUse, this.token, {
        apiPath: this.apiPath,
        requestId,
        resultsCount: this.resultsCount,
        offset,
      }),
      E.fold(
        () => {
          this.emitNoResult("TPS", offset);
          return null;
        },
        (response) => response,
      ),
    );
  }

  /** An empty or failed next page is not a search without results. */
  private emitNoResult(customTrigger: "TPS" | "VPS", offset: number) {
    if (offset === 0)
      this.vviinnNoResult.emit(this.getBasicEventData(customTrigger));
  }

  private async getResultsByCategory({
    dynamicFilters,
    offset = 0,
  }: Pick<ProductListingPageOptions, "dynamicFilters" | "offset"> = {}) {
    if (!this.isProductListingPage()) return;

    const options: ProductListingPageOptions = {
      apiPath: this.apiPath,
      requestId: offset > 0 ? this.state.productListingPageId : undefined,
      resultsCount: this.resultsCount,
      dynamicFilters,
      offset,
    };
    const load = ++this.innerListingLoad;
    // An inner-state listing keeps its results to itself, out of the shared store
    const request = this.useInnerState
      ? fetchProductListingPage(
          this.filterColumn,
          this.filterValue,
          this.token,
          options,
        )()
      : makeProductListingPageRequest(
          this.filterColumn,
          this.filterValue,
          this.token,
          options,
        );

    pipe(
      await request,
      E.fold(
        () => this.emitNoResult("TPS", offset),
        (response: TextSearchResponse) => {
          if (this.useInnerState && load === this.innerListingLoad) {
            this.innerUsageId = response.usageId ?? null;
            this.innerResults = response.data.products;
          }
        },
      ),
    );
  }

  private isProductListingPage() {
    return !!this.filterColumn && !!this.filterValue && !this.showInWidget;
  }

  private getProductCards() {
    return this.el.shadowRoot.querySelectorAll<HTMLVviinnProductCardElement>(
      "#vviinn-results-products > vviinn-product-card:not(.next-page-skeleton)",
    );
  }

  /** New cards take a few frames to hydrate; their skeletons hold the place until then. */
  private swapInNextPage() {
    if (!this.nextPageArrived) return;
    this.nextPageArrived = false;
    const load = this.nextPageLoad;

    const newCards = Array.from(this.getProductCards()).slice(
      this.nextPageIndex,
    );
    const cardsReady = Promise.all(
      newCards.map((card) => card.componentOnReady()),
    );
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise((resolve) => {
      timer = setTimeout(resolve, NEXT_PAGE_SWAP_TIMEOUT);
    });

    Promise.race([cardsReady, timeout]).then(() => {
      clearTimeout(timer);
      if (load === this.nextPageLoad) this.showNextPageSkeletons = false;
    });
  }

  /** Scrolls just enough to show the first row of the page being loaded. */
  private revealNextPage() {
    if (!this.revealPending || !this.showNextPageSkeletons) return;
    this.revealPending = false;

    const skeleton =
      this.el.shadowRoot.querySelector<HTMLVviinnProductCardElement>(
        ".next-page-skeleton",
      );
    skeleton?.componentOnReady().then(() => {
      const target = skeleton.isConnected
        ? skeleton
        : this.getProductCards()[this.nextPageIndex];
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      target?.scrollIntoView({
        block: "nearest",
        behavior: reduceMotion ? "auto" : "smooth",
      });
    });
  }

  /** The Show more button disappears while the page loads, so its focus moves to the first new card; with none, back to the button or, at the end of the list, to the last card. */
  private restoreFocusAfterLoad() {
    if (!this.focusNewCardAfterLoad || this.showNextPageSkeletons) return;
    this.focusNewCardAfterLoad = false;
    // Focus left with the button; anywhere else, the shopper put it there
    if (document.activeElement && document.activeElement !== document.body)
      return;

    const cards = this.getProductCards();
    const newCard = cards[this.nextPageIndex];
    const button =
      this.el.shadowRoot.querySelector<HTMLElement>(".show-more button");

    if (!newCard && button) {
      button.focus();
      return;
    }

    const card = newCard ?? cards[cards.length - 1];
    card?.componentOnReady().then(() => focusFirstInShadow(card));
  }

  private loadMoreResults = () => {
    if (this.state.loadingMoreResults) return;
    this.revealPending = true;
    this.focusNewCardAfterLoad =
      !!this.el.shadowRoot.activeElement?.closest(".show-more");

    this.loadCurrentSearchPage(this.state.resultsOffset);
  };

  /** Loads a page of the search on screen — the next one for Show more, the first one for new filters; the search need not be the one this instance's props set up. */
  private loadCurrentSearchPage(offset: number) {
    if (this.isTextSearch()) {
      this.getTextSearchResults({
        // The field may hold a query never sent
        query: this.state.searchedTextQuery,
        requestId: this.state.textSearchId,
        offset,
      });
    } else if (
      this.state.searchType === "image" ||
      !this.isProductListingPage()
    ) {
      this.getVisualSearchResults({ offset });
    } else {
      this.getResultsByCategory({
        dynamicFilters: this.state.requestFilters,
        offset,
      });
    }
  }

  private async getVisualSearchResults({
    searchId,
    offset = 0,
  }: Pick<VisualSearchOptions, "offset"> & { searchId?: string } = {}) {
    return pipe(
      await makeVisualSearchRequest(
        this.storeName,
        searchId ?? this.state.visualSearchId,
        this.token,
        { apiPath: this.apiPath, offset },
      ),
      E.fold(
        () => {
          this.emitNoResult("VPS", offset);
          return null;
        },
        (response) => response,
      ),
    );
  }

  private textSearchStartedHandler = async ({ detail }: TextSearchEvent) => {
    const { isTriggeredByVpsWidget } = detail;
    if (this.skipStateChanges(isTriggeredByVpsWidget)) return;

    if (!detail.query) return;

    setTextSearchQuery(this.storeName, detail.query);

    // The widget reports its own searches
    if (!this.showInWidget) this.trackStartedTextSearch(detail);

    this.getTextSearchResults();
  };

  private trackStartedTextSearch({
    query,
    isInitialQuery,
  }: TextSearchEventData) {
    if (isInitialQuery) this.trackInitialTextSearch(query);
    // A page that writes a submitted search back to text-search-query starts it before the search bar's event arrives
    else if (!isTextSearchLoading(this.state, query)) this.trackTextSearch();
  }

  private trackTextSearch() {
    trackTextSearch({
      sessionId: this.uiSessionId,
      token: this.token,
      apiPath: this.apiPath,
      basicEventData: this.getBasicEventData("TPS"),
    });
  }

  /**
   * The page's query can reach the results from the URL, text-search-query and the search bar, in any order.
   * The last text search counts once, also when a single-page app shows it again on another route, while the results stay on the page.
   */
  private trackInitialTextSearch(query: string) {
    if (isLastTextSearch(this.state, query)) return;
    this.trackTextSearch();
  }

  private filtersChangedHandler = async ({ detail }: ChangedFiltersEvent) => {
    const { filters, isTriggeredByVpsWidget } = detail;
    if (this.skipStateChanges(isTriggeredByVpsWidget)) return;

    if (this.useInnerState && this.isProductListingPage()) {
      this.getResultsByCategory({ dynamicFilters: filters });
      return;
    }
    this.state.requestFilters = filters;
    this.loadCurrentSearchPage(0);
  };

  /** An inner-state listing has no sorting of its own, so a pick elsewhere on the page leaves it alone. */
  private sortingChangedHandler = ({
    detail,
  }: CustomEvent<SortingChangedEventData>) => {
    if (this.skipStateChanges(detail.isTriggeredByVpsWidget)) return;
    if (this.useInnerState) return;
    this.state.sorting = detail.sorting;
    resetResultEvents(this.storeName);
    this.loadCurrentSearchPage(0);
  };

  private filterTriggeredHandler = ({
    detail,
  }: CustomEvent<DynamicFilterInternalData>) => {
    if (this.skipStateChanges(detail.isTriggeredByVpsWidget)) return;
    const { action, kind, customTrigger } = detail;
    const { campaignTypeId, ...rest } = this.getBasicEventData(customTrigger);

    if (action === "select" || action === "deselect" || action === "reset")
      resetResultEvents(this.storeName);

    if (customTrigger === "TPS") return;

    const eventBody = {
      session_id: this.uiSessionId,
      ...addIfNotEmpty("usageId", this.getUsageId()),
      typ: "filter_event",
      action,
      kind,
      ...rest,
    };

    const filterEvent: FilterEvent = createFilterEvent(this.getCampaignType())(
      eventBody,
    );

    trackEvent(filterEvent, this.token, this.apiPath);
  };

  private imageUploadStartedHandler = ({
    detail,
  }: CustomEvent<ImageUploadEventData>) => {
    if (this.skipStateChanges(detail.isTriggeredByVpsWidget)) return;

    this.vviinnSelectedFiltersReset.emit({
      isTriggeredByVpsWidget: this.showInWidget,
    });
    resetStore(this.storeName, "appStateOnly");
    this.updateCampaignIds();
  };

  private oneClickDiscoveryAppendClosedHandler = ({
    detail,
  }: TriggerSourceEvent) => {
    if (this.skipStateChanges(detail.isTriggeredByVpsWidget)) return;
    this.resetDiscoveryAppendIndexes();
  };

  connectedCallback() {
    const { state, storeName, onChange } = useSearchStore(this.showInWidget);
    this.state = state;
    this.storeName = storeName;

    const disposeSearchStatusListener = onChange(
      "searchStatus",
      (searchStatus) => {
        if (searchStatus !== "loading") return;
        this.resetDiscoveryAppendIndexes();
        this.focusNewCardAfterLoad = false;
        this.revealPending = false;
        this.nextPageIndex = undefined;
        this.nextPageArrived = false;
        this.showNextPageSkeletons = false;
      },
    );

    const disposeLoadingMoreListener = onChange(
      "loadingMoreResults",
      (loadingMoreResults) => {
        if (this.useInnerState) return;
        if (loadingMoreResults) {
          this.nextPageSkeletonHeight = mostFrequent(
            Array.from(this.getProductCards(), (card) =>
              Math.round(card.getBoundingClientRect().height),
            ),
          );
          this.nextPageIndex = this.getResults().length;
          this.nextPageLoad++;
          this.showNextPageSkeletons = true;
          return;
        }
        this.nextPageArrived = true;
        forceUpdate(this);
      },
    );

    this.disposeStoreListener = () => {
      disposeSearchStatusListener();
      disposeLoadingMoreListener();
    };

    if (this.el.id) this.widgetElementId = this.el.id;

    if (!this.uiSessionId) {
      this.uiSessionId = getUiSessionId(storeName);
    }

    this.eventAbortController = new AbortController();
    const { signal } = this.eventAbortController;

    addEventListenersWithSignal(
      document,
      [
        ["vviinnImageUploadStarted", this.imageUploadStartedHandler],
        ["vviinnTextSearchStarted", this.textSearchStartedHandler],
        ["vviinnFiltersChanged", this.filtersChangedHandler],
        ["vviinnFilterTriggered", this.filterTriggeredHandler],
        ["vviinnSortingChanged", this.sortingChangedHandler],
        [
          "vviinnOneClickDiscoveryAppendClosed",
          this.oneClickDiscoveryAppendClosedHandler,
        ],
      ],
      signal,
    );

    const urlParams =
      this.resultsPageUrl && isOnResultsPage(this.resultsPageUrl)
        ? parseResultsPageParams(
            window.location.search,
            parseResultsPageParamNames(this.resultsPageParams),
          )
        : {};
    const effectiveSearchId = this.searchId || urlParams.searchId;
    const effectiveTextSearchQuery = this.textSearchQuery || urlParams.query;

    if (effectiveSearchId)
      this.getVisualSearchResults({ searchId: effectiveSearchId });

    this.getResultsByCategory();

    if (effectiveTextSearchQuery && !this.state.textSearchQuery) {
      setTextSearchQuery(this.storeName, effectiveTextSearchQuery);
    }
    if (!this.showInWidget && this.state.textSearchQuery) {
      this.trackInitialTextSearch(this.state.textSearchQuery);
    }
    !this.showInWidget && this.getTextSearchResults();
  }

  disconnectedCallback() {
    resetStore(this.storeName, "all");
    this.eventAbortController?.abort();
    this.disposeStoreListener?.();
    this.resizeObserver.disconnect();
  }

  @Watch("textSearchQuery")
  watchTextSearchQuery(newQuery: string) {
    if (this.showInWidget) return;
    // A page that writes a submitted search back to the prop repeats a search already sent.
    // Clearing the prop runs no search, so the same query set again repeats the last one too
    const isNewSearch = newQuery && !isLastTextSearch(this.state, newQuery);
    setTextSearchQuery(this.storeName, newQuery);
    isNewSearch && this.trackTextSearch();
    this.getTextSearchResults();
  }

  @Watch("searchId")
  watchSearchId(newId: string) {
    if (this.showInWidget) return;
    if (!newId) return;
    // Another search, so it starts in relevance order
    this.state.sorting = null;
    this.getVisualSearchResults({ searchId: newId });
  }

  /** The cards of a closed widget stay mounted: the page hears no more of them than tracking does. */
  private holdBackHiddenCard(event: ProductCardEvent) {
    if (!this.resultsVisible) event.stopPropagation();
    return !this.resultsVisible;
  }

  @Listen("vviinnProductLoad")
  trackProductLoad(event: ProductCardEvent) {
    const { detail } = event;
    if (!this.isOwnCard(detail) || this.holdBackHiddenCard(event)) return;
    const productLoadEvent = this.getProductTrackEvent(detail, "load");
    trackEvent(productLoadEvent, this.token, this.apiPath);
  }

  @Listen("vviinnProductView")
  trackProductView(event: ProductCardEvent) {
    const { detail } = event;
    if (!this.isOwnCard(detail) || this.holdBackHiddenCard(event)) return;

    // A card of the results a loading search replaces doesn't count as a view of the new results.
    if (!this.state.resultViewed && this.state.resultLoaded) {
      this.vviinnResultView.emit(this.getBasicEventData());
      this.trackResultEvent("view");
      this.state.resultViewed = true;
    }

    const productViewEvent = this.getProductTrackEvent(detail, "view");
    trackEvent(productViewEvent, this.token, this.apiPath);
  }

  @Listen("vviinnProductClick")
  async trackProductClick({ detail }: ProductCardEvent) {
    if (!this.isOwnCard(detail)) return;

    const { productId, clickEvent } = detail;
    const productClickEvent = this.getProductTrackEvent(detail, "click");

    const product = this.findProductById(productId);
    if (!product || !product.deeplink) return;

    await trackEvent(productClickEvent, this.token, this.apiPath).finally(
      () => {
        openProductLink(
          product.deeplink,
          clickEvent,
          this.productDetailsRedirect,
          this.productDetailsNewTab,
        );
      },
    );
  }

  @Listen("vviinnAuxClick")
  async trackAuxClick({ detail }: ProductCardEvent) {
    if (!this.isOwnCard(detail)) return;

    const { productId } = detail;
    const productClickEvent = this.getProductTrackEvent(detail, "click");

    const product = this.findProductById(productId);
    if (!product || !product.deeplink) return;

    await trackEvent(productClickEvent, this.token, this.apiPath);
  }

  @Listen("vviinnAddToBasket")
  trackAddToBasket({ detail }: ProductCardEvent) {
    if (!this.isOwnCard(detail)) return;

    delete detail.discount;

    const eventBody = this.createTrackingEventBody(detail);
    const addToBasketEvent: AddToBasketEvent = createAddToBasketEvent(
      this.getCampaignType(),
    )(eventBody);

    trackEvent(addToBasketEvent, this.token, this.apiPath);
  }

  @Listen("vviinnAddToFavorite")
  trackAddToFavorite({ detail }: FavoriteEvent) {
    const { action, ...product } = detail;
    if (!this.isOwnCard(product) || action === "remove") return;

    const eventBody = this.createTrackingEventBody(product);
    const addToWishlistEvent: ProductEvent = createAddToWishlistEvent(
      this.getCampaignType(),
    )(eventBody);

    trackEvent(addToWishlistEvent, this.token, this.apiPath);
  }

  private trackResultEvent(type: ResultEventType) {
    const { campaignTypeId, ...rest } = this.getBasicEventData();

    const resultEvent: ResultViewEvent | ResultLoadEvent =
      createResultEventByType(
        type,
        campaignTypeId as Widget,
      )({
        session_id: this.uiSessionId,
        ...addIfNotEmpty("usageId", this.getUsageId()),
        ...rest,
      });

    trackEvent(resultEvent, this.token, this.apiPath);
  }

  private findProductById(
    id: Recommendation["productId"],
  ): Recommendation | undefined {
    return this.getResults().find((r) => r.productId === id);
  }

  private getProductTrackEvent(
    detail: ProductCardEventData,
    eventType: ProductEventType,
  ): ProductEvent | null {
    if (!isTrackingEnabled()) return null;

    const eventBody = this.createTrackingEventBody(detail);

    const productEvent: ProductEvent = createProductEventByType(
      eventType,
      detail.campaignTypeId === "VCS" ? "VPC" : detail.campaignTypeId,
    )(eventBody);

    return productEvent;
  }

  private getBasicEventData = (customTrigger?: Widget): BasicEventData => {
    const textSearchCriteria = this.isTextSearch() || customTrigger === "TPS";
    const activeCampaign = textSearchCriteria ? "TPS" : "VPS";
    return {
      campaignTypeId: activeCampaign,
      campaignTypeName: campaignTypeNames[activeCampaign],
      widgetVersion: version,
      widget: activeCampaign,
      ...addIfNotEmpty("widgetId", this.widgetElementId),
    };
  };

  private getCurrentErrorType(): ErrorType | null {
    const resultsLength = this.getResults().length;

    if (this.showAspectRatioError) return "wrong-aspect-ratio";
    if (this.state.searchStatus === "error") return "server-error";
    if (resultsLength === 0 && this.state.searchStatus === "success")
      return "empty-results";

    return null;
  }

  private renderResults() {
    const widgetData = this.getBasicEventData();

    // The previous results stay on screen while a new search loads; its load is counted on arrival.
    // The inner-state listing backs demos only, so its load isn't held for the new listing
    const isAwaitingNewResults =
      !this.useInnerState && this.state.searchStatus === "loading";
    if (
      this.resultsVisible &&
      !this.state.resultLoaded &&
      !isAwaitingNewResults
    ) {
      this.vviinnResultLoad.emit(this.getBasicEventData());
      this.trackResultEvent("load");
      this.state.resultLoaded = true;
    }

    const shouldShowOneClickDiscoveryButton =
      oneClickDiscoveryModes.includes(this.oneClickDiscoveryMode) &&
      this.oneClickDiscoveryMode !== "unset";

    const isOneClickDiscoveryAppendMode =
      this.oneClickDiscoveryMode === "append-grid" ||
      this.oneClickDiscoveryMode === "append-slider";

    const oneClickDiscoveryHandler = (index: number) => {
      if (!isOneClickDiscoveryAppendMode) return;

      const containerComputerStyle = window.getComputedStyle(
        this.el.shadowRoot.getElementById("vviinn-results-products"),
      );
      const nCols = containerComputerStyle
        .getPropertyValue("grid-template-columns")
        .replace(" 0px", "")
        .split(" ").length;

      this.oneClickDiscoveryAppendIndex =
        index + (nCols - ((index % nCols) + 1));

      this.oneClickDiscoverySelectedIndex = index;

      const scrollToDiscovery = () => {
        const appendedContainer = this.el.shadowRoot.getElementById(
          "one-click-discovery-append",
        );

        const isMobile = window.matchMedia("(max-width: 768px)").matches;
        const scrollableElement = isMobile ? this.scrollableModalBody : this.el;
        const scrollableContainer = this.showInWidget
          ? scrollableElement
          : window;

        const targetTop = appendedContainer.offsetTop;

        scrollableContainer.scrollTo({
          top: targetTop,
          behavior: "smooth",
        });
      };

      setTimeout(scrollToDiscovery, SCROLL_TO_DISCOVERY_DELAY);
    };

    const isNextPage = (index: number) =>
      index >= (this.nextPageIndex ?? Infinity);
    // A loaded page hydrates out of the layout while its skeletons hold its place
    const isPending = (index: number) =>
      isNextPage(index) && this.showNextPageSkeletons;

    return this.getResults().map((p, i) => (
      <vviinn-product-card
        pricePrefix={this.pricePrefix}
        currencySign={this.currencySign}
        locale={this.locale}
        numberLocale={this.numberLocale}
        key={p.productId}
        index={i}
        resultsVersion={this.getResultsVersion()}
        productTitle={p.title}
        productId={p.productId}
        product={p}
        productType={p.productType}
        entityType={p.entityType}
        brand={p.brand}
        deeplink={p.deeplink}
        price={p.price.actual}
        salePrice={p.price.sale}
        basePrice={p.basePrice?.actual}
        baseSalePrice={p.basePrice?.sale}
        responsive={true}
        imageWidth={this.imageResolutionWidth}
        imageResolutionWidth={this.imageResolutionWidth}
        image={p.image?.thumbnail ?? p.image?.original}
        images={p.images}
        showMultipleImages={this.showMultipleImages}
        energyCertifications={p.energyCertifications}
        part="product-card"
        campaignTypeId={widgetData.campaignTypeId}
        widgetElementId={this.widgetElementId}
        buttonElementId={this.buttonElementId}
        widgetVersion={version}
        customLabels={getCustomLabels(p)}
        addToBasketShow={this.addToBasketShow}
        favoriteShow={this.favoriteShow}
        addPriceContainer={this.addPriceContainer}
        isResultsWidget={true}
        class={{
          "next-page": isNextPage(i),
          "next-page-pending": isPending(i),
        }}
        style={{
          order: i.toString(),
        }}
        showFooterArrow={this.oneClickDiscoverySelectedIndex === i}
      >
        {shouldShowOneClickDiscoveryButton && (
          <div
            slot="vviinn-product-card-actions"
            class="vviinn-results-product-card-actions"
          >
            <vviinn-vpr-button
              token={this.token}
              locale={this.locale}
              currencySign={this.currencySign}
              numberLocale={this.numberLocale}
              apiPath={this.apiPath}
              productId={p.productId}
              addStyle={false}
              isStandalone={false}
              sidebarTitle=""
              appendSidebarToId={
                isOneClickDiscoveryAppendMode
                  ? "one-click-discovery-append"
                  : undefined
              }
              appendSidebarToElement={
                isOneClickDiscoveryAppendMode
                  ? this.el.shadowRoot.getElementById(
                      "one-click-discovery-append",
                    )
                  : undefined
              }
              oneClickDiscoveryMode={this.oneClickDiscoveryMode}
              addToBasketShow={this.addToBasketShow}
              favoriteShow={this.favoriteShow}
              campaigns={this.oneClickDiscoveryCampaigns}
              cssUrl={this.cssUrl}
              imageResolutionWidth={this.imageResolutionWidth}
              showMultipleImages={this.showMultipleImages}
              showInWidget={this.showInWidget}
              uiSessionId={this.uiSessionId}
              onVviinnVprButtonActivated={() => oneClickDiscoveryHandler(i)}
            >
              {this.renderProductCardSlots()}
              {this.renderVprIconSlot()}
            </vviinn-vpr-button>
          </div>
        )}
      </vviinn-product-card>
    ));
  }

  /** Outside the widget the selected filters stay mounted with no results, so they catch the first query's chip and a filter that leaves nothing can still be removed. */
  private shouldShowToolbar(resultsLength: number) {
    if (
      !(this.sortingShow || this.selectedFiltersShow) ||
      this.useInnerState ||
      this.showAspectRatioError
    )
      return false;
    return (
      resultsLength > 0 || (!this.showInWidget && this.selectedFiltersShow)
    );
  }

  private renderToolbar() {
    return (
      <div class="results-toolbar" part={resultsToolbarPart}>
        {this.sortingShow && (
          <vviinn-sorting
            locale={this.locale}
            showInWidget={this.showInWidget}
            exportparts={sortingParts}
          />
        )}
        {this.selectedFiltersShow && (
          <vviinn-selected-filters
            class={{ "in-scrolling-row": this.showInWidget }}
            locale={this.locale}
            currencySign={this.currencySign}
            showInWidget={this.showInWidget}
            exportparts={selectedFiltersParts}
          />
        )}
      </div>
    );
  }

  private shouldShowMoreButton() {
    return (
      this.loadMore === "button" &&
      !this.useInnerState &&
      !this.showAspectRatioError &&
      isSearchSettled(this.state) &&
      this.state.hasMoreResults &&
      !this.showNextPageSkeletons
    );
  }

  render() {
    const resultsLength = this.getResults().length;
    const showToolbar = this.shouldShowToolbar(resultsLength);
    // An open discovery panel can sit past the last card, at the end of its row
    const showMoreOrder =
      Math.max(resultsLength, this.oneClickDiscoveryAppendIndex ?? 0) + 1;
    return (
      <Host
        id="results-block"
        class={{
          "show-in-widget": this.showInWidget,
          "matching-discovery": this.oneClickDiscoveryMode === "append-slider",
        }}
        exportparts={`${productCardParts}, ${listCardParts}, ${contentCardParts}, ${productCardsGridPart}, ${showMoreButtonPart}, ${resultsToolbarPart}, ${sortingParts}, ${selectedFiltersParts}`}
      >
        {renderExternalCSS(this.cssUrl)}

        {!this.showInWidget && showToolbar && this.renderToolbar()}

        <div class="nothing-found">
          {this.getCurrentErrorType() && (
            <vviinn-error
              errorType={this.getCurrentErrorType()}
              handler={this.resetWidgetState}
              hasBackground={this.showInWidget}
              searchType={this.state.searchType}
            />
          )}
        </div>

        <div
          class={{
            hidden: this.showAspectRatioError || resultsLength === 0,
            products: true,
          }}
          part={productCardsGridPart}
          id="vviinn-results-products"
          aria-busy={this.showNextPageSkeletons ? "true" : undefined}
        >
          {this.showInWidget && showToolbar && this.renderToolbar()}
          {resultsLength > 0 && this.renderResults()}
          <div
            id="one-click-discovery-append"
            style={{
              order: (
                this.oneClickDiscoveryAppendIndex ?? resultsLength
              ).toString(),
            }}
          ></div>
          {this.showNextPageSkeletons && (
            <NextPageSkeletons
              count={this.state.pageSize}
              firstOrder={this.nextPageIndex}
              height={this.nextPageSkeletonHeight}
            />
          )}
          {this.shouldShowMoreButton() && (
            <ShowMoreButton
              order={showMoreOrder}
              onClick={this.loadMoreResults}
            />
          )}
        </div>
      </Host>
    );
  }
}
