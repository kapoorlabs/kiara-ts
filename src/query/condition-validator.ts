import { QueryValidationError } from "../errors.js";
import { normalizeDateTimeToEpochSecond, normalizeDateToEpochDay } from "../normalization/date.js";
import { normalizeJavaLongKey, normalizeNativeNumber } from "../normalization/numeric.js";
import {
  parseDateRangeValue,
  parseDateTimeRangeValue,
  parseNumericRangeValue,
} from "../normalization/range.js";
import type { CompiledSchema, SchemaField } from "../schema/types.js";
import { normalizeConditionValue } from "../store/index-builder.js";
import {
  NormalizationProfile,
  type AnyModel,
  type NormalizationProfile as NormalizationProfileType,
} from "../store/types.js";
import { validateConditions, type Condition } from "./condition.js";
import {
  isCollectionSecondaryType,
  isRangeSecondaryType,
  validateOperatorCompatibility,
} from "./operator-compatibility.js";
import { Operator } from "./operator.js";

export interface OrderedCondition<T extends object> {
  readonly condition: Condition<T>;
  readonly order: number;
}

/** Casts a schema field to the untyped shape the shared normalization helpers accept. */
function untypedField<T extends object>(
  field: SchemaField<T>,
): SchemaField<AnyModel, string> {
  return field as unknown as SchemaField<AnyModel, string>;
}

/**
 * Resolves every condition against the schema and returns them in search order.
 * Shared with search execution so validation and execution report identical errors.
 */
export function resolveConditionFields<T extends object>(
  schema: CompiledSchema<T>,
  conditions: readonly Condition<T>[],
): OrderedCondition<T>[] {
  const fieldOrder = new Map(schema.fields.map((field, index) => [field.name, index]));
  const ordered: OrderedCondition<T>[] = [];
  for (const condition of conditions) {
    const schemaField = schema.fieldMap.get(condition.field);
    if (!schemaField) {
      throw new QueryValidationError(`Unknown field "${condition.field}" in condition.`,
        "QUERY_INVALID_CONDITION", { field: condition.field });
    }
    if (schemaField.ignoreIndex) {
      throw new QueryValidationError(
        `Field "${condition.field}" is marked ignoreIndex and cannot be used in search conditions.`,
        "QUERY_INVALID_CONDITION", { field: condition.field, operator: condition.operator },
      );
    }
    const order = fieldOrder.get(condition.field);
    if (order === undefined) {
      throw new QueryValidationError(`Unknown field "${condition.field}" in condition.`,
        "QUERY_INVALID_CONDITION", { field: condition.field });
    }
    ordered.push({ condition, order });
  }
  return ordered.sort((left, right) => left.order - right.order);
}

export function rangePoint(
  field: SchemaField<AnyModel, string>,
  value: unknown,
  profile: NormalizationProfileType,
): { prefix: string; point: number | bigint } {
  if (typeof value === "number" || typeof value === "bigint") return { prefix: "", point: value };
  if (typeof value !== "string") {
    throw new QueryValidationError(
      `Range query value for field "${field.name}" must be string/number/bigint.`,
      "QUERY_INVALID_CONDITION", { field: field.name, valueType: typeof value },
    );
  }
  const date = field.secondaryType === "dateRange" || field.secondaryType === "commaSeparatedDateRanges";
  const dateTime = field.secondaryType === "dateTimeRange" || field.secondaryType === "commaSeparatedDateTimeRanges";
  if (value.includes("->")) {
    if (date) return { prefix: "", point: parseDateRangeValue(value, field.format).lower };
    if (dateTime) return { prefix: "", point: parseDateTimeRangeValue(value, field.format).lower };
    const parsed = parseNumericRangeValue(value, profile, field.numericStartPos ?? 0);
    return { prefix: parsed.prefix, point: parsed.lower };
  }
  if (date) return { prefix: "", point: normalizeDateToEpochDay(value, field.format) };
  if (dateTime) return { prefix: "", point: normalizeDateTimeToEpochSecond(value, field.format) };
  const start = Math.max(0, field.numericStartPos ?? 0);
  const point = profile === NormalizationProfile.JAVA
    ? normalizeJavaLongKey(start ? value.slice(start) : value)
    : normalizeNativeNumber(start ? value.slice(start) : value);
  if (typeof point !== "number" && typeof point !== "bigint") {
    throw new QueryValidationError(
      `Range query value for field "${field.name}" must resolve to a numeric point.`,
      "QUERY_INVALID_CONDITION", { field: field.name, value },
    );
  }
  return { prefix: start ? value.slice(0, start) : "", point };
}

const RANGE_POINT_OPERATORS = new Set<string>([
  Operator.CONTAINS_EITHER,
  Operator.CONTAINS_ALL,
  Operator.NOT_CONTAINS,
]);

const ORDERED_OPERATORS = new Set<string>([
  Operator.BETWEEN,
  Operator.LESS_THAN,
  Operator.LESS_THAN_EQUAL,
  Operator.GREATER_THAN,
  Operator.GREATER_THAN_EQUAL,
]);

/**
 * Schema-aware, validate-only check for structured conditions.
 *
 * Every condition is checked without reading rows, so an invalid condition is
 * reported even when an earlier field would match nothing and short-circuit a
 * real search. Validation order matches search execution: structural checks,
 * then per condition in schema field order the field/index restrictions, the
 * operator compatibility, and the condition value normalization. Throws the
 * first `QueryValidationError` with the same code and message search would
 * report for that condition.
 */
export function validateStructuredConditions<T extends object>(
  schema: CompiledSchema<T>,
  conditions: readonly Condition<T>[],
  normalizationProfile: NormalizationProfileType = NormalizationProfile.JAVA,
): void {
  validateConditions(conditions);
  for (const { condition } of resolveConditionFields(schema, conditions)) {
    const field = untypedField(schema.fieldMap.get(condition.field)!);
    validateOperatorCompatibility(field, condition.operator);
    validateConditionValues(field, condition, normalizationProfile);
  }
}

/** Mirrors the value handling in search execution without touching the index. */
function validateConditionValues<T extends object>(
  field: SchemaField<AnyModel, string>,
  condition: Condition<T>,
  profile: NormalizationProfileType,
): void {
  const secondaryType = field.secondaryType;
  const normalize = (value: unknown) => normalizeConditionValue(field, value, profile);

  if (isRangeSecondaryType(secondaryType) && RANGE_POINT_OPERATORS.has(condition.operator)) {
    for (const value of condition.values ?? []) rangePoint(field, value, profile);
    return;
  }

  if (ORDERED_OPERATORS.has(condition.operator)) {
    if (condition.operator === Operator.BETWEEN) {
      normalize(condition.lowerValue);
      normalize(condition.upperValue);
    } else {
      normalize(condition.values?.[0]);
    }
    return;
  }

  // NOT_EQUAL on a collection compares whole serialized values, so execution
  // normalizes the delimiter-separated tokens rather than the raw string.
  if (condition.operator === Operator.NOT_EQUAL && isCollectionSecondaryType(secondaryType)) {
    for (const value of condition.values ?? []) {
      if (value === null || value === undefined) continue;
      const tokens = typeof value === "string"
        ? value.split(",").map((token) => token.trim()).filter(Boolean)
        : [value];
      for (const token of (tokens.length ? tokens : [value])) normalize(token);
    }
    return;
  }

  for (const value of condition.values ?? []) normalize(value);
}
