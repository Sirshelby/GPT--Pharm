// Turns raw activity-log rows into words for the Activity log page.

export const AREAS = [
  { value: "", label: "Everything" },
  { value: "prescription_requests", label: "Prescriptions", noun: "prescription request", link: (id) => `/staff/prescriptions/${id}` },
  { value: "enquiries", label: "Messages", noun: "message" },
  { value: "products", label: "Products", noun: "product", link: (id) => `/staff/products/${id}` },
  { value: "product_categories", label: "Categories", noun: "category" },
  { value: "signups", label: "Opening list", noun: "opening-list sign-up" },
  { value: "staff_members", label: "Team", noun: "team member" },
  { value: "role_permissions", label: "Permissions", noun: "role permission" },
];

const VERBS = { insert: "Added", update: "Changed", delete: "Deleted" };

export function describeEntry(entry) {
  const area = AREAS.find((a) => a.value === entry.table_name);
  const noun = area?.noun ?? entry.table_name.replace(/_/g, " ");
  const name = entry.new_values?.name ?? entry.new_values?.full_name ?? entry.old_values?.name;
  return {
    summary: `${VERBS[entry.action]} ${noun}${name ? `: ${name}` : ""}`,
    link: entry.action !== "delete" ? area?.link?.(entry.record_id) : undefined,
  };
}

// [{ field: "Status", from: "received", to: "reviewing" }, ...] for an
// update; the fields that were set for an insert. Empty once a record has
// been erased.
export function listChanges(entry) {
  const before = entry.old_values ?? {};
  const after = entry.new_values ?? {};
  if (entry.action === "insert") {
    return Object.entries(after)
      .filter(([key, value]) => value !== null && !HIDDEN.has(key))
      .map(([key, value]) => ({ field: fieldName(key), to: show(value) }));
  }
  return Object.keys(after)
    .filter((key) => !HIDDEN.has(key))
    .map((key) => ({ field: fieldName(key), from: show(before[key]), to: show(after[key]) }));
}

const HIDDEN = new Set(["id", "created_at", "updated_at", "user_id"]);

const fieldName = (key) => key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, " ");

function show(value) {
  if (value === null || value === undefined || value === "") return "empty";
  if (value === true) return "yes";
  if (value === false) return "no";
  const text = String(value);
  return text.length > 80 ? `${text.slice(0, 77)}…` : text;
}
