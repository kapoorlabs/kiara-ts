import {
  Operator,
  createCondition,
  validateOperatorCompatibility,
  type Operator as OperatorType,
} from "@kiara/index.js";
import type { Condition, SchemaField } from "@kiara/index.js";
import type { AnyModel, FilterRow } from "./state.js";

const RANGE_SECONDARY_TYPES: ReadonlySet<string> = new Set([
  "numericRange",
  "dateRange",
  "dateTimeRange",
  "commaSeparatedNumericRanges",
  "commaSeparatedDateRanges",
  "commaSeparatedDateTimeRanges",
]);

const COLLECTION_SECONDARY_TYPES: ReadonlySet<string> = new Set([
  "commaSeparatedStrings",
  "commaSeparatedNumbers",
  "commaSeparatedDates",
  "commaSeparatedDateTimes",
]);

const EQUALITY_OPERATORS: readonly OperatorType[] = [Operator.EQUAL, Operator.NOT_EQUAL];

const COLLECTION_OPERATORS: readonly OperatorType[] = [
  Operator.CONTAINS_EITHER,
  Operator.CONTAINS_ALL,
  Operator.CONTAINS_EITHER_INCLUDING_NULL,
  Operator.NOT_CONTAINS,
  ...EQUALITY_OPERATORS,
];

const RANGE_OPERATORS: readonly OperatorType[] = [
  ...EQUALITY_OPERATORS,
  Operator.CONTAINS_EITHER,
  Operator.CONTAINS_ALL,
  Operator.CONTAINS_EITHER_INCLUDING_NULL,
  Operator.NOT_CONTAINS,
];

const TEXT_OPERATORS: readonly OperatorType[] = [
  Operator.EQUAL,
  Operator.NOT_EQUAL,
  Operator.CONTAINS_EITHER,
  Operator.CONTAINS_ALL,
];

const NUMBER_OPERATORS: readonly OperatorType[] = [
  Operator.EQUAL,
  Operator.NOT_EQUAL,
  Operator.LESS_THAN,
  Operator.LESS_THAN_EQUAL,
  Operator.GREATER_THAN,
  Operator.GREATER_THAN_EQUAL,
  Operator.BETWEEN,
];

const BOOLEAN_OPERATORS: readonly OperatorType[] = [Operator.EQUAL, Operator.NOT_EQUAL];

const OPERATOR_LABELS: Readonly<Record<OperatorType, string>> = {
  [Operator.EQUAL]: "equals",
  [Operator.NOT_EQUAL]: "not equals",
  [Operator.LESS_THAN]: "less than",
  [Operator.LESS_THAN_EQUAL]: "at most",
  [Operator.GREATER_THAN]: "greater than",
  [Operator.GREATER_THAN_EQUAL]: "at least",
  [Operator.BETWEEN]: "between",
  [Operator.CONTAINS_EITHER]: "contains any",
  [Operator.CONTAINS_ALL]: "contains all",
  [Operator.CONTAINS_EITHER_INCLUDING_NULL]: "contains any or empty",
  [Operator.NOT_CONTAINS]: "excludes",
};

/** Ordered operator candidates per field category. */
export function candidateOperators(field: SchemaField<AnyModel, string>): readonly OperatorType[] {
  if (field.secondaryType !== undefined) {
    if (RANGE_SECONDARY_TYPES.has(field.secondaryType)) return RANGE_OPERATORS;
    if (COLLECTION_SECONDARY_TYPES.has(field.secondaryType)) return COLLECTION_OPERATORS;
  }
  switch (field.kind) {
    case "number":
    case "long":
      return NUMBER_OPERATORS;
    case "boolean":
      return BOOLEAN_OPERATORS;
    default:
      return TEXT_OPERATORS;
  }
}

/** Mirrors the library's validateOperatorCompatibility so the UI never drifts from it. */
export function isOperatorAllowed(field: SchemaField<AnyModel, string>, operator: OperatorType): boolean {
  try {
    validateOperatorCompatibility(field, operator);
    return true;
  } catch {
    return false;
  }
}

/** Operators offered in the dropdown: sensible order, filtered by the library's own rules. */
export function operatorsForField(field: SchemaField<AnyModel, string>): OperatorType[] {
  return candidateOperators(field).filter((operator) => isOperatorAllowed(field, operator));
}

