// "use client";
// import { collection, doc, setDoc, writeBatch } from "firebase/firestore";
// import { db } from "@/lib/firebase";
// import { useQ, useAction } from "@/lib/hooks";
// import { useAuth } from "@/components/AuthProvider";
// import { Card, Msg, btn } from "@/components/ui";
// import { CATALOG, DEFAULT_PERMS } from "@/lib/catalog";
// import { InventoryItem, PERMISSION_KEYS, Role } from "@/types/inventory";

// const ROLES: Role[] = ["admin", "manager", "noc", "support", "technician"];
// export default function Permissions() {
//   const { user } = useAuth(); const { msg, run } = useAction();
//   const settings = useQ<any>(() => collection(db, "settings"), "s");
//   const items = useQ<InventoryItem>(() => collection(db, "items"), "i");
//   const cur = settings.find(s => s.id === "role_permissions") ?? DEFAULT_PERMS;
//   const isAdmin = user?.role === "admin";
//   const toggle = (r: Role, k: string, v: boolean) =>
//     run(() => setDoc(doc(db, "settings", "role_permissions"), { [r]: { ...(cur[r] ?? DEFAULT_PERMS[r]), [k]: v } }, { merge: true }), "Saved");
//   const seedPerms = () => run(() => setDoc(doc(db, "settings", "role_permissions"), DEFAULT_PERMS), "Default permissions saved");
//   const seedItems = () => run(async () => {
//     const have = new Set(items.map(i => i.name)); const b = writeBatch(db); let n = 0;
//     for (const [name, category, unit, tracking, min_stock] of CATALOG) {
//       if (have.has(name)) continue; const ref = doc(collection(db, "items"));
//       b.set(ref, { id: ref.id, name, brand_model: "", category, unit, tracking, min_stock, current_stock: 0, avg_unit_cost: 0 }); n++;
//     }
//     await b.commit(); if (!n) throw new Error("Catalog already seeded");
//   }, "Catalog seeded");
//   return (<div className="space-y-6">
//     <Card title="Access & Permissions Matrix">
//       {!isAdmin && <p className="text-sm text-slate-500">View only. Only admin can change permissions.</p>}
//       <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-slate-500"><th className="py-1">Permission</th>{ROLES.map(r => <th key={r} className="capitalize px-2">{r}</th>)}</tr></thead>
//         <tbody>{PERMISSION_KEYS.map(k => <tr key={k} className="border-t border-slate-100 dark:border-slate-800"><td className="py-2 font-mono text-xs">{k}</td>
//           {ROLES.map(r => <td key={r} className="px-2"><input type="checkbox" checked={r === "admin" ? true : !!cur[r]?.[k]} disabled={!isAdmin || r === "admin"} onChange={e => toggle(r, k, e.target.checked)} /></td>)}</tr>)}</tbody></table></div>
//       <Msg m={msg} />
//     </Card>
//     {isAdmin && <Card title="Setup tools"><div className="flex flex-wrap gap-2">
//       <button className={btn} onClick={seedPerms}>Save default permissions</button>
//       <button className={btn} onClick={seedItems}>Seed ISP item catalog</button></div></Card>}
//   </div>);
// }


"use client";
import { useState } from "react";
import { collection, doc, setDoc, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ, useAction } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { Msg } from "@/components/ui";
import { CATALOG, DEFAULT_PERMS } from "@/lib/catalog";
import { InventoryItem, PERMISSION_KEYS, Role } from "@/types/inventory";

const ROLES: Role[] = ["admin", "manager", "noc", "support", "technician"];
const ROLE_NAME: Record<string, string> = { admin: "Admin", manager: "Manager", noc: "NOC", support: "Support", technician: "Technician" };
const INFO: Record<string, [string, string]> = {
  can_create_users: ["Manage staff", "Create staff accounts"],
  can_create_edit_items: ["Manage items", "Add, edit and delete items"],
  can_record_purchase: ["Record purchases", "Add purchased stock"],
  can_manage_suppliers: ["Manage suppliers", "Add and edit suppliers"],
  can_direct_withdraw: ["Issue stock", "Hand out stock without a requisition"],
  can_request_stock: ["Request stock", "Submit requisitions"],
  can_approve_requests: ["Approve requests", "Approve or reject requisitions"],
  can_manage_rma_returns: ["Receive returns", "Receive from field and handle RMA"],
  can_view_full_ledger: ["View ledger", "See every stock movement"],
  can_view_dashboard_financials: ["View money values", "See costs and stock value"],
};
const label = (k: string) => INFO[k]?.[0] ?? k.replace(/^can_/, "").replace(/_/g, " ");

