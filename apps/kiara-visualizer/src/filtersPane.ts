import { select, type Selection } from "d3-selection";
import type { SchemaField } from "@kiara/index.js";
import type { Operator as OperatorType } from "@kiara/index.js";
import { getState, setState, makeFilterRow, type AnyModel } from "./state.js";
import {
  evaluateFilterRow,
  operatorsForField,
  operatorLabel,
  valueInputKind,
} from "./filterModel.js";

const KIND_GROUP_ORDER: readonly string[] = ["enum", "text", "number", "long", "boolean"];
const KIND_LABELS: Readonly<Record<string, string>> = {
  enum: "Enum",
  text: "Text",
  number: "Number",
  long: "Long",
  boolean: "Boolean",
};

export interface FiltersPane {
  renderFromState(): void;
  setSearchError(message: string | null): void;
}

export interface FiltersPaneCallbacks {
  /** Called (debounced for typing) whenever filters change and the canvas should refresh. */
  onFiltersChange(): void;
}

/**
 * Collapsible right-hand pane: schema-driven filter conditions
 * (attribute → operator → value) plus the prune/highlight toggle.
 */
export function createFiltersPane(
  container: HTMLElement,
  callbacks: FiltersPaneCallbacks,
): FiltersPane {
  container.classList.add("kdv-filters-pane");

  const header = select(container).append("div").attr("class", "kdv-pane-header");
  const paneTitle = header.append("h2").text("Filters");
  const collapseButton = header
    .append("button")
    .attr("class", "kdv-icon-button")
    .attr("aria-label", "Collapse filters")
    .attr("aria-expanded", "true")
    .attr("title", "Collapse filters")
    .text("›");

  const body = select(container).append("div").attr("class", "kdv-pane-body");
  const searchError = body
    .append("p")
    .attr("class", "kdv-field-error")
    .style("display", "none")
    .attr("role", "alert");

  const cardsHost = body.append("div").style("display", "flex").style("flex-direction", "column").style("gap", "10px");

  const addButton = body
    .append("button")
    .attr("class", "kdv-button")
    .attr("aria-label", "Add condition")
    .text("+ Add condition");

  const footer = select(container).append("div").attr("class", "kdv-pane-footer");
  const toggleRow = footer.append("label").attr("class", "kdv-toggle-row");
  const toggleInput = toggleRow
    .append("input")
    .attr("type", "checkbox");
  toggleRow.append("span").text("Show full trie (highlight matches)");
  footer
    .append("p")
    .style("margin", "0")
    .style("font-size", "12px")
    .style("color", "var(--kdv-muted-fg)")
    .text(
      "When unchecked the trie is pruned to branches containing matching rows. "
      + "When checked the full trie stays visible and matches are highlighted.",
    );

  let debounceTimer: ReturnType<typeof setTimeout> | undefined;
  let collapsed = false;

  const debouncedNotify = (): void => {
    if (debounceTimer !== undefined) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      callbacks.onFiltersChange();
    }, 200);
  };

  const notify = (): void => {
    callbacks.onFiltersChange();
  };

  collapseButton.on("click", () => {
    collapsed = !collapsed;
    container.classList.toggle("collapsed", collapsed);
    collapseButton
      .text(collapsed ? "‹" : "›")
      .attr("aria-label", collapsed ? "Expand filters" : "Collapse filters")
      .attr("aria-expanded", String(!collapsed));
    paneTitle.style("display", collapsed ? "none" : "block");
  });

  addButton.on("click", () => {
    const filters = [...getState().filters, makeFilterRow()];
    setState({ filters });
    renderFromState();
    notify();
  });

  toggleInput.on("change", () => {
    setState({ showFullTrie: toggleInput.property("checked") as boolean });
    notify();
  });

  function schemaFields(): readonly SchemaField<AnyModel, string>[] {
    const data = getState().data;
    return data === null ? [] : data.schema.fields;
  }

  function fieldChoices(): readonly SchemaField<AnyModel, string>[] {
    return schemaFields().filter((field) => field.ignoreIndex !== true);
  }

  function addFieldOptions(selectSelection: Selection<HTMLSelectElement, unknown, null, undefined>): void {
    const groups = selectSelection
      .selectAll<HTMLOptGroupElement, string>("optgroup")
      .data(KIND_GROUP_ORDER, (d) => d);
    const enteredGroups = groups.enter().append("optgroup").attr("label", (d) => KIND_LABELS[d] ?? d);
    const mergedGroups = enteredGroups.merge(groups);

    const options = mergedGroups
      .selectAll<HTMLOptionElement, SchemaField<AnyModel, string>>("option")
      .data(
        (kind) => fieldChoices().filter((field) => field.kind === kind),
        (field) => field.name,
      );
    options.enter()
      .append("option")
      .attr("value", (field) => field.name)
      .text((field) => field.name)
      .merge(options);
    options.exit().remove();
    groups.exit().remove();
  }

  function renderCard(rowId: string): Selection<HTMLDivElement, unknown, null, undefined> {
    const card = cardsHost
      .append("div")
      .attr("class", "kdv-filter-card")
      .attr("data-filter-id", rowId);

    const top = card.append("div").attr("class", "kdv-filter-top");
    const fieldSelect = top
      .append("select")
      .attr("class", "kdv-select")
      .attr("aria-label", "Filter attribute");
    fieldSelect.append("option").attr("value", "").text("Attribute…");
    addFieldOptions(fieldSelect);

    top.append("button")
      .attr("class", "kdv-filter-remove")
      .attr("aria-label", "Remove condition")
      .attr("title", "Remove condition")
      .text("×")
      .on("click", () => {
        setState({ filters: getState().filters.filter((row) => row.id !== rowId) });
        renderFromState();
        notify();
      });

    const operatorSelect = card
      .append("select")
      .attr("class", "kdv-select")
      .attr("aria-label", "Operator");
    operatorSelect.append("option").attr("value", "").text("Operator…");

    const valueRow = card.append("div").attr("class", "kdv-filter-value-row");
    const errorText = card.append("p").attr("class", "kdv-field-error").style("display", "none");

    const fieldByName = new Map(schemaFields().map((field) => [field.name, field]));
    const row = getState().filters.find((entry) => entry.id === rowId);

    if (row === undefined) return card;

    fieldSelect.property("value", row.field ?? "");
    operatorSelect.property("value", row.operator === null ? "" : String(row.operator));

    const field = row.field === null ? undefined : fieldByName.get(row.field);
    if (field !== undefined) {
      for (const operator of operatorsForField(field)) {
        operatorSelect
          .append("option")
          .attr("value", String(operator))
          .text(operatorLabel(operator));
      }
      operatorSelect.property("value", row.operator === null ? "" : String(row.operator));
      renderValueInputs(valueRow, row, field, () => {
        refreshRowValidity(row, fieldByName, errorText, card);
      });
    }

    fieldSelect.on("change", () => {
      const nextField = fieldSelect.property("value") as string;
      row.field = nextField.length === 0 ? null : nextField;
      row.operator = null;
      row.valueText = "";
      row.lowerText = "";
      row.upperText = "";
      renderFromState();
      notify();
    });

    operatorSelect.on("change", () => {
      const raw = operatorSelect.property("value") as string;
      row.operator = raw.length === 0 ? null : (raw as OperatorType);
      renderFromState();
      notify();
    });

    refreshRowValidity(row, fieldByName, errorText, card);
    return card;
  }

  function renderValueInputs(
    valueRow: Selection<HTMLDivElement, unknown, null, undefined>,
    row: NonNullable<ReturnType<typeof getState>["filters"][number]>,
    field: SchemaField<AnyModel, string>,
    updateValidity: () => void,
  ): void {
    const kind = row.operator === null ? "text" : valueInputKind(field, row.operator);
    if (kind === "between") {
      const lower = valueRow
        .append("input")
        .attr("class", "kdv-input")
        .attr("type", "text")
        .attr("inputmode", "decimal")
        .attr("placeholder", "Lower bound")
        .attr("aria-label", "Lower bound");
      const upper = valueRow
        .append("input")
        .attr("class", "kdv-input")
        .attr("type", "text")
        .attr("inputmode", "decimal")
        .attr("placeholder", "Upper bound")
        .attr("aria-label", "Upper bound");
      lower.property("value", row.lowerText);
      upper.property("value", row.upperText);
      lower.on("input", () => {
        row.lowerText = lower.property("value") as string;
        updateValidity();
        debouncedNotify();
      });
      upper.on("input", () => {
        row.upperText = upper.property("value") as string;
        updateValidity();
        debouncedNotify();
      });
      return;
    }
    if (kind === "enum") {
      const enumSelect = valueRow
        .append("select")
        .attr("class", "kdv-select")
        .attr("aria-label", "Value");
      enumSelect.append("option").attr("value", "").text("Pick a value…");
      for (const value of field.enumValues ?? []) {
        enumSelect.append("option").attr("value", value).text(value);
      }
      enumSelect.property("value", row.valueText);
      enumSelect.on("change", () => {
        row.valueText = enumSelect.property("value") as string;
        updateValidity();
        notify();
      });
      return;
    }
    const input = valueRow
      .append("input")
      .attr("class", "kdv-input")
      .attr("type", "text")
      .attr("autocapitalize", "off")
      .attr("autocorrect", "off")
      .attr("spellcheck", "false")
      .attr("inputmode", kind === "number" ? "decimal" : "text")
      .attr("placeholder", kind === "number" ? "Number (comma-separate for any-of)" : "Value (comma-separate for any-of)")
      .attr("aria-label", "Value");
    input.property("value", row.valueText);
    input.on("input", () => {
      row.valueText = input.property("value") as string;
      updateValidity();
      debouncedNotify();
    });
  }

  function refreshRowValidity(
    row: { id: string; field: string | null },
    fieldByName: ReadonlyMap<string, SchemaField<AnyModel, string>>,
    errorText: Selection<HTMLParagraphElement, unknown, null, undefined>,
    card: Selection<HTMLDivElement, unknown, null, undefined>,
  ): void {
    const field = row.field === null ? undefined : fieldByName.get(row.field);
    const status = evaluateFilterRow(
      row as Parameters<typeof evaluateFilterRow>[0],
      field,
    );
    if (status.error !== null) {
      errorText.style("display", "block").text(status.error);
      card.classed("invalid", true);
    } else {
      errorText.style("display", "none").text("");
      card.classed("invalid", false);
    }
  }

  function renderFromState(): void {
    cardsHost.selectAll("*").remove();
    searchError.style("display", "none").text("");
    for (const row of getState().filters) {
      const card = renderCard(row.id);
      const fieldByName = new Map(schemaFields().map((field) => [field.name, field]));
      const errorText = card.select<HTMLParagraphElement>("p.kdv-field-error");
      refreshRowValidity(row, fieldByName, errorText, card);
    }
    toggleInput.property("checked", getState().showFullTrie);
  }

  function setSearchError(message: string | null): void {
    if (message === null) {
      searchError.style("display", "none").text("");
      return;
    }
    searchError.style("display", "block").text(message);
  }

  return {
    renderFromState,
    setSearchError,
  };
}