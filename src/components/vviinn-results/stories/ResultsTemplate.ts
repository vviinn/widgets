export const ResultsTemplate = (args) => {
  const {
    token,
    apiPath,
    searchId,
    imageResolutionWidth,
    showMultipleImages,
    currencySign,
    locale,
    numberLocale,
    productDetailsRedirect,
    productDetailsNewTab,
    resultsCount,
    filterColumn,
    filterValue,
    textSearchQuery,
    addToBasketShow,
    oneClickDiscoveryMode,
    addPriceContainer,
    loadMore,
    pricePrefix,
    campaignIdTextSearch,
    campaignIdVisualSearch,
    oneClickDiscoveryCampaigns,
    cssUrl,
    resultsPageUrl,
    resultsPageParams,
  } = args;

  const filterAttributes =
    filterColumn && filterValue
      ? `filter-column="${filterColumn}" filter-value="${filterValue}"`
      : "";

  const searchQueryAttribute = textSearchQuery
    ? `text-search-query="${textSearchQuery}"`
    : "";

  return `
  <div class="search-page-wrapper">
  <div class="search-page-wrapper-aside">
    <vviinn-extended-filters locale="${args.locale}" mode="preview"></vviinn-extended-filters>
  </div>
  <div class="search-page-wrapper-result">
    <div class="search-page-wrapper-result-filters">
      <vviinn-extended-filters locale="${args.locale}"></vviinn-extended-filters>
      ${
        args.selectedFiltersShow
          ? ""
          : `<vviinn-selected-filters locale="${args.locale}"></vviinn-selected-filters>`
      }
    </div>

    <vviinn-results
    token="${token}"
    api-path="${apiPath}"
    search-id="${searchId}"
    image-resolution-width="${imageResolutionWidth}"
    show-multiple-images="${showMultipleImages}"
    currency-sign="${currencySign}"
    locale="${locale}"
    number-locale="${numberLocale}"
    price-prefix="${pricePrefix}"
    product-details-redirect="${productDetailsRedirect}"
    product-details-new-tab="${productDetailsNewTab}"
    ${searchQueryAttribute}
    ${filterAttributes}
    results-count="${resultsCount}"
    add-to-basket-show="${addToBasketShow}"
    one-click-discovery-mode="${oneClickDiscoveryMode}"
    add-price-container="${addPriceContainer}"
    load-more="${loadMore}"
    sorting-show="${args.sortingShow}"
    selected-filters-show="${args.selectedFiltersShow}"
    favorite-show="${args.favoriteShow}"
    one-click-discovery-campaigns="${oneClickDiscoveryCampaigns}"
    campaign-id-text-search="${campaignIdTextSearch}"
    campaign-id-visual-search="${campaignIdVisualSearch}"
    css-url="${cssUrl}"
    results-page-url="${resultsPageUrl}"
    results-page-params="${resultsPageParams}"
  ></vviinn-results>
  </div>
</div>`;
};
