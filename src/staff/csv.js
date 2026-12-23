// Spreadsheet downloads, built in the browser so the data never leaves the
// dashboard except to the person who clicked the button.

// A leading = + - or @ would make Excel treat a cell as a formula, which is
// a known way to sneak commands into a spreadsheet. A leading ' stops that.
function cell(value) {
  if (value == null) return "";
  if (typeof value === "number") return String(value);
  const text = String(value).replace(/^([=+\-@\t\r])/, "'$1");
  return `"${text.replace(/"/g, '""')}"`;
}

// columns: [{ label, value: (row) => ... }]
export function toCsv(rows, columns) {
  return [columns.map((column) => cell(column.label)).join(","), ...rows.map((row) => columns.map((column) => cell(column.value(row))).join(","))].join(
    "\r\n",
  );
}

export function downloadCsv(filename, rows, columns) {
  // The byte-order mark makes Excel read names with accents correctly
  const blob = new Blob(["\ufeff" + toCsv(rows, columns)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
