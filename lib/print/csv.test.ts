import { describe, expect, it } from "vitest";
import { parseVariableCsv } from "./csv-merge";

/** CSV rules applied when a customer attaches variable data (limit = app_settings.csv_max_rows = 500). */

const keys = ["number", "name"];
const csvOf = (n: number) => ["number,name", ...Array.from({ length: n }, (_, i) => `${i + 1},Runner ${i + 1}`)].join("\n");

describe("CSV variable data", () => {
  it("accepts exactly 500 rows", () => {
    const { rows, errors } = parseVariableCsv(csvOf(500), keys, 500);
    expect(errors).toEqual([]);
    expect(rows).toHaveLength(500);
  });

  it("rejects more than 500 rows", () => {
    const { errors } = parseVariableCsv(csvOf(501), keys, 500);
    expect(errors).toContain("Too many rows: 501. The limit is 500 per order.");
  });

  it("rejects a row with an empty value, naming the spreadsheet row", () => {
    const { errors } = parseVariableCsv("number,name\n101,Asha\n102,\n,Meera\n", keys, 500);
    expect(errors).toEqual(['Row 3: "name" is empty.', 'Row 4: "number" is empty.']);
  });

  it("treats whitespace-only values as empty", () => {
    const { errors } = parseVariableCsv("number,name\n101,   \n", keys, 500);
    expect(errors).toEqual(['Row 2: "name" is empty.']);
  });

  it("ignores completely blank lines (spreadsheet exports add them) and does not count them", () => {
    const { rows, errors } = parseVariableCsv("number,name\n101,Asha\n\n,\n102,Rohan\n\n", keys, 500);
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.number)).toEqual(["101", "102"]);
  });

  it("rejects a CSV with only a header", () => {
    expect(parseVariableCsv("number,name\n", keys, 500).errors).toContain("The CSV has no data rows.");
  });

  it("matches headers case- and space-insensitively, and strips an Excel BOM", () => {
    const { rows, errors } = parseVariableCsv("\uFEFF Number , NAME \n7,Asha\n", keys, 500);
    expect(errors).toEqual([]);
    expect(rows[0]).toEqual({ number: "7", name: "Asha" });
  });

  it("rejects values over 100 characters", () => {
    const { errors } = parseVariableCsv(`number,name\n1,${"A".repeat(101)}\n`, keys, 500);
    expect(errors).toEqual(['Row 2: "name" is longer than 100 characters.']);
  });
});
