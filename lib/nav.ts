

// import { PermissionKey, Role } from "@/types/inventory";
// type P = Record<PermissionKey, boolean> | undefined;
// export const NAV: { href: string; label: string; perm?: PermissionKey; anyOf?: PermissionKey[] }[] = [
//   { href: "/", label: "Dashboard" },
//   { href: "/requisitions", label: "Requisitions", anyOf: ["can_request_stock", "can_approve_requests"] },
//   { href: "/my-stock", label: "My Handover Stock", anyOf: ["can_request_stock"] },
//   { href: "/items", label: "Items", perm: "can_create_edit_items" },
//   { href: "/purchases", label: "Purchases / Stock-In", perm: "can_record_purchase" },
//   { href: "/issue-stock", label: "Issue Stock", perm: "can_direct_withdraw" },
//   { href: "/devices", label: "Serial & MAC Tracker" },
//   { href: "/returns", label: "Receive from Field", perm: "can_manage_rma_returns" },
//   { href: "/purchase-history", label: "Purchase History", group: "Inventory" },
//   { href: "/rma", label: "Returns & RMA", perm: "can_manage_rma_returns" },
//   { href: "/ledger", label: "Stock Ledger", perm: "can_view_full_ledger" },
//   { href: "/users", label: "Staff", perm: "can_create_users" },
//   { href: "/settings/permissions", label: "Access & Permissions" },
// ];
// export const visibleNav = (role: Role, perms: P) =>
//   NAV.filter(n => role === "admin" || (!n.perm && !n.anyOf) ||
//     (n.perm && perms?.[n.perm]) || n.anyOf?.some(p => perms?.[p]));







// import { PermissionKey, Role } from "@/types/inventory";

// type P = Record<PermissionKey, boolean> | undefined;

// type NavEntry = {
//   href: string;
//   label: string;
//   group?: string;
//   perm?: PermissionKey;
//   anyOf?: PermissionKey[];
//   roles?: Role[]; // eta dile shudhu ei role gulo dekhbe
// };

// export const NAV: NavEntry[] = [
//   { href: "/", label: "Dashboard" },
//   { href: "/requisitions", label: "Requisitions", anyOf: ["can_request_stock", "can_approve_requests"] },
//   { href: "/my-stock", label: "My Handover Stock", anyOf: ["can_request_stock"] },
//   { href: "/items", label: "Items", perm: "can_create_edit_items" },
//   { href: "/purchases", label: "Purchases / Stock-In", perm: "can_record_purchase" },
//   { href: "/purchase-history", label: "Purchase History", roles: ["admin", "manager"] },
//   { href: "/issue-stock", label: "Issue Stock", perm: "can_direct_withdraw" },
//   { href: "/devices", label: "Serial & MAC Tracker" },
//   { href: "/returns", label: "Receive from Field", perm: "can_manage_rma_returns" },
//   { href: "/rma", label: "Returns & RMA", perm: "can_manage_rma_returns" },
//   { href: "/ledger", label: "Stock Ledger", perm: "can_view_full_ledger" },
//   { href: "/users", label: "Staff", perm: "can_create_users" },
//   { href: "/settings/permissions", label: "Access & Permissions" },
// ];

// export const visibleNav = (role: Role, perms: P) =>
//   NAV.filter(n => {
//     if (n.roles) return n.roles.includes(role);
//     return role === "admin" || (!n.perm && !n.anyOf) ||
//       (n.perm && perms?.[n.perm]) || n.anyOf?.some(p => perms?.[p]);
//   });




  
import { PermissionKey, Role } from "@/types/inventory";

type P = Record<PermissionKey, boolean> | undefined;

// admin always; manager by default; others only when switched on
export const canViewPurchaseHistory = (role: Role, perms: P) =>
  role === "admin" || (perms?.can_view_purchase_history ?? role === "manager");

type NavEntry = {
  href: string;
  label: string;
  group?: string;
  perm?: PermissionKey;
  anyOf?: PermissionKey[];
  show?: (role: Role, perms: P) => boolean;
};

export const NAV: NavEntry[] = [
  { href: "/", label: "Dashboard" },
  { href: "/requisitions", label: "Requisitions", anyOf: ["can_request_stock", "can_approve_requests"] },
  { href: "/my-stock", label: "My Handover Stock", anyOf: ["can_request_stock"] },
  { href: "/items", label: "Items", perm: "can_create_edit_items" },
  { href: "/purchases", label: "Purchases / Stock-In", perm: "can_record_purchase" },
  { href: "/purchase-history", label: "Purchase History", show: canViewPurchaseHistory },
  { href: "/issue-stock", label: "Issue Stock", perm: "can_direct_withdraw" },
  { href: "/devices", label: "Serial & MAC Tracker" },
  { href: "/returns", label: "Receive from Field", perm: "can_manage_rma_returns" },
  { href: "/rma", label: "Returns & RMA", perm: "can_manage_rma_returns" },
  { href: "/ledger", label: "Stock Ledger", perm: "can_view_full_ledger" },
  { href: "/users", label: "Staff", perm: "can_create_users" },
  { href: "/settings/permissions", label: "Access & Permissions" },
];

export const visibleNav = (role: Role, perms: P) =>
  NAV.filter(n => {
    if (n.show) return n.show(role, perms);
    return role === "admin" || (!n.perm && !n.anyOf) ||
      (n.perm && perms?.[n.perm]) || n.anyOf?.some(p => perms?.[p]);
  });