import { describe, expect, it } from "vitest";

import { toCsv } from "./csv.js";

describe("toCsv", () => {
  const columns = [
    { label: "Name", value: (row) => row.name },
    { label: "Amount", value: (row) => row.amount },
  ];

  it("quotes text, leaves numbers bare and blanks missing values", () => {
    expect(toCsv([{ name: 'Ada "A" Obi', amount: 2500 }, { name: null, amount: 0 }], columns)).toBe(
      '"Name","Amount"\r\n"Ada ""A"" Obi",2500\r\n,0',
    );
  });

  it("stops text being read as a formula", () => {
    expect(toCsv([{ name: "=HYPERLINK()", amount: 1 }], columns)).toContain(`"'=HYPERLINK()"`);
  });
});
