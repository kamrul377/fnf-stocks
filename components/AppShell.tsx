// "use client";
// import Link from "next/link";
// import { usePathname, useRouter } from "next/navigation";
// import { useEffect, useMemo, useRef, useState } from "react";
// import { auth } from "@/lib/firebase";
// import { logout } from "./Presence";
// import { useAuth } from "./AuthProvider";
// import { visibleNav } from "@/lib/nav";
// import RequestBell from "./RequestBell";

// type NavItem = { href: string; label: string; group?: string };
// type Theme = "light" | "dark" | "system";

// const P = {
//   wrench: "M14 6a4 4 0 0 0 5 5l-9 9-4-4 9-9z",
//   clipboard: "M9 4h6v3H9zM9 5H5v16h14V5h-4M9 12h6M9 16h4",
//   issue: "M4 14v6h16v-6M12 15V4M8 8l4-4 4 4",
//   device: "M3 14h18v6H3zM7 17h.01M11 17h.01M8 14 6 5M16 14l2-9",
//   hand: "M4 7h16v13H4zM9 7V4h6v3M4 12h16",
//   stack: "M12 3 3 8l9 5 9-5zM3 13l9 5 9-5",
//   home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
//   plus: "M12 8v8M8 12h8M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
//   box: "M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10",
//   swap: "M7 7h13l-4-4M17 17H4l4 4",
//   undo: "M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10",
//   list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
//   users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0M17 4a4 4 0 0 1 0 7M18 14a7 7 0 0 1 4 7",
//   truck: "M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4M17 19a2 2 0 1 0 0-4",
//   gear: "M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
//   sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19",
//   moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5",
//   monitor: "M3 4h18v12H3zM8 20h8M12 16v4",
//   logout: "M9 4H4v16h5M15 8l4 4-4 4M19 12H9",
//   menu: "M4 6h16M4 12h16M4 18h16",
//   down: "M6 9l6 6 6-6",
// };

// function Icon({ d, className = "h-[18px] w-[18px]" }: { d: string; className?: string }) {
//   return (
//     <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
//       <path d={d} />
//     </svg>
//   );
// }

// // First match wins, so keep specific words above general ones
// const RULES: [RegExp, string, string][] = [
//   [/dashboard|^\/ /, P.home, "Overview"],
//   [/purchase.?history/, P.list, "Inventory"], 
//   [/\/rma/, P.wrench, "Operations"],
//   [/return|rma|receive|damage/, P.undo, "Operations"],
//   [/handover|my.?stock/, P.hand, "Operations"],
//   [/requisition|request/, P.clipboard, "Operations"],
//   [/withdraw|issue/, P.issue, "Operations"],
//   [/assign|transfer/, P.swap, "Operations"],
//   [/device|serial/, P.device, "Inventory"],
//   [/ledger|report|log|history|audit/, P.list, "Reports & admin"],
//   [/supplier/, P.truck, "Inventory"],
//   [/item|product|stock|fiber|drum/, P.box, "Inventory"],
//   [/user|staff|role/, P.users, "Reports & admin"],
//   [/setting|config|permission/, P.gear, "Reports & admin"],
// ];
// const match = (n: NavItem) => RULES.find(([r]) => r.test(`${n.href} ${n.label}`.toLowerCase()));

// const popup = "absolute right-0 top-full z-50 mt-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900";
// const option = "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800";
// const trigger = "flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800";

// function Dropdown({ label, button, width, children }: { label: string; button: React.ReactNode; width: string; children: (close: () => void) => React.ReactNode }) {
//   const [open, setOpen] = useState(false);
//   const ref = useRef<HTMLDivElement>(null);
//   useEffect(() => {
//     if (!open) return;
//     const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
//     const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
//     document.addEventListener("pointerdown", outside);
//     document.addEventListener("keydown", esc);
//     return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", esc); };
//   }, [open]);
//   return (
//     <div ref={ref} className="relative">
//       <button type="button" className={trigger} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
//         {button}<Icon d={P.down} className="h-3.5 w-3.5 text-slate-400" />
//       </button>
//       {open && <div className={`${popup} ${width}`}>{children(() => setOpen(false))}</div>}
//     </div>
//   );
// }

// const Avatar = ({ name }: { name?: string }) => (
//   <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-600 text-sm font-semibold uppercase text-white">{name?.charAt(0) || "U"}</span>
// );

// export default function AppShell({ children }: { children: React.ReactNode }) {
//   const { user, perms } = useAuth();
//   const path = usePathname();
//   const router = useRouter();
//   const [open, setOpen] = useState(false);
//   const [theme, setTheme] = useState<Theme | null>(null); // null until the saved value is read

//   useEffect(() => {
//     let saved: string | null = null;
//     try { saved = localStorage.getItem("theme"); } catch {}
//     setTheme(saved === "light" || saved === "dark" ? saved : "system");
//   }, []);

