// Phone numbers get typed every which way: "0803 555 0101", "+234 803-555-0101".
// This turns the last ten digits into a LIKE pattern that matches all of them.
export function phonePattern(text) {
  const digits = (text ?? "").replace(/\D/g, "").slice(-10);
  if (digits.length < 7) return null;
  return `%${digits.split("").join("%")}%`;
}

// A search box that takes either a name or a phone number
export function searchFilter(text) {
  const query = (text ?? "").trim();
  if (!query) return null;
  const phone = phonePattern(query);
  if (phone && /^[\d\s()+-]+$/.test(query)) return { column: "phone", pattern: phone };
  return { column: "full_name", pattern: `%${query.replace(/[%_\\]/g, "\\$&")}%` };
}
