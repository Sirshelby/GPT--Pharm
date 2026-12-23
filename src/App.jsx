import { lazy, Suspense } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router";

import Layout from "./components/Layout.jsx";
import ScrollToTop from "./components/ScrollToTop.jsx";
import HomePage from "./pages/HomePage.jsx";
import ServicesPage from "./pages/ServicesPage.jsx";
import AboutPage from "./pages/AboutPage.jsx";
import VisitPage from "./pages/VisitPage.jsx";
import FaqPage from "./pages/FaqPage.jsx";
import PrivacyPage from "./pages/PrivacyPage.jsx";
import TermsPage from "./pages/TermsPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";

// Pages that talk to the database are loaded on demand, so the home page
// stays quick. The staff dashboard is a separate download altogether.
const ProductsPage = lazy(() => import("./pages/ProductsPage.jsx"));
const ProductPage = lazy(() => import("./pages/ProductPage.jsx"));
const PrescriptionsPage = lazy(() => import("./pages/PrescriptionsPage.jsx"));
const ContactPage = lazy(() => import("./pages/ContactPage.jsx"));
const AccountPage = lazy(() => import("./pages/AccountPage.jsx"));
const ResetPasswordPage = lazy(() => import("./pages/ResetPasswordPage.jsx"));
const BasketPage = lazy(() => import("./pages/BasketPage.jsx"));
const StaffApp = lazy(() => import("./staff/StaffApp.jsx"));

// Adding a page? Create it in src/pages, add a <Route> here, add it to
// navLinks in src/content/site.js if it belongs in the menu, and add the
// path to src/content/pages.js so it goes in the sitemap and is prerendered.
export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<HomePage />} />
          <Route path="services" element={<ServicesPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="products/:slug" element={<ProductPage />} />
          <Route path="prescriptions" element={<PrescriptionsPage />} />
          <Route path="about" element={<AboutPage />} />
          <Route path="visit" element={<VisitPage />} />
          <Route path="contact" element={<ContactPage />} />
          <Route path="account" element={<AccountPage />} />
          <Route path="account/reset" element={<ResetPasswordPage />} />
          <Route path="basket" element={<BasketPage />} />
          <Route path="faq" element={<FaqPage />} />
          <Route path="privacy" element={<PrivacyPage />} />
          <Route path="terms" element={<TermsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
        <Route path="admin/*" element={<AdminRedirect />} />
        <Route
          path="staff/*"
          element={
            <Suspense fallback={<div className="staff-loading">Loading…</div>}>
              <StaffApp />
            </Suspense>
          }
        />
      </Routes>
    </>
  );
}

// /admin is the address people tend to guess, so send it to the dashboard.
function AdminRedirect() {
  const { pathname, search } = useLocation();
  return <Navigate to={pathname.replace(/^\/admin/, "/staff") + search} replace />;
}
