// The dashboard's sections, grouped as they appear in the sidebar. Each one
// shows only to people whose role has the permission next to it (or any of
// them, when there's a list).

export const SALES_PERMISSIONS = ["sales.create", "sales.refund", "reports.view"];

export const SECTION_GROUPS = [
  {
    label: "Business",
    sections: [
      { to: "/staff/overview", label: "Overview", icon: "gauge", permission: "reports.view" },
      { to: "/staff/reports", label: "Reports", icon: "chart", permission: "reports.view" },
    ],
  },
  {
    label: "Pharmacy",
    sections: [
      { to: "/staff/prescriptions", label: "Prescriptions", icon: "prescription", permission: "prescriptions.view", countKey: "prescriptions" },
      { to: "/staff/enquiries", label: "Messages", icon: "chat", permission: "enquiries.view", countKey: "enquiries" },
    ],
  },
  {
    label: "Sales",
    sections: [
      { to: "/staff/till", label: "Till", icon: "till", permission: "sales.create" },
      { to: "/staff/sales", label: "Sales", icon: "receipt", permission: SALES_PERMISSIONS },
      { to: "/staff/orders", label: "Website orders", icon: "basket", permission: "orders.view", countKey: "webOrders", countLabel: "new" },
    ],
  },
  {
    label: "Catalogue",
    sections: [
      { to: "/staff/products", label: "Products", icon: "box", permission: "products.manage" },
      {
        to: "/staff/inventory",
        label: "Stock",
        icon: "layers",
        permission: ["inventory.receive", "inventory.adjust", "products.manage"],
        countKey: "stock",
        countLabel: "need attention",
      },
    ],
  },
  {
    label: "Purchasing",
    sections: [
      {
        to: "/staff/purchase-orders",
        label: "Purchase orders",
        icon: "clipboard",
        permission: ["purchasing.manage", "inventory.receive"],
        countKey: "orders",
        countLabel: "awaiting delivery",
      },
      { to: "/staff/suppliers", label: "Suppliers", icon: "truck", permission: "suppliers.manage" },
    ],
  },
  {
    label: "Customers",
    sections: [
      { to: "/staff/customers", label: "Customers", icon: "user", permission: "customers.view" },
      { to: "/staff/signups", label: "Opening list", icon: "list", permission: "signups.view" },
    ],
  },
  {
    label: "Admin",
    sections: [
      { to: "/staff/team", label: "Team", icon: "team", permission: "staff.manage" },
      { to: "/staff/activity", label: "Activity log", icon: "activity", permission: "audit.view" },
      { to: "/staff/settings", label: "Settings", icon: "sliders", permission: "settings.manage" },
    ],
  },
];

export function sectionsFor(can) {
  return SECTION_GROUPS.map((group) => ({
    ...group,
    sections: group.sections.filter((section) => canAny(can, section.permission)),
  })).filter((group) => group.sections.length > 0);
}

// Where to send someone who opens /staff: the first section they can use.
export function homeFor(can) {
  return sectionsFor(can)[0]?.sections[0]?.to ?? "/staff/account";
}

export function canAny(can, permission) {
  return [permission].flat().some((code) => can(code));
}
