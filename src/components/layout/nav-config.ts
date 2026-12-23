import type { NavItem } from "./dashboard-nav";

export const CUSTOMER_NAV: NavItem[] = [
  { href: "/customer", label: "Overview", icon: "LayoutDashboard" },
  { href: "/customer/bookings", label: "Bookings", icon: "CalendarCheck" },
  { href: "/customer/inventory", label: "My belongings", icon: "Package" },
  { href: "/customer/payments", label: "Payments", icon: "CreditCard" },
  { href: "/customer/subscriptions", label: "Subscriptions", icon: "Repeat" },
  { href: "/customer/disputes", label: "Problems", icon: "Gavel" },
  { href: "/assistant", label: "Storage assistant", icon: "Sparkles" },
  { href: "/customer/notifications", label: "Notifications", icon: "Bell" },
  { href: "/account", label: "Account", icon: "User" },
];

export const PROVIDER_NAV: NavItem[] = [
  { href: "/provider", label: "Overview", icon: "LayoutDashboard" },
  { href: "/provider/onboarding", label: "Verification", icon: "ShieldCheck" },
  { href: "/provider/locations", label: "Locations", icon: "MapPin" },
  { href: "/provider/listings", label: "Listings", icon: "Warehouse" },
  { href: "/provider/bookings", label: "Bookings", icon: "CalendarCheck" },
  { href: "/provider/inventory", label: "Inventory", icon: "Boxes" },
  { href: "/provider/collections", label: "Collections", icon: "KeyRound" },
  { href: "/provider/earnings", label: "Earnings", icon: "Wallet" },
  { href: "/provider/disputes", label: "Problems", icon: "Gavel" },
  { href: "/provider/assistant", label: "Assistant", icon: "Sparkles" },
  { href: "/provider/notifications", label: "Notifications", icon: "Bell" },
  { href: "/account", label: "Account", icon: "User" },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Overview", icon: "LayoutDashboard" },
  { href: "/admin/providers", label: "Providers", icon: "ShieldCheck" },
  { href: "/admin/listings", label: "Listings", icon: "Warehouse" },
  { href: "/admin/users", label: "Users", icon: "Users" },
  { href: "/admin/bookings", label: "Bookings", icon: "CalendarCheck" },
  { href: "/admin/payments", label: "Payments", icon: "CreditCard" },
  { href: "/admin/settlements", label: "Settlements", icon: "Landmark" },
  { href: "/admin/logistics", label: "Logistics", icon: "Truck" },
  { href: "/admin/disputes", label: "Disputes", icon: "Gavel" },
  { href: "/admin/reviews", label: "Reviews", icon: "ListChecks" },
  { href: "/admin/audit-logs", label: "Audit logs", icon: "FileClock" },
  { href: "/admin/ai", label: "AI & insights", icon: "Sparkles" },
  { href: "/admin/settings", label: "Settings", icon: "Settings" },
  { href: "/admin/notifications", label: "Notifications", icon: "Bell" },
  { href: "/account", label: "Account", icon: "User" },
];
