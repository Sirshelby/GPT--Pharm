import { Navigate, Route, Routes } from "react-router";

import { StaffSessionProvider, useStaff } from "./session.jsx";
import { canAny, homeFor, SALES_PERMISSIONS } from "./sections.js";
import StaffLayout from "./StaffLayout.jsx";
import LoginPage from "./LoginPage.jsx";
import SetPasswordPage from "./SetPasswordPage.jsx";
import PrescriptionsList from "./PrescriptionsList.jsx";
import PrescriptionDetail from "./PrescriptionDetail.jsx";
import EnquiriesList from "./EnquiriesList.jsx";
import SignupsList from "./SignupsList.jsx";
import CustomersPage from "./CustomersPage.jsx";
import CustomerDetail from "./CustomerDetail.jsx";
import OrdersPage from "./OrdersPage.jsx";
import OrderDetail from "./OrderDetail.jsx";
import ProductsList from "./ProductsList.jsx";
import ProductEditor from "./ProductEditor.jsx";
import InventoryPage from "./InventoryPage.jsx";
import StockDetail from "./StockDetail.jsx";
import SuppliersPage from "./SuppliersPage.jsx";
import PurchaseOrdersPage from "./PurchaseOrdersPage.jsx";
import PurchaseOrderDetail from "./PurchaseOrderDetail.jsx";
import TillPage from "./TillPage.jsx";
import SalesPage from "./SalesPage.jsx";
import SaleDetail from "./SaleDetail.jsx";
import SettingsPage from "./SettingsPage.jsx";
import TeamPage from "./TeamPage.jsx";
import ActivityPage from "./ActivityPage.jsx";
import AccountPage from "./AccountPage.jsx";
import OverviewPage from "./OverviewPage.jsx";
import ReportsPage from "./ReportsPage.jsx";
import NotificationsPage from "./NotificationsPage.jsx";
import "./staff.css";

// Everything under /staff (and /admin, which redirects here). This whole
// folder is loaded only when someone visits the dashboard, so customers
// never download it.
//
// Links inside the dashboard always use full paths ("/staff/products"),
// because relative ones resolve unpredictably under a nested <Routes>.
export default function StaffApp() {
  return (
    <StaffSessionProvider>
      {/* Keep the dashboard out of search results */}
      <meta name="robots" content="noindex, nofollow" />
      <Routes>
        <Route path="login" element={<LoginPage />} />
        <Route path="set-password" element={<SetPasswordPage />} />
        <Route element={<StaffLayout />}>
          <Route index element={<Home />} />
          <Route path="prescriptions" element={<Allowed permission="prescriptions.view"><PrescriptionsList /></Allowed>} />
          <Route path="prescriptions/:id" element={<Allowed permission="prescriptions.view"><PrescriptionDetail /></Allowed>} />
          <Route path="enquiries" element={<Allowed permission="enquiries.view"><EnquiriesList /></Allowed>} />
          <Route path="customers" element={<Allowed permission="customers.view"><CustomersPage /></Allowed>} />
          <Route path="customers/:id" element={<Allowed permission="customers.view"><CustomerDetail /></Allowed>} />
          <Route path="signups" element={<Allowed permission="signups.view"><SignupsList /></Allowed>} />
          <Route path="products" element={<Allowed permission="products.manage"><ProductsList /></Allowed>} />
          <Route path="products/new" element={<Allowed permission="products.manage"><ProductEditor /></Allowed>} />
          <Route path="products/:id" element={<Allowed permission="products.manage"><ProductEditor /></Allowed>} />
          <Route path="inventory" element={<Allowed permission={STOCK_PERMISSIONS}><InventoryPage /></Allowed>} />
          <Route path="inventory/:id" element={<Allowed permission={STOCK_PERMISSIONS}><StockDetail /></Allowed>} />
          <Route path="suppliers" element={<Allowed permission="suppliers.manage"><SuppliersPage /></Allowed>} />
          <Route path="purchase-orders" element={<Allowed permission={ORDER_PERMISSIONS}><PurchaseOrdersPage /></Allowed>} />
          <Route path="purchase-orders/:id" element={<Allowed permission={ORDER_PERMISSIONS}><PurchaseOrderDetail /></Allowed>} />
          <Route path="till" element={<Allowed permission="sales.create"><TillPage /></Allowed>} />
          <Route path="orders" element={<Allowed permission="orders.view"><OrdersPage /></Allowed>} />
          <Route path="orders/:id" element={<Allowed permission="orders.view"><OrderDetail /></Allowed>} />
          <Route path="sales" element={<Allowed permission={SALES_PERMISSIONS}><SalesPage /></Allowed>} />
          <Route path="sales/:id" element={<Allowed permission={SALES_PERMISSIONS}><SaleDetail /></Allowed>} />
          <Route path="settings" element={<Allowed permission="settings.manage"><SettingsPage /></Allowed>} />
          <Route path="team" element={<Allowed permission="staff.manage"><TeamPage /></Allowed>} />
          <Route path="activity" element={<Allowed permission="audit.view"><ActivityPage /></Allowed>} />
          <Route path="overview" element={<Allowed permission="reports.view"><OverviewPage /></Allowed>} />
          <Route path="reports" element={<Allowed permission="reports.view"><ReportsPage /></Allowed>} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route path="*" element={<Home />} />
        </Route>
      </Routes>
    </StaffSessionProvider>
  );
}

const STOCK_PERMISSIONS = ["inventory.receive", "inventory.adjust", "products.manage"];
const ORDER_PERMISSIONS = ["purchasing.manage", "inventory.receive"];

function Home() {
  const { can } = useStaff();
  return <Navigate to={homeFor(can)} replace />;
}

// Someone following an old link to a page their role doesn't cover goes to
// their own starting page instead of seeing an empty screen.
function Allowed({ permission, children }) {
  const { can } = useStaff();
  return canAny(can, permission) ? children : <Home />;
}
