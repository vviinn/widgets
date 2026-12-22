import {
  Component,
  Element,
  Event,
  EventEmitter,
  Host,
  Prop,
  State,
  h,
} from "@stencil/core";
import i18next from "i18next";
import type { Sorting } from "../../interfaces";
import { FilterIconClose, SortIcon } from "../vviinn-icons";
import { addEventListenersWithSignal } from "../../dom";
import { isSameSorting } from "../../store/helpers/isSameSorting";
import { isSearchSettled } from "../../store/helpers/isSearchSettled";
import { SearchStore, useSearchStore } from "../../store/search.store";
import { Locale, initializeLocale } from "../../locale";
import { SortingChangedEventData } from "../../recommendation/events";
import { SORTING_OPTIONS, SortingOption } from "./options";

/**
 * @part sorting-chip - Chip that opens the sorting options and, once one is picked, names it.
 * @part sorting-chip-label - Name of the picked sorting option inside the chip.
 * @part sorting-options - List of the sorting options.
 * @part sorting-option - Button of a sorting option.
 */
@Component({
  tag: "vviinn-sorting",
  styleUrl: "vviinn-sorting.css",
  shadow: true,
})
export class VviinnSorting {
  @Element() el: HTMLElement;

  /**
   * Locale for text localization
   * @since 2.232.0
   */
  @Prop() locale?: Locale;

  /** @internal */
  @Prop() showInWidget: boolean = false;

  @State() open = false;

  /**
   * The shopper picked another order for the results; `sorting` is null for relevance.
   * @since 2.232.0
   */
  @Event() vviinnSortingChanged: EventEmitter<SortingChangedEventData>;

  private state?: SearchStore;
  private disposeStoreListener?: () => void;
  private toggleButton?: HTMLButtonElement;
  /** Listens for clicks outside only while the list is open. */
  private outsideClickController?: AbortController;

  /** Relevance has no sorting, so it is never the active option: the chip stays plain. */
  private get activeOption(): SortingOption | undefined {
    return SORTING_OPTIONS.find(
      ({ sorting }) => sorting && isSameSorting(sorting, this.state.sorting),
    );
  }

  private get disabled() {
    return !isSearchSettled(this.state);
  }

  private toggle = () => {
    if (this.disabled) return;
    if (this.open) {
      this.close(false);
      return;
    }
    this.open = true;
    this.outsideClickController = new AbortController();
    addEventListenersWithSignal(
      document,
      [["click", this.handleDocumentClick]],
      this.outsideClickController.signal,
    );
  };

  /** Focus returns to the chip: the option or the clear button it was on goes away. */
  private close(returnFocus: boolean) {
    this.outsideClickController?.abort();
    this.open = false;
    if (returnFocus) this.toggleButton?.focus();
  }

  private pick = (sorting: Sorting | null) => {
    if (this.disabled) return;
    this.close(true);
    if (isSameSorting(sorting, this.state.sorting)) return;
    this.vviinnSortingChanged.emit({
      sorting,
      isTriggeredByVpsWidget: this.showInWidget,
    });
  };

  private handleDocumentClick = (event: MouseEvent) => {
    if (!event.composedPath().includes(this.el)) this.close(false);
  };

  /** Escape closes only the list: the widget's modal listens on the document, and its native dialog closes on the key's default action. */
  private handleKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || !this.open) return;
    event.preventDefault();
    event.stopPropagation();
    this.close(true);
  };

  connectedCallback() {
    const { state, onChange } = useSearchStore(this.showInWidget);
    this.state = state;
    const closeOnceDisabled = () => this.disabled && this.close(false);
    const disposers = [
      onChange("searchStatus", closeOnceDisabled),
      onChange("hiResPending", closeOnceDisabled),
    ];
    this.disposeStoreListener = () => disposers.forEach((dispose) => dispose());
  }

  async componentWillLoad() {
    await initializeLocale(this.locale);
  }

  disconnectedCallback() {
    this.close(false);
    this.disposeStoreListener?.();
  }

  render() {
    if (!this.state.results.length) return <Host />;

    const active = this.activeOption;
    const activeLabel = active && i18next.t(`sorting.${active.labelKey}`);

    return (
      <Host class={{ open: this.open }} onKeyDown={this.handleKeyDown}>
        <div class={{ chip: true, active: !!active }} part="sorting-chip">
          <button
            type="button"
            class="toggle"
            ref={(el) => (this.toggleButton = el)}
            aria-haspopup="true"
            aria-expanded={this.open ? "true" : "false"}
            aria-disabled={this.disabled ? "true" : undefined}
            aria-label={
              activeLabel
                ? i18next.t("a11y.sortResultsActive", { label: activeLabel })
                : i18next.t("a11y.sortResults")
            }
            onClick={this.toggle}
          >
            <SortIcon />
            {activeLabel && (
              <span class="label" part="sorting-chip-label">
                {activeLabel}
              </span>
            )}
          </button>
          {active && (
            <button
              type="button"
              class="clear"
              aria-label={i18next.t("a11y.resetSorting")}
              aria-disabled={this.disabled ? "true" : undefined}
              onClick={() => this.pick(null)}
            >
              <FilterIconClose />
            </button>
          )}
        </div>

        {this.open && (
          <ul class="options" part="sorting-options">
            {SORTING_OPTIONS.map(({ labelKey, sorting }) => (
              <li key={labelKey}>
                <button
                  type="button"
                  class="option"
                  part="sorting-option"
                  aria-current={
                    isSameSorting(sorting, this.state.sorting)
                      ? "true"
                      : undefined
                  }
                  onClick={() => this.pick(sorting)}
                >
                  {i18next.t(`sorting.${labelKey}`)}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Host>
    );
  }
}