//   useEffect(() => {
//     if (!theme) return;
//     try { localStorage.setItem("theme", theme); } catch {}
//     const media = window.matchMedia("(prefers-color-scheme: dark)");
//     const apply = () => {
//       const dark = theme === "dark" || (theme === "system" && media.matches);
//       document.documentElement.classList.toggle("dark", dark);
//       document.documentElement.style.colorScheme = dark ? "dark" : "light";
//     };
//     apply();
//     media.addEventListener("change", apply);
//     return () => media.removeEventListener("change", apply);
//   }, [theme]);

//   const nav: NavItem[] = useMemo(() => (user ? visibleNav(user.role, perms) : []), [user, perms]);
//   const groups = useMemo(() => {
//     const g: Record<string, NavItem[]> = {};
//     nav.forEach((n) => (g[n.group || match(n)?.[2] || "General"] ??= []).push(n));
//     return g;
//   }, [nav]);

//   // Once signed in, leave the login page without needing a reload
//   useEffect(() => {
//     if (user && path === "/login") router.replace("/");
//   }, [user, path, router]);

//   if (!user || path === "/login") return <>{children}</>;

//   const current = nav.find((n) => n.href === path);
//   const themes: [Theme, string, string][] = [["light", "Light", P.sun], ["dark", "Dark", P.moon], ["system", "System", P.monitor]];
//   const themeIcon = themes.find(([k]) => k === theme)?.[2] ?? P.monitor;

//   return (
//     <div className="min-h-screen bg-slate-50 text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-100">
//       {open && <div className="fixed inset-0 z-30 bg-slate-950/60 md:hidden" onClick={() => setOpen(false)} />}

//       <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform dark:border-slate-800 dark:bg-slate-900 ${open ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}>
//         <Link href="/" onClick={() => setOpen(false)} className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
//           <span className="grid h-9 w-9 place-items-center rounded-lg bg-teal-600 text-white"><Icon d={P.stack} /></span>
//           <span className="leading-tight">
//             <span className="block font-semibold tracking-tight">FnF Stocks</span>
//             <span className="text-xs text-slate-500 dark:text-slate-400">Inventory and ISP operations</span>
//           </span>
//         </Link>

//         <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
//           {Object.entries(groups).map(([group, links]) => (
//             <div key={group}>
//               <p className="mb-1.5 px-3 text-xs font-medium text-slate-400 dark:text-slate-500">{group}</p>
//               <div className="space-y-0.5">
//                 {links.map((n) => {
//                   const active = n.href === path;
//                   return (
//                     <Link key={n.href} href={n.href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
//                       className={`relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active ? "bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"}`}>
//                       {active && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-teal-600" />}
//                       <Icon d={match(n)?.[1] ?? P.list} />
//                       <span className="truncate">{n.label}</span>
//                     </Link>
//                   );
//                 })}
//               </div>
//             </div>
//           ))}
//         </nav>
//       </aside>

//       <div className="flex min-h-screen flex-col md:pl-64">
//         <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur md:px-6 dark:border-slate-800 dark:bg-slate-900/90">
//           <div className="flex min-w-0 items-center gap-3">
//             <button className="rounded-lg border border-slate-200 p-2 md:hidden dark:border-slate-700" onClick={() => setOpen(true)} aria-label="Open menu">
//               <Icon d={P.menu} />
//             </button>
//             <div className="min-w-0 leading-tight">
//               <p className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">{current ? current.group || match(current)?.[2] || "General" : "FnF Stocks"}</p>
//               <p className="truncate font-semibold">{current?.label ?? "Workspace"}</p>
//             </div>
//           </div>

//           <div className="flex items-center gap-2">
//             <RequestBell href={nav.find((n) => /requisition/i.test(n.href))?.href ?? "/requisitions"} />

//             <Dropdown label="Theme" width="w-40" button={<Icon d={themeIcon} />}>
//               {(close) => themes.map(([key, label, icon]) => (
//                 <button key={key} type="button" className={`${option} ${theme === key ? "font-semibold text-teal-700 dark:text-teal-300" : ""}`} onClick={() => { setTheme(key); close(); }}>
//                   <Icon d={icon} />{label}{theme === key && <span className="ml-auto">✓</span>}
//                 </button>
//               ))}
//             </Dropdown>

