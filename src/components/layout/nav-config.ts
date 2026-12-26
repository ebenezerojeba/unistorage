import type { NavItem } from "./dashboard-nav";

export const CUSTOMER_NAV: NavItem[] = [
  { href: "/customer", label: "Overview", icon: "LayoutDashboard", group: "Overview", tab: true },
  { href: "/customer/bookings", label: "Bookings", icon: "CalendarCheck", group: "Storage", tab: true },
  { href: "/customer/inventory", label: "My belongings", tabLabel: "Belongings", icon: "Package", group: "Storage", tab: true },
  { href: "/customer/payments", label: "Payments", icon: "CreditCard", group: "Money", tab: true },
  { href: "/customer/subscriptions", label: "Subscriptions", icon: "Repeat", group: "Money" },
  { href: "/customer/disputes", label: "Problems", icon: "Gavel", group: "Help" },
  { href: "/assistant", label: "Storage assistant", icon: "Sparkles", group: "Help" },
  { href: "/customer/notifications", label: "Notifications", icon: "Bell", group: "Account" },
  { href: "/account", label: "Account", icon: "User", group: "Account" },
];

export const PROVIDER_NAV: NavItem[] = [
  { href: "/provider", label: "Overview", icon: "LayoutDashboard", group: "Overview", tab: true },
  { href: "/provider/onboarding", label: "Verification", icon: "ShieldCheck", group: "Setup" },
  { href: "/provider/locations", label: "Locations", icon: "MapPin", group: "Setup" },
  { href: "/provider/listings", label: "Listings", icon: "Warehouse", group: "Setup" },
  { href: "/provider/bookings", label: "Bookings", icon: "CalendarCheck", group: "Operations", tab: true },
  { href: "/provider/inventory", label: "Inventory", icon: "Boxes", group: "Operations" },
  { href: "/provider/collections", label: "Collections", icon: "KeyRound", group: "Operations", tab: true },
  { href: "/provider/earnings", label: "Earnings", icon: "Wallet", group: "Money", tab: true },
  { href: "/provider/disputes", label: "Problems", icon: "Gavel", group: "Help" },
  { href: "/provider/assistant", label: "Assistant", icon: "Sparkles", group: "Help" },
  { href: "/provider/notifications", label: "Notifications", icon: "Bell", group: "Account" },
  { href: "/account", label: "Account", icon: "User", group: "Account" },
];

export const ADMIN_NAV: NavItem[] = [
  { href: "/admin", label: "Overview", icon: "LayoutDashboard", group: "Overview", tab: true },
  { href: "/admin/providers", label: "Providers", icon: "ShieldCheck", group: "Marketplace", tab: true },
  { href: "/admin/listings", label: "Listings", icon: "Warehouse", group: "Marketplace" },
  { href: "/admin/users", label: "Users", icon: "Users", group: "Marketplace" },
  { href: "/admin/bookings", label: "Bookings", icon: "CalendarCheck", group: "Operations", tab: true },
  { href: "/admin/payments", label: "Payments", icon: "CreditCard", group: "Money" },
  { href: "/admin/settlements", label: "Settlements", icon: "Landmark", group: "Money" },
  { href: "/admin/logistics", label: "Logistics", icon: "Truck", group: "Operations" },
  { href: "/admin/disputes", label: "Disputes", icon: "Gavel", group: "Operations", tab: true },
  { href: "/admin/reviews", label: "Reviews", icon: "ListChecks", group: "Marketplace" },
  { href: "/admin/audit-logs", label: "Audit logs", icon: "FileClock", group: "System" },
  { href: "/admin/ai", label: "AI & insights", icon: "Sparkles", group: "System" },
  { href: "/admin/settings", label: "Settings", icon: "Settings", group: "System" },
  { href: "/admin/notifications", label: "Notifications", icon: "Bell", group: "System" },
  { href: "/account", label: "Account", icon: "User", group: "Account" },
];
