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
import { SORTING_OPTIONS, SortingOption } from "./options";

/** A chip that opens the list of orders; once one is picked, the chip names it and clears it. */
@Component({
  tag: "vviinn-sorting",
  styleUrl: "vviinn-sorting.css",
  shadow: true,
})
export class VviinnSorting {
  @Element() el: HTMLElement;

  /** The order on screen; null is relevance. */
  @Prop() sorting: Sorting | null = null;

  @State() open = false;

  /** The shopper picked an order; null is relevance. */
  @Event({ bubbles: false, composed: false })
  vviinnSortingChange: EventEmitter<Sorting | null>;

  private toggleButton?: HTMLButtonElement;
  /** Listens for clicks outside only while the list is open. */
  private outsideClickController?: AbortController;

  /** Relevance has no sorting, so it is never the active option: the chip stays plain. */
  private get activeOption(): SortingOption | undefined {
    return SORTING_OPTIONS.find(
      ({ sorting }) => sorting && isSameSorting(sorting, this.sorting),
    );
  }

  private toggle = () => {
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
    this.close(true);
    this.vviinnSortingChange.emit(sorting);
  };

  private handleDocumentClick = (event: MouseEvent) => {
    if (!event.composedPath().includes(this.el)) this.close(false);
  };

  private handleKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") this.close(true);
  };

  disconnectedCallback() {
    this.close(false);
  }

  render() {
    const active = this.activeOption;
    const activeLabel = active && i18next.t(`sorting.${active.labelKey}`);

    return (
      <Host onKeyDown={this.handleKeyDown}>
        <div class={{ chip: true, active: !!active }} part="sorting-chip">
          <button
            type="button"
            class="toggle"
            ref={(el) => (this.toggleButton = el)}
            aria-haspopup="true"
            aria-expanded={this.open ? "true" : "false"}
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
                    isSameSorting(sorting, this.sorting) ? "true" : undefined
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
