import { Navigate, Outlet, useLocation } from "react-router-dom";
import { Spinner } from "../components/ui";
import { useAuth } from "../context/AuthContext";

export function homeFor(role?: string) {
  return role === "admin" ? "/admin" : role === "employee" ? "/employee" : "/account";
}

/** Client side route protection (UX only - the API enforces authorization). */
export function RequireRole({ role }: { role: "admin" | "employee" | "customer" }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <Spinner label="Checking your session..." />;
  if (!user) return <Navigate to={role === "customer" ? "/login" : "/staff"} replace state={{ from: loc.pathname + loc.search }} />;
  if (user.role !== role) return <Navigate to={homeFor(user.role)} replace />;
  return <Outlet />;
}
