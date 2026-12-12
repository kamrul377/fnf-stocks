"use client";

import { useState } from "react";
import { collection, doc, limit, orderBy, query, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { InventoryItem, StockTransaction } from "@/types/inventory";
import { Need, btn2, inp, taka } from "@/components/ui";

type Tx = StockTransaction & { id: string };
const MAX = 1000, PAGE = 25;

const TYPES: Record<string, { label: string; style: string }> = {
  PURCHASE: { label: "Purchase", style: "bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300" },
  WITHDRAW: { label: "Withdraw", style: "bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300" },
  REQUEST_FULFILLED: { label: "Request issued", style: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  RETURN: { label: "Return", style: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300" },
  ADJUSTMENT: { label: "Adjustment", style: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300" },
};
const card = "rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-500 dark:text-slate-400";

const Badge = ({ type }: { type: string }) => (
  <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${TYPES[type]?.style ?? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"}`}>
    {TYPES[type]?.label ?? type}
  </span>
);
const ref = (t: Tx) => t.reference || t.invoice_no || "";
const when = (at: number) => new Date(at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

export default function LedgerPage() {
  // The query lives in a child so it only runs after the permission check passes
  return <Need p="can_view_full_ledger"><Ledger /></Need>;
}

function Ledger() {
  const { user, can } = useAuth();
  const isAdmin = user?.role === "admin"; // Firestore rules allow delete for admin only
  const showMoney = can("can_view_dashboard_financials");
  const tx = useQ<Tx>(() => query(collection(db, "transactions"), orderBy("at", "desc"), limit(MAX)), "t");
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");

  const [f, setF] = useState({ q: "", type: "", by: "", from: "", to: "" });
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<string[]>([]);
  const [open, setOpen] = useState<Tx | null>(null);
  const [confirm, setConfirm] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const change = (patch: Partial<typeof f>) => { setF({ ...f, ...patch }); setPage(0); setSelected([]); };
  const unit = (t: Tx) => items.find((i) => i.id === t.item_id)?.unit ?? "";
  const users = Array.from(new Set(tx.map((t) => t.by_name).filter(Boolean))).sort();

  const q = f.q.trim().toLowerCase();
  const from = f.from ? new Date(`${f.from}T00:00:00`).getTime() : 0;
  const to = f.to ? new Date(`${f.to}T23:59:59.999`).getTime() : Infinity;
  // Everything except the type filter, so the type tabs can show counts
  const base = tx.filter((t) =>
    t.at >= from && t.at <= to && (!f.by || t.by_name === f.by) &&
    [t.item_name, t.reference, t.invoice_no, t.note, t.by_name, ...(t.serials ?? [])].join(" ").toLowerCase().includes(q));
  const rows = f.type ? base.filter((t) => t.type === f.type) : base;

  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * PAGE, (current + 1) * PAGE);
  const allSelected = visible.length > 0 && visible.every((t) => selected.includes(t.id));
  const picked = selected.filter((id) => rows.some((t) => t.id === id));
  const purchaseValue = rows.reduce((s, t) => s + (t.type === "PURCHASE" ? Number(t.qty) * Number(t.unit_cost || 0) : 0), 0);

  const remove = async () => {
    if (!confirm) return;
    setBusy(true); setError("");
    try {
      for (let i = 0; i < confirm.length; i += 450) {
        const batch = writeBatch(db);
        confirm.slice(i, i + 450).forEach((id) => batch.delete(doc(db, "transactions", id)));
        await batch.commit();
      }
      setSelected([]); setOpen(null); setConfirm(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusy(false);
    }
  };

  const exportCsv = () => {
    const cell = (v: unknown) => { const s = String(v ?? ""); return `"${(/^[=+@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
    const data = [["Date", "Type", "Item", "Qty", "Unit", "Serials", "Reference", "Invoice", "Note", "By"],
      ...rows.map((t) => [when(t.at), TYPES[t.type]?.label ?? t.type, t.item_name, t.qty, unit(t), (t.serials ?? []).join(" "), t.reference, t.invoice_no, t.note, t.by_name])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + data.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
    a.download = `ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const stats: [string, string | number][] = [
    ["Entries", rows.length],
    ["Stock in (purchases)", rows.filter((t) => t.type === "PURCHASE").length],
    ["Stock out (issues)", rows.filter((t) => t.type === "WITHDRAW" || t.type === "REQUEST_FULFILLED").length],
    showMoney ? ["Purchase value", taka(purchaseValue)] : ["Returns", rows.filter((t) => t.type === "RETURN").length],
  ];
  const qty = (t: Tx) => (
    <b className={`whitespace-nowrap tabular-nums ${t.qty > 0 ? "text-teal-700 dark:text-teal-400" : t.qty < 0 ? "text-rose-600 dark:text-rose-400" : ""}`}>
      {t.qty > 0 ? "+" : ""}{t.qty} <span className="text-xs font-normal">{unit(t)}</span>
    </b>
  );

  return (
    <div className="space-y-5 text-slate-900 dark:text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Stock ledger</h1>
          <p className={`text-sm ${muted}`}>Every stock movement, newest first. Showing up to the latest {MAX} entries.</p>
        </div>
        <button onClick={exportCsv} disabled={!rows.length} className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40">Export CSV</button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map(([label, value]) => (
          <div key={label} className={`${card} p-4`}><p className={`text-sm ${muted}`}>{label}</p><p className="text-2xl font-semibold tabular-nums">{value}</p></div>
        ))}
      </div>

      <div className={`${card} space-y-3 p-3`}>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[1fr_auto_auto_auto]">
          <input className={inp} placeholder="Search item, serial, reference, invoice or note" aria-label="Search" value={f.q} onChange={(e) => change({ q: e.target.value })} />
          <select className={inp} aria-label="User" value={f.by} onChange={(e) => change({ by: e.target.value })}>
            <option value="">All users</option>{users.map((u) => <option key={u}>{u}</option>)}
          </select>
          <label className={`flex items-center gap-2 text-sm ${muted}`}>From<input type="date" className={inp} value={f.from} onChange={(e) => change({ from: e.target.value })} /></label>
          <label className={`flex items-center gap-2 text-sm ${muted}`}>To<input type="date" className={inp} value={f.to} onChange={(e) => change({ to: e.target.value })} /></label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[["", "All"], ...Object.entries(TYPES).map(([k, v]) => [k, v.label])].map(([k, label]) => (
            <button key={k} onClick={() => change({ type: k })} aria-pressed={f.type === k}
              className={`rounded-full border px-3 py-1 text-sm ${f.type === k ? "border-teal-600 bg-teal-600 text-white" : "border-slate-300 dark:border-slate-700"}`}>
              {label} <span className="text-xs opacity-70">{k ? base.filter((t) => t.type === k).length : base.length}</span>
            </button>
          ))}
          {Object.values(f).some(Boolean) && <button onClick={() => change({ q: "", type: "", by: "", from: "", to: "" })} className="text-sm font-medium text-teal-700 dark:text-teal-400">Reset filters</button>}
        </div>
      </div>

      {isAdmin && picked.length > 0 && (
        <div className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-2 text-sm dark:bg-rose-950/40">
          <span>{picked.length} selected</span>
          <button onClick={() => setConfirm(picked)} className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white">Delete selected</button>
        </div>
      )}

      <div className={`${card} overflow-x-auto`}>
        <table className="w-full text-left text-sm">
          <thead className={`border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-800/50 ${muted}`}>
            <tr>
              {isAdmin && <th className="w-10 p-3"><input type="checkbox" aria-label="Select this page" className="accent-teal-600" checked={allSelected} onChange={() => setSelected(allSelected ? [] : visible.map((t) => t.id))} /></th>}
              {["Date", "Type", "Item", "Quantity", "Reference", "By"].map((h) => <th key={h} className="p-3 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {visible.map((t) => (
              <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                {isAdmin && <td className="p-3"><input type="checkbox" aria-label={`Select ${t.item_name}`} className="accent-teal-600" checked={selected.includes(t.id)} onChange={() => setSelected(selected.includes(t.id) ? selected.filter((i) => i !== t.id) : [...selected, t.id])} /></td>}
                <td className={`whitespace-nowrap p-3 ${muted}`}>{when(t.at)}</td>
                <td className="p-3"><Badge type={t.type} /></td>
                <td className="min-w-[12rem] p-3"><button onClick={() => setOpen(t)} className="text-left font-medium hover:text-teal-600">{t.item_name}</button></td>
                <td className="p-3">{qty(t)}</td>
                <td className="p-3">{ref(t) || <span className={muted}>None</span>}</td>
                <td className="whitespace-nowrap p-3">{t.by_name}</td>
              </tr>
            ))}
            {!visible.length && <tr><td colSpan={isAdmin ? 7 : 6} className={`py-12 text-center ${muted}`}>No ledger entries found.</td></tr>}
          </tbody>
        </table>
      </div>

      <div className={`flex items-center justify-between text-sm ${muted}`}>
        <span>Page {current + 1} of {pages}</span>
        <div className="flex gap-2">
          <button className={btn2} disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
          <button className={btn2} disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
        </div>
      </div>

      {open && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/60" onClick={() => setOpen(null)}>
          <aside onClick={(e) => e.stopPropagation()} className="h-full w-full max-w-md space-y-4 overflow-y-auto bg-white p-5 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div><h3 className="text-lg font-semibold">{open.item_name}</h3><Badge type={open.type} /></div>
              <button onClick={() => setOpen(null)} aria-label="Close" className="px-2">✕</button>
            </div>
            <dl className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
              {([["Date", when(open.at)], ["Quantity", qty(open)], ["Reference", open.reference], ["Invoice", open.invoice_no],
                ["Unit cost", showMoney && open.unit_cost ? taka(open.unit_cost) : ""], ["Recorded by", open.by_name], ["Note", open.note]] as [string, React.ReactNode][])
                .filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-2"><dt className={muted}>{k}</dt><dd className="text-right">{v}</dd></div>
                ))}
            </dl>
            {!!open.serials?.length && (
              <div><h4 className="mb-2 text-sm font-semibold">Serial numbers ({open.serials.length})</h4>
                <ul className="space-y-1 font-mono text-sm">{open.serials.map((s) => <li key={s}>{s}</li>)}</ul></div>
            )}
            {isAdmin && <button className={`${btn2} text-rose-600`} onClick={() => setConfirm([open.id])}>Delete entry</button>}
          </aside>
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4">
          <div role="alertdialog" className={`${card} w-full max-w-sm space-y-3 p-5`}>
            <h3 className="font-semibold">Delete {confirm.length} {confirm.length === 1 ? "entry" : "entries"}?</h3>
            <p className={`text-sm ${muted}`}>This removes the audit record permanently. Stock quantities will not change.</p>
            {error && <p role="alert" className="text-sm text-rose-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button className={btn2} disabled={busy} onClick={() => { setConfirm(null); setError(""); }}>Cancel</button>
              <button className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete"}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}