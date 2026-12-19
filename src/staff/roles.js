// Role names as staff see them. The database decides what each role can
// actually do (see role_permissions); this file is only for display.

export const ROLES = [
  { value: "admin", label: "Admin", summary: "Everything, including the team and settings" },
  { value: "manager", label: "Manager", summary: "Runs the pharmacy day to day" },
  { value: "pharmacist", label: "Pharmacist", summary: "Prescriptions, dispensing and medicine records" },
  { value: "assistant", label: "Pharmacy assistant", summary: "Stock, orders, messages and helping with prescriptions" },
  { value: "cashier", label: "Cashier", summary: "The till and serving customers" },
  { value: "inventory_officer", label: "Inventory officer", summary: "Stock, purchasing and suppliers" },
];

export const roleLabel = (value) => ROLES.find((role) => role.value === value)?.label ?? value;
