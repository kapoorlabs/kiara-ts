import { describe, expect, it } from "vitest";
import { Operator, validateOperatorCompatibility } from "@kiara/index.js";
import { buildStore } from "./snapshot.js";
import { sampleDatasets } from "./samples.js";
import {
  buildConditions,
  evaluateFilterRow,
  operatorsForField,
  valueInputKind,
} from "./filterModel.js";
import type { FilterRow } from "./state.js";

const sample = sampleDatasets[0];
if (sample === undefined) throw new Error("Missing sample dataset");
const data = buildStore(sample.fields, sample.rows);
const fieldByName = new Map(data.schema.fields.map((field) => [field.name, field]));

function row(overrides: Partial<FilterRow>): FilterRow {
  return {
    id: "row-1",
    field: null,
    operator: null,
    valueText: "",
    lowerText: "",
    upperText: "",
    ...overrides,
  };
}

describe("operatorsForField", () => {
  it("offers the curated text operators for text fields", () => {
    const author = fieldByName.get("author");
    expect(author).toBeDefined();
    expect(operatorsForField(author!)).toEqual([
      Operator.EQUAL,
      Operator.NOT_EQUAL,
      Operator.CONTAINS_EITHER,
      Operator.CONTAINS_ALL,
    ]);
  });

  it("offers range operators for number fields and every result passes the library validator", () => {
    const year = fieldByName.get("year");
    expect(year).toBeDefined();
    const operators = operatorsForField(year!);
    expect(operators).toContain(Operator.LESS_THAN);
    expect(operators).toContain(Operator.GREATER_THAN_EQUAL);
    expect(operators).toContain(Operator.BETWEEN);
    for (const operator of operators) {
      expect(() => validateOperatorCompatibility(year!, operator)).not.toThrow();
    }
  });

  it("offers collection operators for comma-separated secondary types", () => {
    const themes = fieldByName.get("themes");
    expect(themes).toBeDefined();
    const operators = operatorsForField(themes!);
    expect(operators).toContain(Operator.CONTAINS_EITHER);
    expect(operators).toContain(Operator.CONTAINS_ALL);
    expect(operators).toContain(Operator.CONTAINS_EITHER_INCLUDING_NULL);
  });
});

describe("valueInputKind", () => {
  it("maps field kinds and operators to input controls", () => {
    const year = fieldByName.get("year")!;
    const genre = fieldByName.get("genre")!;
    const author = fieldByName.get("author")!;
    expect(valueInputKind(year, Operator.BETWEEN)).toBe("between");
    expect(valueInputKind(genre, Operator.EQUAL)).toBe("enum");
    expect(valueInputKind(year, Operator.EQUAL)).toBe("number");
    expect(valueInputKind(author, Operator.EQUAL)).toBe("text");
  });
});

describe("evaluateFilterRow", () => {
  it("reports progress errors for incomplete rows", () => {
    expect(evaluateFilterRow(row({}), undefined).error).toBe("Select a field.");
    expect(
      evaluateFilterRow(row({ field: "nope" }), undefined).error,
    ).toContain("Unknown field");
    expect(
      evaluateFilterRow(row({ field: "year" }), fieldByName.get("year")).error,
    ).toBe("Select an operator.");
  });

  it("builds an EQUAL condition with parsed values", () => {
    const status = evaluateFilterRow(
      row({ field: "year", operator: Operator.EQUAL, valueText: "1984" }),
      fieldByName.get("year"),
    );
    expect(status.error).toBeNull();
    expect(status.condition).toEqual({
      field: "year",
      operator: Operator.EQUAL,
      values: [1984],
    });
  });

  it("rejects non-numeric input for number fields", () => {
    const status = evaluateFilterRow(
      row({ field: "year", operator: Operator.EQUAL, valueText: "abc" }),
      fieldByName.get("year"),
    );
    expect(status.error).toBe("Enter a number.");
    expect(status.condition).toBeNull();
  });

  it("splits comma-separated input into multiple values", () => {
    const status = evaluateFilterRow(
      row({ field: "year", operator: Operator.CONTAINS_EITHER, valueText: "1984, 1977" }),
      fieldByName.get("year"),
    );
    expect(status.error).toBeNull();
    expect(status.condition?.values).toEqual([1984, 1977]);
  });

  it("validates enum values against the field's enum list", () => {
    const genre = fieldByName.get("genre")!;
    const invalid = evaluateFilterRow(
      row({ field: "genre", operator: Operator.EQUAL, valueText: "Romance" }),
      genre,
    );
    expect(invalid.error).toContain("listed values");
    const valid = evaluateFilterRow(
      row({ field: "genre", operator: Operator.EQUAL, valueText: "Cyberpunk" }),
      genre,
    );
    expect(valid.condition?.values).toEqual(["Cyberpunk"]);
  });

  it("requires both bounds for BETWEEN and emits lowerValue/upperValue", () => {
    const year = fieldByName.get("year")!;
    const missing = evaluateFilterRow(
      row({ field: "year", operator: Operator.BETWEEN, lowerText: "", upperText: "2000" }),
      year,
    );
    expect(missing.error).toBe("Enter a numeric lower bound.");

    const valid = evaluateFilterRow(
      row({ field: "year", operator: Operator.BETWEEN, lowerText: "1990", upperText: "2000" }),
      year,
    );
    expect(valid.error).toBeNull();
    expect(valid.condition).toEqual({
      field: "year",
      operator: Operator.BETWEEN,
      lowerValue: 1990,
      upperValue: 2000,
    });
  });
});

describe("buildConditions", () => {
  it("collects valid conditions and skips invalid rows", () => {
    const result = buildConditions(
      [
        row({ id: "a", field: "year", operator: Operator.EQUAL, valueText: "1984" }),
        row({ id: "b", field: "year", operator: Operator.EQUAL, valueText: "oops" }),
        row({ id: "c" }),
      ],
      fieldByName,
    );
    expect(result.conditions).toEqual([
      { field: "year", operator: Operator.EQUAL, values: [1984] },
    ]);
    expect(result.invalidRowIds).toEqual(new Set(["b", "c"]));
  });
});