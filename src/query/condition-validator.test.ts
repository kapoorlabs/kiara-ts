import { describe, expect, it } from "vitest";
import { QueryValidationError } from "../errors.js";
import { defineSchema } from "../schema/define-schema.js";
import { textField, numberField } from "../schema/field-factories.js";
import { Store } from "../store/store.js";
import { NormalizationProfile } from "../store/types.js";
import { createCondition, type Condition } from "./condition.js";
import { validateStructuredConditions } from "./condition-validator.js";
import { Operator } from "./operator.js";

interface MovieRow {
  title: string;
  year: number;
  actors: string;
}

interface HiddenRow {
  title: string;
  privateNotes: string;
}

const movieSchema = defineSchema<MovieRow>([
  textField("title", { caseInsensitive: true }),
  numberField("year"),
  textField("actors", { secondaryType: "commaSeparatedStrings", caseInsensitive: true }),
]);

const hiddenSchema = defineSchema<HiddenRow>([
  textField("title", { caseInsensitive: true }),
  textField("privateNotes", { caseInsensitive: true, ignoreIndex: true }),
]);

type AnyCondition = readonly Condition<MovieRow>[];

function titleMatchesNothing(): Condition<MovieRow> {
  return createCondition<MovieRow, "title">({
    field: "title",
    operator: Operator.EQUAL,
    values: ["No Such Film"],
  });
}

function invalidYearCondition(): Condition<MovieRow> {
  // NOT_CONTAINS is collection-only; "year" is a number field.
  return createCondition<MovieRow, "year">({
    field: "year",
    operator: Operator.NOT_CONTAINS,
    values: [2000],
  });
}

function buildStore(rows: readonly MovieRow[] = []): Store<MovieRow> {
  const store = new Store(movieSchema, { normalizationProfile: NormalizationProfile.JAVA });
  for (const row of rows) store.loadRow(row);
  store.prepare();
  return store;
}

function errorOf(action: () => unknown): QueryValidationError | undefined {
  try {
    action();
    return undefined;
  } catch (error) {
    return error as QueryValidationError;
  }
}