//             <Dropdown label="Account menu" width="w-64"
//               button={<><Avatar name={user.name} /><span className="hidden max-w-[9rem] truncate font-medium sm:block">{user.name}</span></>}>
//               {() => (
//                 <>
//                   <div className="flex items-center gap-3 border-b border-slate-100 px-3 pb-3 pt-2 dark:border-slate-800">
//                     <Avatar name={user.name} />
//                     <div className="min-w-0">
//                       <p className="truncate text-sm font-semibold">{user.name}</p>
//                       <p className="truncate text-xs text-slate-500">{auth.currentUser?.email}</p>
//                       <span className="mt-1 inline-block rounded bg-teal-100 px-1.5 text-xs font-medium capitalize text-teal-800 dark:bg-teal-950 dark:text-teal-300">{user.role}</span>
//                     </div>
//                   </div>
//                   <button type="button" className={`${option} mt-1.5 text-red-600 dark:text-red-400`} onClick={logout}>
//                     <Icon d={P.logout} />Log out
//                   </button>
//                 </>
//               )}
//             </Dropdown>
//           </div>
//         </header>

//         <main className="flex-1 p-4 md:p-6">{children}</main>
//       </div>
//     </div>
//   );
// }





"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { auth } from "@/lib/firebase";
import { logout } from "./Presence";
import { useAuth } from "./AuthProvider";
import { visibleNav } from "@/lib/nav";
import RequestBell from "./RequestBell";

type NavItem = { href: string; label: string; group?: string };
type Theme = "light" | "dark" | "system";

const P = {
  wrench: "M14 6a4 4 0 0 0 5 5l-9 9-4-4 9-9z",
  clipboard: "M9 4h6v3H9zM9 5H5v16h14V5h-4M9 12h6M9 16h4",
  issue: "M4 14v6h16v-6M12 15V4M8 8l4-4 4 4",
  device: "M3 14h18v6H3zM7 17h.01M11 17h.01M8 14 6 5M16 14l2-9",
  hand: "M4 7h16v13H4zM9 7V4h6v3M4 12h16",
  stack: "M12 3 3 8l9 5 9-5zM3 13l9 5 9-5",
  home: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10",
  plus: "M12 8v8M8 12h8M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18",
  box: "M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10",
  swap: "M7 7h13l-4-4M17 17H4l4 4",
  undo: "M9 7 4 12l5 5M4 12h11a5 5 0 0 1 0 10",
  list: "M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01",
  users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0M17 4a4 4 0 0 1 0 7M18 14a7 7 0 0 1 4 7",
  truck: "M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4M17 19a2 2 0 1 0 0-4",
  gear: "M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4M8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4",
  sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M19 5l-1.5 1.5M6.5 17.5 5 19",
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5",
  monitor: "M3 4h18v12H3zM8 20h8M12 16v4",
  logout: "M9 4H4v16h5M15 8l4 4-4 4M19 12H9",
  menu: "M4 6h16M4 12h16M4 18h16",
  down: "M6 9l6 6 6-6",
};