export function operatorLabel(operator: OperatorType): string {
  return OPERATOR_LABELS[operator];
}

export type ValueInputKind = "text" | "enum" | "number" | "between";

export function valueInputKind(
  field: SchemaField<AnyModel, string>,
  operator: OperatorType,
): ValueInputKind {
  if (operator === Operator.BETWEEN) return "between";
  if (field.kind === "enum") return "enum";
  if (field.kind === "number" || field.kind === "long") return "number";
  return "text";
}

export interface FilterRowStatus {
  readonly error: string | null;
  readonly condition: Condition<AnyModel, string> | null;
}

interface ScalarParse {
  readonly value?: unknown;
  readonly error?: string;
}

function parseScalar(field: SchemaField<AnyModel, string>, raw: string): ScalarParse {
  switch (field.kind) {
    case "number":
    case "long": {
      const parsed = Number(raw);
      if (Number.isNaN(parsed)) return { error: "Enter a number." };
      return { value: parsed };
    }
    case "boolean": {
      const lowered = raw.toLowerCase();
      if (lowered === "true") return { value: true };
      if (lowered === "false") return { value: false };
      return { error: "Enter true or false." };
    }
    case "enum": {
      const match = field.enumValues?.find((value) => value === raw);
      if (match === undefined) return { error: "Pick one of the listed values." };
      return { value: match };
    }
    default:
      return { value: raw };
  }
}

/** Validates one filter row and builds its library condition, or explains what is missing. */
export function evaluateFilterRow(
  row: FilterRow,
  field: SchemaField<AnyModel, string> | undefined,
): FilterRowStatus {
  if (row.field === null) return { error: "Select a field.", condition: null };
  if (field === undefined) return { error: `Unknown field "${row.field}".`, condition: null };
  if (row.operator === null) return { error: "Select an operator.", condition: null };
  const operator = row.operator;

  if (operator === Operator.BETWEEN) {
    const lower = Number(row.lowerText.trim());
    const upper = Number(row.upperText.trim());
    if (row.lowerText.trim().length === 0 || Number.isNaN(lower)) {
      return { error: "Enter a numeric lower bound.", condition: null };
    }
    if (row.upperText.trim().length === 0 || Number.isNaN(upper)) {
      return { error: "Enter a numeric upper bound.", condition: null };
    }
    try {
      return {
        error: null,
        condition: createCondition<AnyModel, string>({
          field: row.field,
          operator: Operator.BETWEEN,
          lowerValue: lower,
          upperValue: upper,
        }),
      };
    } catch {
      return { error: "Invalid range.", condition: null };
    }
  }

  const raw = row.valueText.trim();
  if (raw.length === 0) {
    return { error: field.kind === "enum" ? "Pick a value." : "Enter a value.", condition: null };
  }
  const parts = raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
  if (parts.length === 0) return { error: "Enter a value.", condition: null };

  const values: unknown[] = [];
  for (const part of parts) {
    const parsed = parseScalar(field, part);
    if (parsed.error !== undefined) return { error: parsed.error, condition: null };
    values.push(parsed.value);
  }
  try {
    return {
      error: null,
      condition: createCondition<AnyModel, string>({
        field: row.field,
        operator,
        values,
      }),
    };
  } catch {
    return { error: "Invalid condition.", condition: null };
  }
}

export interface BuiltFilters {
  readonly conditions: Condition<AnyModel, string>[];
  readonly invalidRowIds: ReadonlySet<string>;
}

/** Builds the AND-combined condition list; rows that are not fully valid are skipped. */
export function buildConditions(
  filters: readonly FilterRow[],
  fieldByName: ReadonlyMap<string, SchemaField<AnyModel, string>>,
): BuiltFilters {
  const conditions: Condition<AnyModel, string>[] = [];
  const invalidRowIds = new Set<string>();
  for (const row of filters) {
    if (row.field === null || row.operator === null) {
      invalidRowIds.add(row.id);
      continue;
    }
    const status = evaluateFilterRow(row, fieldByName.get(row.field));
    if (status.condition === null) {
      invalidRowIds.add(row.id);
      continue;
    }
    conditions.push(status.condition);
  }
  return { conditions, invalidRowIds };
}