describe("validateStructuredConditions", () => {
  it("reports an incompatible operator on a later condition even when an earlier field matches nothing", () => {
    const conditions: AnyCondition = [titleMatchesNothing(), invalidYearCondition()];
    expect(() => validateStructuredConditions(movieSchema, conditions)).toThrowError(QueryValidationError);
  });

  it("reports the same error as search does when the earlier condition matches", () => {
    const store = buildStore([
      { title: "Cast Away", year: 2000, actors: "Tom Hanks" },
      { title: "Apollo 13", year: 1995, actors: "Tom Hanks, Bill Paxton" },
    ]);
    const conditions: AnyCondition = [
      createCondition<MovieRow, "title">({ field: "title", operator: Operator.EQUAL, values: ["Cast Away"] }),
      invalidYearCondition(),
    ];

    const searchError = errorOf(() => store.search(conditions));
    const validateError = errorOf(() => validateStructuredConditions(movieSchema, conditions));

    expect(searchError).toBeInstanceOf(QueryValidationError);
    expect(validateError).toBeInstanceOf(QueryValidationError);
    expect(validateError?.code).toBe(searchError?.code);
    expect(validateError?.message).toBe(searchError?.message);
  });

  it("matches search's error for a condition search never reaches", () => {
    const store = buildStore([{ title: "Cast Away", year: 2000, actors: "Tom Hanks" }]);
    const conditions: AnyCondition = [titleMatchesNothing(), invalidYearCondition()];

    // Search short-circuits on the empty first field and silently returns [].
    expect(store.search(conditions)).toEqual([]);

    const validateError = errorOf(() => validateStructuredConditions(movieSchema, conditions));
    expect(validateError?.code).toBe("QUERY_INVALID_CONDITION");
    expect(validateError?.message).toContain('Operator "NOT_CONTAINS" is not supported for field "year"');
  });

  it("rejects conditions in caller order independent of schema field order", () => {
    const reversed: AnyCondition = [invalidYearCondition(), titleMatchesNothing()];
    expect(() => validateStructuredConditions(movieSchema, reversed)).toThrowError(QueryValidationError);
  });

  it("rejects range comparison operators with the range-specific message", () => {
    const rangeSchema = defineSchema<{ label: string; window: string }>([
      textField("label"),
      textField("window", { secondaryType: "numericRange" }),
    ]);
    const conditions = [
      createCondition<{ label: string; window: string }, "window">({
        field: "window",
        operator: Operator.GREATER_THAN,
        values: ["10"],
      }),
    ] as unknown as readonly Condition<{ label: string; window: string }>[];

    expect(() => validateStructuredConditions(rangeSchema, conditions)).toThrowError(
      'Range secondary type "numericRange" does not support comparison operators.',
    );
  });

  it("validates typed values without reading rows", () => {
    const secondarySchema = defineSchema<{ id: string; releaseDate: string }>([
      textField("id"),
      textField("releaseDate", { secondaryType: "dateFormat" }),
    ]);
    const conditions = [
      createCondition<{ id: string; releaseDate: string }, "releaseDate">({
        field: "releaseDate",
        operator: Operator.EQUAL,
        values: ["not-a-date"],
      }),
    ];

    expect(() => validateStructuredConditions(secondarySchema, conditions)).toThrowError(
      'Invalid date value "not-a-date".',
    );
  });

  it("validates BETWEEN bounds and range points", () => {
    const betweenSchema = defineSchema<{ id: string; year: number }>([
      textField("id"),
      numberField("year"),
    ]);
    expect(() => validateStructuredConditions(betweenSchema, [
      createCondition<{ id: string; year: number }, "year">({
        field: "year",
        operator: Operator.BETWEEN,
        lowerValue: 1990,
        upperValue: 2000,
      }),
    ])).not.toThrow();

    const rangeSchema = defineSchema<{ id: string; window: string }>([
      textField("id"),
      textField("window", { secondaryType: "numericRange" }),
    ]);
    const invalidPoint = [
      createCondition<{ id: string; window: string }, "window">({
        field: "window",
        operator: Operator.CONTAINS_EITHER,
        values: ["not-a-number"],
      }),
    ] as unknown as readonly Condition<{ id: string; window: string }>[];
    // Same error search reports for this value, including the normalization error type.
    expect(() => validateStructuredConditions(rangeSchema, invalidPoint))
      .toThrowError("Value cannot be normalized as a number.");
  });

  it("rejects unknown fields and ignoreIndex fields", () => {
    const unknown = [
      { field: "missing", operator: Operator.EQUAL, values: ["x"] },
    ] as unknown as AnyCondition;
    expect(() => validateStructuredConditions(movieSchema, unknown)).toThrowError(
      'Unknown field "missing" in condition.',
    );

    const ignored = [
      createCondition<HiddenRow, "privateNotes">({ field: "privateNotes", values: ["internal"] }),
    ] as unknown as AnyCondition;
    expect(() => validateStructuredConditions(hiddenSchema, ignored)).toThrowError(
      /ignoreIndex/,
    );
  });

  it("rejects an empty condition list", () => {
    expect(() => validateStructuredConditions(movieSchema, [])).toThrowError(QueryValidationError);
  });

  it("accepts valid conditions against an empty prepared store", () => {
    const store = buildStore();
    const conditions: AnyCondition = [
      createCondition<MovieRow, "title">({ field: "title", operator: Operator.EQUAL, values: ["Cast Away"] }),
      createCondition<MovieRow, "actors">({
        field: "actors",
        operator: Operator.NOT_CONTAINS,
        values: ["Tom Hanks"],
      }),
    ];

    expect(store.search(conditions)).toEqual([]);
    expect(() => validateStructuredConditions(movieSchema, conditions)).not.toThrow();
  });

  it("accepts every condition shape the search engine supports", () => {
    const conditions: AnyCondition = [
      createCondition<MovieRow, "title">({ field: "title", operator: Operator.EQUAL, values: ["cast away"] }),
      createCondition<MovieRow, "title">({ field: "title", operator: Operator.NOT_EQUAL, values: ["apollo"] }),
      createCondition<MovieRow, "title">({ field: "title", operator: Operator.LESS_THAN, values: ["z"] }),
      createCondition<MovieRow, "title">({ field: "title", operator: Operator.CONTAINS_ALL, values: ["cast"] }),
      createCondition<MovieRow, "title">({
        field: "title",
        operator: Operator.CONTAINS_EITHER_INCLUDING_NULL,
        values: ["cast", null],
      }),
      createCondition<MovieRow, "year">({ field: "year", operator: Operator.BETWEEN, lowerValue: 1990, upperValue: 2000 }),
      createCondition<MovieRow, "year">({ field: "year", operator: Operator.GREATER_THAN_EQUAL, values: [1990] }),
      createCondition<MovieRow, "actors">({ field: "actors", operator: Operator.EQUAL, values: ["Tom Hanks"] }),
      createCondition<MovieRow, "actors">({ field: "actors", operator: Operator.NOT_EQUAL, values: ["Tom Hanks, Bill Paxton"] }),
      createCondition<MovieRow, "actors">({ field: "actors", operator: Operator.NOT_CONTAINS, values: ["Bill Paxton"] }),
      createCondition<MovieRow, "actors">({ field: "actors", operator: Operator.CONTAINS_EITHER, values: ["Tom Hanks", "Helen Hunt"] }),
    ];

    expect(() => validateStructuredConditions(movieSchema, conditions)).not.toThrow();
  });
});