function Icon({ d, className = "h-[18px] w-[18px]" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`shrink-0 ${className}`} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

// First match wins, so keep specific words above general ones
const RULES: [RegExp, string, string][] = [
  [/dashboard|^\/ /, P.home, "Overview"],
  [/purchase.?history/, P.list, "Inventory"],
  [/purchase|stock-in/, P.plus, "Inventory"],
  [/\/rma/, P.wrench, "Operations"],
  [/return|rma|receive|damage/, P.undo, "Operations"],
  [/handover|my.?stock/, P.hand, "Operations"],
  [/requisition|request/, P.clipboard, "Operations"],
  [/withdraw|issue/, P.issue, "Operations"],
  [/assign|transfer/, P.swap, "Operations"],
  [/device|serial/, P.device, "Inventory"],
  [/ledger|report|log|history|audit/, P.list, "Reports & admin"],
  [/supplier/, P.truck, "Inventory"],
  [/item|product|stock|fiber|drum/, P.box, "Inventory"],
  [/user|staff|role/, P.users, "Reports & admin"],
  [/setting|config|permission/, P.gear, "Reports & admin"],
];
const match = (n: NavItem) => RULES.find(([r]) => r.test(`${n.href} ${n.label}`.toLowerCase()));

const popup = "absolute right-0 top-full z-50 mt-2 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xl dark:border-slate-700 dark:bg-slate-900";
const option = "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 dark:hover:bg-slate-800";
const trigger = "flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 text-sm hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800";

function Dropdown({ label, button, width, children }: { label: string; button: React.ReactNode; width: string; children: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      <button type="button" className={trigger} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>
        {button}<Icon d={P.down} className="h-3.5 w-3.5 text-slate-400" />
      </button>
      {open && <div className={`${popup} ${width}`}>{children(() => setOpen(false))}</div>}
    </div>
  );
}

const Avatar = ({ name }: { name?: string }) => (
  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-teal-600 text-sm font-semibold uppercase text-white">{name?.charAt(0) || "U"}</span>
);

export default function AppShell({ children }: { children: React.ReactNode }) {
  const { user, perms } = useAuth();
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [theme, setTheme] = useState<Theme | null>(null); // null until the saved value is read

  useEffect(() => {
    let saved: string | null = null;
    try { saved = localStorage.getItem("theme"); } catch {}
    setTheme(saved === "light" || saved === "dark" ? saved : "system");
  }, []);

  useEffect(() => {
    if (!theme) return;
    try { localStorage.setItem("theme", theme); } catch {}
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const dark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", dark);
      document.documentElement.style.colorScheme = dark ? "dark" : "light";
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  const nav: NavItem[] = useMemo(() => (user ? visibleNav(user.role, perms) : []), [user, perms]);
  const groups = useMemo(() => {
    const g: Record<string, NavItem[]> = {};
    nav.forEach((n) => (g[n.group || match(n)?.[2] || "General"] ??= []).push(n));
    return g;
  }, [nav]);

  // Once signed in, leave the login page without needing a reload
  useEffect(() => {
    if (user && path === "/login") router.replace("/");
  }, [user, path, router]);

  if (!user || path === "/login") return <>{children}</>;

  const current = nav.find((n) => n.href === path);
  const themes: [Theme, string, string][] = [["light", "Light", P.sun], ["dark", "Dark", P.moon], ["system", "System", P.monitor]];
  const themeIcon = themes.find(([k]) => k === theme)?.[2] ?? P.monitor;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 antialiased dark:bg-slate-950 dark:text-slate-100">
      {open && <div className="fixed inset-0 z-30 bg-slate-950/60 md:hidden" onClick={() => setOpen(false)} />}

      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white transition-transform dark:border-slate-800 dark:bg-slate-900 ${open ? "translate-x-0" : "-translate-x-full md:translate-x-0"}`}>
        <Link href="/" onClick={() => setOpen(false)} className="flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 px-5 dark:border-slate-800">
          <span className="grid h-9 w-9 place-items-center rounded-lg bg-teal-600 text-white"><Icon d={P.stack} /></span>
          <span className="leading-tight">
            <span className="block font-semibold tracking-tight">FnF Stocks</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">Inventory and ISP operations</span>
          </span>
        </Link>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
          {Object.entries(groups).map(([group, links]) => (
            <div key={group}>
              <p className="mb-1.5 px-3 text-xs font-medium text-slate-400 dark:text-slate-500">{group}</p>
              <div className="space-y-0.5">
                {links.map((n) => {
                  const active = n.href === path;
                  return (
                    <Link key={n.href} href={n.href} onClick={() => setOpen(false)} aria-current={active ? "page" : undefined}
                      className={`relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${active ? "bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"}`}>
                      {active && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r bg-teal-600" />}
                      <Icon d={match(n)?.[1] ?? P.list} />
                      <span className="truncate">{n.label}</span>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      <div className="flex min-h-screen flex-col md:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 backdrop-blur md:px-6 dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex min-w-0 items-center gap-3">
            <button className="rounded-lg border border-slate-200 p-2 md:hidden dark:border-slate-700" onClick={() => setOpen(true)} aria-label="Open menu">
              <Icon d={P.menu} />
            </button>
            <div className="min-w-0 leading-tight">
              <p className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">{current ? current.group || match(current)?.[2] || "General" : "FnF Stocks"}</p>
              <p className="truncate font-semibold">{current?.label ?? "Workspace"}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <RequestBell href={nav.find((n) => /requisition/i.test(n.href))?.href ?? "/requisitions"} />

            <Dropdown label="Theme" width="w-40" button={<Icon d={themeIcon} />}>
              {(close) => themes.map(([key, label, icon]) => (
                <button key={key} type="button" className={`${option} ${theme === key ? "font-semibold text-teal-700 dark:text-teal-300" : ""}`} onClick={() => { setTheme(key); close(); }}>
                  <Icon d={icon} />{label}{theme === key && <span className="ml-auto">✓</span>}
                </button>
              ))}
            </Dropdown>

            <Dropdown label="Account menu" width="w-64"
              button={<><Avatar name={user.name} /><span className="hidden max-w-[9rem] truncate font-medium sm:block">{user.name}</span></>}>
              {() => (
                <>
                  <div className="flex items-center gap-3 border-b border-slate-100 px-3 pb-3 pt-2 dark:border-slate-800">
                    <Avatar name={user.name} />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{user.name}</p>
                      <p className="truncate text-xs text-slate-500">{auth.currentUser?.email}</p>
                      <span className="mt-1 inline-block rounded bg-teal-100 px-1.5 text-xs font-medium capitalize text-teal-800 dark:bg-teal-950 dark:text-teal-300">{user.role}</span>
                    </div>
                  </div>
                  <button type="button" className={`${option} mt-1.5 text-red-600 dark:text-red-400`} onClick={logout}>
                    <Icon d={P.logout} />Log out
                  </button>
                </>
              )}
            </Dropdown>
          </div>
        </header>

        <main className="flex-1 p-4 md:p-6">{children}</main>
      </div>
    </div>
  );
}