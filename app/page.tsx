"use client";
import { useState } from "react";
import Link from "next/link";
import { collection, limit, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { InventoryItem, StockTransaction } from "@/types/inventory";

const taka = (n: number) => "৳" + Math.round(n).toLocaleString("en-BD");
const num = (n: number) => n.toLocaleString("en-BD");

type Status = "OUT" | "LOW" | "IN";
type Tab = "ALL" | Status;
const statusOf = (i: InventoryItem): Status => (i.current_stock <= 0 ? "OUT" : i.current_stock <= i.min_stock ? "LOW" : "IN");
const STATUS: Record<Status, { label: string; dot: string; text: string; order: number }> = {
  OUT: { label: "Out of stock", dot: "bg-rose-500", text: "text-rose-700 dark:text-rose-300", order: 0 },
  LOW: { label: "Low stock", dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-300", order: 1 },
  IN: { label: "In stock", dot: "bg-teal-500", text: "text-teal-700 dark:text-teal-300", order: 2 },
};
const TYPES = { SERIALIZED: ["Devices", "bg-teal-600"], LENGTH_BASED: ["Fiber / cable", "bg-teal-400"], QUANTITY_BASED: ["Accessories", "bg-teal-200"] } as const;
const ICONS = {
  box: "M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10",
  check: "M20 6 9 17l-5-5",
  alert: "M12 4 2 20h20zM12 10v4M12 17h.01",
  empty: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M6 6l12 12",
};
const card = "rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-500 dark:text-slate-400";

function Panel({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className={`${card} p-5`}>
      <h2 className="font-semibold">{title}</h2>
      {note && <p className={`text-sm ${muted}`}>{note}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

const Dot = ({ s }: { s: Status }) => (
  <span className={`inline-flex items-center gap-2 whitespace-nowrap text-sm font-medium ${STATUS[s].text}`}>
    <span className={`h-2 w-2 rounded-full ${STATUS[s].dot}`} />{STATUS[s].label}
  </span>
);

function Activity() {
  const tx = useQ<StockTransaction & { id: string }>(() => query(collection(db, "transactions"), orderBy("at", "desc"), limit(6)), "recent");
  return (
    <Panel title="Recent activity">
      {!tx.length && <p className={`text-sm ${muted}`}>No stock movement yet.</p>}
      <ol className="space-y-4 border-l border-slate-200 pl-4 dark:border-slate-800">
        {tx.map((t) => (
          <li key={t.id} className="relative flex justify-between gap-3 text-sm">
            <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white dark:ring-slate-900 ${t.qty < 0 ? "bg-rose-500" : "bg-teal-500"}`} />
            <span className="min-w-0">
              <span className="block truncate font-medium">{t.item_name}</span>
              <span className={`block text-xs ${muted}`}>{t.type.replace(/_/g, " ").toLowerCase()} by {t.by_name}, {new Date(t.at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
            </span>
            <b className="tabular-nums">{t.qty > 0 ? "+" : ""}{t.qty}</b>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

export default function Dashboard() {
  const { user, can } = useAuth();
  const items = useQ<InventoryItem>(() => collection(db, "items"), "items");
  const [tab, setTab] = useState<Tab>("ALL");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<"status" | "name" | "stock" | "value">("status");
  const showMoney = can("can_view_dashboard_financials");

  const count = (s: Status) => items.filter((i) => statusOf(i) === s).length;
  const counts: Record<Tab, number> = { ALL: items.length, IN: count("IN"), LOW: count("LOW"), OUT: count("OUT") };
  const value = (i: InventoryItem) => i.current_stock * i.avg_unit_cost;
  const totalValue = items.reduce((a, i) => a + value(i), 0);
  const pctOf = (n: number) => (items.length ? (n / items.length) * 100 : 0);
  const byName = (a: InventoryItem, b: InventoryItem) => a.name.localeCompare(b.name);
  const bySeverity = (a: InventoryItem, b: InventoryItem) => STATUS[statusOf(a)].order - STATUS[statusOf(b)].order || byName(a, b);
  const attention = items.filter((i) => statusOf(i) !== "IN").sort(bySeverity);

  const q = search.trim().toLowerCase();
  const rows = items
    .filter((i) => (tab === "ALL" || statusOf(i) === tab) && `${i.name} ${i.brand_model ?? ""} ${i.category}`.toLowerCase().includes(q))
    .sort(sort === "name" ? byName : sort === "stock" ? (a, b) => a.current_stock - b.current_stock : sort === "value" ? (a, b) => value(b) - value(a) : bySeverity);

  const kpis: [Tab, string, keyof typeof ICONS, string][] = [
    ["ALL", "Total products", "box", "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200"],
    ["IN", "In stock", "check", "bg-teal-50 text-teal-700 dark:bg-teal-950 dark:text-teal-300"],
    ["LOW", "Low stock", "alert", "bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"],
    ["OUT", "Out of stock", "empty", "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"],
  ];
  // Donut segments
  const a = pctOf(counts.IN), b = a + pctOf(counts.LOW);
  const donut = items.length ? `conic-gradient(#14b8a6 0 ${a}%, #f59e0b ${a}% ${b}%, #f43f5e ${b}% 100%)` : "conic-gradient(#94a3b8 0 100%)";

  return (
    <div className="space-y-5 text-slate-900 dark:text-slate-100">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Inventory overview</h1>
          <p className={`text-sm ${muted}`}>{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}{user?.name ? `. Signed in as ${user.name}.` : ""}</p>
        </div>
        {can("can_record_purchase") && <Link href="/purchases" className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700">Record purchase</Link>}
      </header>

      {showMoney && (
        <section className="rounded-xl bg-slate-900 p-6 text-white dark:border dark:border-teal-900 dark:bg-teal-950/40">
          <p className="text-sm text-slate-300">Total stock value</p>
          <p className="text-4xl font-semibold tabular-nums tracking-tight">{taka(totalValue)}</p>
          <div className="mt-5 flex h-2.5 overflow-hidden rounded-full bg-white/10">
            {Object.entries(TYPES).map(([k, [, color]]) => (
              <div key={k} className={color} style={{ width: `${totalValue ? (items.filter((i) => i.tracking === k).reduce((s, i) => s + value(i), 0) / totalValue) * 100 : 0}%` }} />
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-8 gap-y-2 text-sm">
            {Object.entries(TYPES).map(([k, [label, color]]) => (
              <span key={k} className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-sm ${color}`} /><span className="text-slate-300">{label}</span><b className="tabular-nums">{taka(items.filter((i) => i.tracking === k).reduce((s, i) => s + value(i), 0))}</b></span>
            ))}
          </div>
        </section>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(([k, label, icon, tone]) => (
          <button key={k} onClick={() => setTab(k)} aria-pressed={tab === k} className={`${card} flex items-center gap-4 p-4 text-left transition hover:border-teal-500 ${tab === k ? "!border-teal-600 ring-1 ring-teal-600" : ""}`}>
            <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg ${tone}`}>
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[icon]} /></svg>
            </span>
            <span><span className={`block text-sm ${muted}`}>{label}</span><span className="text-2xl font-semibold tabular-nums">{counts[k]}</span></span>
          </button>
        ))}
      </div>

      <div className="grid items-start gap-5 xl:grid-cols-[1fr_340px]">
        <section className={`${card} min-w-0 overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
            <div><h2 className="font-semibold">Current stock</h2><p className={`text-sm ${muted}`}>{rows.length} of {items.length} products</p></div>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search products" aria-label="Search products" className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600 sm:w-56 dark:border-slate-700 dark:bg-slate-950" />
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort by" className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950">
                <option value="status">Urgent first</option><option value="name">Name</option><option value="stock">Lowest stock</option>{showMoney && <option value="value">Highest value</option>}
              </select>
            </div>
          </div>
          {!rows.length ? (
            <p className={`py-12 text-center text-sm ${muted}`}>{items.length ? "No products match this filter." : "No products yet. Add items from the Items page."}</p>
          ) : (
            <div className="max-h-[36rem] overflow-auto">
              <table className="w-full text-left text-sm">
                <thead className={`sticky top-0 bg-slate-50 dark:bg-slate-800 ${muted}`}>
                  <tr>{["Product", "Available", "Alert at", "Status", ...(showMoney ? ["Value"] : [])].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}</tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.map((i) => (
                    <tr key={i.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                      <td className="min-w-[13rem] px-4 py-3"><span className="block font-medium">{i.name}</span><span className={`block text-xs ${muted}`}>{[i.brand_model, i.category].filter(Boolean).join(", ")}</span></td>
                      <td className="whitespace-nowrap px-4 font-semibold tabular-nums">{num(i.current_stock)} {i.unit}</td>
                      <td className={`whitespace-nowrap px-4 tabular-nums ${muted}`}>{num(i.min_stock)} {i.unit}</td>
                      <td className="px-4"><Dot s={statusOf(i)} /></td>
                      {showMoney && <td className="whitespace-nowrap px-4 tabular-nums">{taka(value(i))}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="space-y-5">
          <Panel title="Stock health">
            <div className="flex items-center gap-5">
              <div className="grid h-28 w-28 shrink-0 place-items-center rounded-full" style={{ background: donut }}>
                <div className="grid h-20 w-20 place-items-center rounded-full bg-white text-xl font-semibold dark:bg-slate-900">{Math.round(a)}%</div>
              </div>
              <ul className="flex-1 space-y-2">
                {(["IN", "LOW", "OUT"] as const).map((s) => <li key={s} className="flex justify-between gap-2"><Dot s={s} /><b className="text-sm tabular-nums">{counts[s]}</b></li>)}
              </ul>
            </div>
          </Panel>
          <Panel title="Needs restocking" note={attention.length ? `${attention.length} products at or below alert level` : undefined}>
            {!attention.length && <p className={`text-sm ${muted}`}>Nothing to restock.</p>}
            <ul className="space-y-3 text-sm">
              {attention.slice(0, 5).map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-3">
                  <span className="min-w-0"><span className="block truncate font-medium">{i.name}</span><span className={`block text-xs ${muted}`}>Alert at {num(i.min_stock)} {i.unit}</span></span>
                  <b className={`whitespace-nowrap tabular-nums ${STATUS[statusOf(i)].text}`}>{num(i.current_stock)} {i.unit}</b>
                </li>
              ))}
            </ul>
          </Panel>
          {can("can_view_full_ledger") && <Activity />}
        </aside>
      </div>
    </div>
  );
}