import { BarChart3, CalendarClock, CalendarCheck, IndianRupee, CheckCircle2, ClipboardCheck, Contact, CreditCard, Droplets, FileText, HelpCircle, Home, LayoutDashboard, ListChecks, Map, MapPin, Repeat, Settings, ShieldCheck, ShoppingBag, Truck, User, UserCheck, Users, XCircle, Zap } from "lucide-react";
import { Component, lazy, ReactNode, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import { ErrorBox, Spinner } from "./components/ui";
import AppShell, { NavItem } from "./layouts/AppShell";
import PublicLayout from "./layouts/PublicLayout";
import { RequireRole } from "./routes/guards";
import { useStackTables } from "./hooks/useStackTables";
import { useT } from "./i18n";
import ContactPage from "./pages/public/Contact";
import HomePage from "./pages/public/Home";
import PlaceOrder from "./pages/public/PlaceOrder";
import ProductsPage from "./pages/public/Products";
import TrackPage from "./pages/public/Track";
import { CustomerAuth, StaffLogin } from "./pages/public/Auth";
import { CustomerDashboard, MyAddresses, MyOrders, MyProfile, OrderDetails } from "./pages/customer/Account";
import { MySubscriptions, NewSubscription, SubscriptionDetails } from "./pages/customer/Subscriptions";
import { CustomerHelp, PublicHelp } from "./pages/help/Help";

// Admin and employee portals are only needed by staff, so they load on demand.
const DeliveryQueue = lazy(() => import("./pages/admin/DeliveryQueue"));
const AdminDashboard = lazy(() => import("./pages/admin/Dashboard"));
const AdminHome = lazy(() => import("./pages/admin/AdminHome"));
const OrdersPage = lazy(() => import("./pages/admin/Orders").then((m) => ({ default: m.OrdersPage })));
const PendingApprovals = lazy(() => import("./pages/admin/Orders").then((m) => ({ default: m.PendingApprovals })));
const AdminSubscriptions = lazy(() => import("./pages/admin/Subscriptions"));
const Employees = lazy(() => import("./pages/admin/Employees"));
const Attendance = lazy(() => import("./pages/admin/staff/Attendance"));
const Salary = lazy(() => import("./pages/admin/staff/Salary"));
const Customers = lazy(() => import("./pages/admin/Customers"));
const AdminProducts = lazy(() => import("./pages/admin/Products"));
const AdminAreas = lazy(() => import("./pages/admin/Areas"));
const InstantOrder = lazy(() => import("./pages/admin/InstantOrder"));
const InstantCustomers = lazy(() => import("./pages/admin/InstantCustomers"));
const AdminHelp = lazy(() => import("./pages/help/Help").then((m) => ({ default: m.AdminHelp })));
const EmployeeHelp = lazy(() => import("./pages/help/Help").then((m) => ({ default: m.EmployeeHelp })));
const Payments = lazy(() => import("./pages/admin/Payments"));
const Reports = lazy(() => import("./pages/admin/Reports"));
const SettingsPage = lazy(() => import("./pages/admin/SettingsAudit").then((m) => ({ default: m.SettingsPage })));
const AuditLogs = lazy(() => import("./pages/admin/SettingsAudit").then((m) => ({ default: m.AuditLogs })));
const E = (name: string) => lazy(() => import("./pages/employee/Employee").then((m: any) => ({ default: m[name] })));
const EmployeeDashboard = E("EmployeeDashboard");
const MyDeliveries = E("MyDeliveries");
const EmployeeDeliveryDetails = E("EmployeeDeliveryDetails");
const CompletedDeliveries = E("CompletedDeliveries");
const RejectedAssignments = E("RejectedAssignments");
const EmployeeReports = E("EmployeeReports");
const EmployeeProfile = E("EmployeeProfile");

const sz = 20;
const adminNav: NavItem[] = [
  { to: "/admin", label: "Home", end: true, primary: true, icon: <Home size={sz} /> },
  { to: "/admin/instant-order", label: "Instant order", short: "Instant", primary: true, icon: <Zap size={sz} /> },
  { to: "/admin/approvals", label: "New orders to approve", short: "Approve", primary: true, icon: <ClipboardCheck size={sz} /> },
  { to: "/admin/today", label: "Today's deliveries", short: "Today", primary: true, icon: <Truck size={sz} /> },
  { to: "/admin/payments", label: "Check payments", short: "Payments", primary: true, icon: <CreditCard size={sz} /> },
  { to: "/admin/assignment", label: "Give deliveries to staff", short: "Assign", icon: <UserCheck size={sz} /> },
  { to: "/admin/future", label: "Upcoming deliveries", short: "Upcoming", icon: <CalendarClock size={sz} /> },
  { to: "/admin/orders", label: "All orders", short: "Orders", icon: <ShoppingBag size={sz} /> },
  { to: "/admin/subscriptions", label: "Daily water customers", short: "Daily water", icon: <Repeat size={sz} /> },
  { to: "/admin/customers", label: "Customers", icon: <User size={sz} /> },
  { to: "/admin/instant-customers", label: "Instant-order customers", short: "Instant list", icon: <Contact size={sz} /> },
  { to: "/admin/employees", label: "Delivery staff", short: "Staff", icon: <Users size={sz} /> },
  { to: "/admin/attendance", label: "Staff attendance", short: "Attendance", icon: <CalendarCheck size={sz} /> },
  { to: "/admin/salary", label: "Staff salary", short: "Salary", icon: <IndianRupee size={sz} /> },
  { to: "/admin/products", label: "Water and prices", short: "Prices", icon: <Droplets size={sz} /> },
  { to: "/admin/areas", label: "Areas and their prices", short: "Areas", icon: <Map size={sz} /> },
  { to: "/admin/reports", label: "Accounts", icon: <BarChart3 size={sz} /> },
  { to: "/admin/dashboard", label: "Full summary", short: "Summary", icon: <LayoutDashboard size={sz} /> },
  { to: "/admin/settings", label: "Settings", icon: <Settings size={sz} /> },
  { to: "/admin/audit", label: "Change history", short: "History", icon: <ShieldCheck size={sz} /> },
  { to: "/admin/help", label: "Help", icon: <HelpCircle size={sz} /> },
];
const employeeNav: NavItem[] = [
  { to: "/employee", label: "Home", icon: <Home size={sz} />, end: true },
  { to: "/employee/deliveries", label: "My deliveries", short: "Deliveries", icon: <ListChecks size={sz} /> },
  { to: "/employee/completed", label: "Completed", short: "Done", icon: <CheckCircle2 size={sz} /> },
  { to: "/employee/reports", label: "My work", icon: <FileText size={sz} /> },
  { to: "/employee/profile", label: "Profile", short: "Me", icon: <User size={sz} /> },
];
const customerNav: NavItem[] = [
  { to: "/account", label: "Home", icon: <Home size={sz} />, end: true },
  { to: "/account/orders", label: "My orders", short: "Orders", icon: <ShoppingBag size={sz} /> },
  { to: "/account/subscriptions", label: "Daily water", icon: <Repeat size={sz} /> },
  { to: "/account/addresses", label: "My addresses", short: "Address", icon: <MapPin size={sz} /> },
  { to: "/account/profile", label: "Profile", short: "Me", icon: <User size={sz} /> },
];

class Boundary extends Component<{ children: ReactNode }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  render() { return this.state.err ? <div className="p-6"><ErrorBox message="Something went wrong loading this page. Please refresh." /></div> : this.props.children; }
}