const card = "rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-500 dark:text-slate-400";
const primary = "rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700";
const ghost = "rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800";

export default function Permissions() {
  const { user } = useAuth();
  const { msg, run } = useAction();
  const settings = useQ<any>(() => collection(db, "settings"), "s");
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");
  const [confirmReset, setConfirmReset] = useState(false);
  const saved = settings.find((s) => s.id === "role_permissions");
  const cur: any = saved ?? DEFAULT_PERMS;
  const isAdmin = user?.role === "admin";
  const has = (r: Role, k: string) => r === "admin" || !!cur[r]?.[k];

  const toggle = (r: Role, k: string, v: boolean) => {
    const role = { ...(cur[r] ?? (DEFAULT_PERMS as any)[r]), [k]: v };
    // On the very first save, store every role so none is left without permissions
    const data = saved ? { [r]: role } : { ...DEFAULT_PERMS, [r]: role };
    run(() => setDoc(doc(db, "settings", "role_permissions"), data, { merge: true }), `${ROLE_NAME[r]} permissions saved`);
  };
  const resetPerms = () => {
    setConfirmReset(false);
    run(() => setDoc(doc(db, "settings", "role_permissions"), DEFAULT_PERMS), "Default permissions restored");
  };
  const seedItems = () => run(async () => {
    const have = new Set(items.map((i) => i.name));
    const b = writeBatch(db);
    let n = 0;
    for (const [name, category, unit, tracking, min_stock] of CATALOG) {
      if (have.has(name)) continue;
      const ref = doc(collection(db, "items"));
      b.set(ref, { id: ref.id, name, brand_model: "", category, unit, tracking, min_stock, current_stock: 0, avg_unit_cost: 0 });
      n++;
    }
    if (!n) throw new Error("Catalog is already added");
    await b.commit();
  }, "Item catalog added");

  return (
    <div className="space-y-4 text-slate-900 dark:text-slate-100">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Access and permissions</h1>
        <p className={`text-sm ${muted}`}>{isAdmin ? "Choose what each role can do. Changes save immediately." : "View only. Only an admin can change permissions."}</p>
      </div>
      <Msg m={msg} />

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full text-sm">
          <thead className="bg-slate-50 dark:bg-slate-800/60">
            <tr>
              <th className="min-w-[16rem] px-4 py-3 text-left font-semibold">Permission</th>
              {ROLES.map((r) => (
                <th key={r} className="border-l border-slate-200 px-4 py-3 font-semibold dark:border-slate-800">
                  {ROLE_NAME[r]}
                  <span className={`block text-xs font-normal ${muted}`}>{PERMISSION_KEYS.filter((k) => has(r, k)).length} of {PERMISSION_KEYS.length}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMISSION_KEYS.map((k) => (
              <tr key={k} className="border-t border-slate-200 even:bg-slate-50/70 hover:bg-teal-50 dark:border-slate-800 dark:even:bg-slate-800/30 dark:hover:bg-teal-950/40">
                <td className="px-4 py-3">
                  <span className="block font-semibold capitalize">{label(k)}</span>
                  <span className={`text-xs ${muted}`}>{INFO[k]?.[1] ?? k}</span>
                </td>
                {ROLES.map((r) => {
                  const on = has(r, k), locked = !isAdmin || r === "admin";
                  return (
                    <td key={r} className="border-l border-slate-200 px-4 text-center dark:border-slate-800">
                      <button type="button" role="switch" aria-checked={on} aria-label={`${label(k)} for ${ROLE_NAME[r]}`} disabled={locked} onClick={() => toggle(r, k, !on)}
                        className={`relative inline-block h-6 w-11 rounded-full transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${on ? "bg-teal-600" : "bg-slate-300 dark:bg-slate-700"}`}>
                        <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : ""}`} />
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isAdmin && (
        <section className={`${card} space-y-3 p-5`}>
          <div><h2 className="font-semibold">Setup tools</h2><p className={`text-sm ${muted}`}>The catalog adds only items that do not exist yet.</p></div>
          {confirmReset ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm">Replace all your changes with the default permissions?</p>
              <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white" onClick={resetPerms}>Yes, restore</button>
              <button className={ghost} onClick={() => setConfirmReset(false)}>Cancel</button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button className={primary} onClick={seedItems}>Add ISP item catalog</button>
              <button className={ghost} onClick={() => setConfirmReset(true)}>Restore default permissions</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}