function NotFound() {
  const { t } = useT();
  return <div className="mx-auto max-w-md p-10 text-center"><h1 className="text-3xl font-bold">{t("Page not found")}</h1><p className="mt-2 text-slate-500">{t("The page you are looking for does not exist.")}</p><a href="/" className="btn-primary mt-5 inline-flex">{t("Go to home")}</a></div>;
}

export default function App() {
  useStackTables();
  return (
    <Boundary>
      <Suspense fallback={<Spinner />}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/products" element={<ProductsPage />} />
            <Route path="/order" element={<PlaceOrder />} />
            <Route path="/track" element={<TrackPage />} />
            <Route path="/track/order/:ref" element={<TrackPage />} />
            <Route path="/track/:token" element={<TrackPage />} />
            <Route path="/login" element={<CustomerAuth key="login" mode="login" />} />
            <Route path="/register" element={<CustomerAuth key="register" mode="register" />} />
            <Route path="/contact" element={<ContactPage />} />
            <Route path="/help" element={<PublicHelp />} />
            <Route path="/staff" element={<StaffLogin />} />
          </Route>

          <Route element={<RequireRole role="customer" />}>
            <Route path="/account" element={<AppShell items={customerNav} area="customer" />}>
              <Route index element={<CustomerDashboard />} />
              <Route path="orders" element={<MyOrders />} />
              <Route path="orders/:id" element={<OrderDetails />} />
              <Route path="addresses" element={<MyAddresses />} />
              <Route path="subscriptions" element={<MySubscriptions />} />
              <Route path="subscriptions/new" element={<NewSubscription />} />
              <Route path="subscriptions/:id" element={<SubscriptionDetails />} />
              <Route path="profile" element={<MyProfile />} />
              <Route path="help" element={<CustomerHelp />} />
            </Route>
          </Route>

          <Route element={<RequireRole role="admin" />}>
            <Route path="/admin" element={<AppShell items={adminNav} area="admin" bell />}>
              <Route index element={<AdminHome />} />
              <Route path="today" element={<DeliveryQueue mode="today" />} />
              <Route path="future" element={<DeliveryQueue mode="future" />} />
              <Route path="assignment" element={<DeliveryQueue mode="assignment" />} />
              <Route path="dashboard" element={<AdminDashboard />} />
              <Route path="orders" element={<OrdersPage />} />
              <Route path="approvals" element={<PendingApprovals />} />
              <Route path="subscriptions" element={<AdminSubscriptions />} />
              <Route path="employees" element={<Employees />} />
              <Route path="attendance" element={<Attendance />} />
              <Route path="salary" element={<Salary />} />
              <Route path="customers" element={<Customers />} />
              <Route path="products" element={<AdminProducts />} />
              <Route path="areas" element={<AdminAreas />} />
              <Route path="instant-order" element={<InstantOrder />} />
              <Route path="instant-customers" element={<InstantCustomers />} />
              <Route path="help" element={<AdminHelp />} />
              <Route path="payments" element={<Payments />} />
              <Route path="reports" element={<Reports />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="audit" element={<AuditLogs />} />
            </Route>
          </Route>

          <Route element={<RequireRole role="employee" />}>
            <Route path="/employee" element={<AppShell items={employeeNav} area="employee" bell />}>
              <Route index element={<EmployeeDashboard />} />
              <Route path="deliveries" element={<MyDeliveries />} />
              <Route path="deliveries/:id" element={<EmployeeDeliveryDetails />} />
              <Route path="completed" element={<CompletedDeliveries />} />
              <Route path="rejected" element={<RejectedAssignments />} />
              <Route path="reports" element={<EmployeeReports />} />
              <Route path="profile" element={<EmployeeProfile />} />
              <Route path="help" element={<EmployeeHelp />} />
            </Route>
          </Route>
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </Boundary>
  );
}
