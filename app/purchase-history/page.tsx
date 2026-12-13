"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { collection, limit, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { canViewPurchaseHistory } from "@/lib/nav";
import { InventoryItem, StockTransaction } from "@/types/inventory";
import { btn2, inp, taka } from "@/components/ui";

type Tx = StockTransaction & { id: string };
type View = "entries" | "item" | "supplier" | "month";
type SortKey = "new" | "old" | "name" | "qty" | "total" | "cost";
type Range = "all" | "today" | "7d" | "30d" | "month" | "last" | "year" | "custom";
type Flag = "" | "nocost" | "serial" | "noref";
type Group = { key: string; name: string; sub: string; entries: number; qty: number; spend: number; last: number };

const MAX = 5000;
const card = "rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-500 dark:text-slate-400";
const link = "font-semibold text-teal-700 hover:underline dark:text-teal-400";
const th = "p-3 text-xs font-semibold uppercase tracking-wide";
const rowHover = "cursor-pointer transition-colors hover:bg-teal-50/70 focus:bg-teal-50 focus:outline-none dark:hover:bg-teal-950/30 dark:focus:bg-teal-950/40";

const day = (at: number) => new Date(at).toLocaleDateString("en-GB", { dateStyle: "medium" });
const clock = (at: number) => new Date(at).toLocaleTimeString("en-GB", { timeStyle: "short" });
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const monthKey = (at: number) => ymd(new Date(at)).slice(0, 7);
const monthName = (key: string) => new Date(`${key}-01T00:00:00`).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
const num = (n: number) => n.toLocaleString();
const cost = (t: Tx) => Number(t.unit_cost || 0);
const total = (t: Tx) => Number(t.qty) * cost(t);
const refOf = (t: Tx) => t.invoice_no || t.reference || "";
const supplier = (t: Tx) => String((t as any).supplier_name ?? (t as any).supplier ?? "");
const money = (n: number) => (n ? taka(n) : "—");

const RANGES: [Range, string][] = [["all", "All time"], ["today", "Today"], ["7d", "7 days"], ["30d", "30 days"], ["month", "This month"], ["last", "Last month"], ["year", "This year"]];

function rangeDates(r: Range): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth(), d = now.getDate();
  const to = ymd(now);
  if (r === "today") return { from: to, to };
  if (r === "7d") return { from: ymd(new Date(y, m, d - 6)), to };
  if (r === "30d") return { from: ymd(new Date(y, m, d - 29)), to };
  if (r === "month") return { from: ymd(new Date(y, m, 1)), to };
  if (r === "last") return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
  if (r === "year") return { from: ymd(new Date(y, 0, 1)), to };
  return { from: "", to: "" };
}

const EMPTY = { q: "", item: "", category: "", supplier: "", by: "", from: "", to: "", flag: "" as Flag };

export default function PurchaseHistoryPage() {
  const { user, perms } = useAuth();
  if (!user) return null;
  if (!canViewPurchaseHistory(user.role, perms))
    return <div className={`${card} p-8 text-center`}><p className="font-semibold">No access</p><p className={`text-sm ${muted}`}>Ask an admin to turn on “View purchase history” for your role.</p></div>;
  // The query lives in a child so it only runs after the permission check passes
  return <History />;
}

function History() {
  const { can } = useAuth();
  const showMoney = can("can_view_dashboard_financials");
  const tx = useQ<Tx>(() => query(collection(db, "transactions"), where("type", "==", "PURCHASE"), limit(MAX)), "purchases");
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");

  const [f, setF] = useState(EMPTY);
  const [range, setRange] = useState<Range>("all");
  const [sort, setSort] = useState<SortKey>("new");
  const [view, setView] = useState<View>("entries");
  const [size, setSize] = useState(25);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const search = useRef<HTMLInputElement>(null);

  const itemMap = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const unit = (t: Tx) => itemMap.get(t.item_id)?.unit ?? "";
  const category = (t: Tx) => itemMap.get(t.item_id)?.category ?? "";

  const change = (patch: Partial<typeof EMPTY>) => { setF((old) => ({ ...old, ...patch })); setPage(0); };
  const pickRange = (r: Range) => { setRange(r); change(rangeDates(r)); };
  const reset = () => { setF(EMPTY); setRange("all"); setPage(0); };
  const drill = (patch: Partial<typeof EMPTY>) => { change(patch); setView("entries"); };

  // "/" jumps to search, Esc closes the details panel
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenId(null);
      const typing = /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName);
      if (e.key === "/" && !typing) { e.preventDefault(); search.current?.focus(); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);

  const options = useMemo(() => {
    const uniq = (a: string[]) => Array.from(new Set(a.filter(Boolean))).sort((x, y) => x.localeCompare(y));
    return {
      items: Array.from(new Map(tx.map((t) => [t.item_id, t.item_name])).entries()).sort((a, b) => a[1].localeCompare(b[1])),
      categories: uniq(tx.map((t) => itemMap.get(t.item_id)?.category ?? "")),
      suppliers: uniq(tx.map(supplier)),
      buyers: uniq(tx.map((t) => t.by_name)),
    };
  }, [tx, itemMap]);

  const rows = useMemo(() => {
    const words = f.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const from = f.from ? new Date(`${f.from}T00:00:00`).getTime() : 0;
    const to = f.to ? new Date(`${f.to}T23:59:59.999`).getTime() : Infinity;
    const out = tx.filter((t) => {
      if (t.at < from || t.at > to) return false;
      if (f.item && t.item_id !== f.item) return false;
      if (f.category && category(t) !== f.category) return false;
      if (f.supplier && supplier(t) !== f.supplier) return false;
      if (f.by && t.by_name !== f.by) return false;
      if (f.flag === "nocost" && cost(t)) return false;
      if (f.flag === "serial" && !t.serials?.length) return false;
      if (f.flag === "noref" && refOf(t)) return false;
      const text = [t.item_name, t.reference, t.invoice_no, t.note, t.by_name, supplier(t), category(t), ...(t.serials ?? [])].join(" ").toLowerCase();
      return words.every((w) => text.includes(w));
    });
    const by: Record<SortKey, (a: Tx, b: Tx) => number> = {
      new: (a, b) => b.at - a.at,
      old: (a, b) => a.at - b.at,
      name: (a, b) => a.item_name.localeCompare(b.item_name),
      qty: (a, b) => Number(b.qty) - Number(a.qty),
      total: (a, b) => total(b) - total(a),
      cost: (a, b) => cost(b) - cost(a),
    };
    return out.sort(by[sort]);
  }, [tx, itemMap, f, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  const totalQty = rows.reduce((s, t) => s + Number(t.qty), 0);
  const totalSpend = rows.reduce((s, t) => s + total(t), 0);

  const groups = useMemo(() => {
    if (view === "entries") return [];
    const m = new Map<string, Group>();
    rows.forEach((t) => {
      const key = view === "item" ? t.item_id : view === "supplier" ? supplier(t) : monthKey(t.at);
      const e = m.get(key) ?? {
        key,
        name: view === "item" ? t.item_name : view === "supplier" ? key || "No supplier" : monthName(key),
        sub: view === "item" ? category(t) : "",
        entries: 0, qty: 0, spend: 0, last: 0,
      };
      e.entries++; e.qty += Number(t.qty); e.spend += total(t); e.last = Math.max(e.last, t.at);
      m.set(key, e);
    });
    const list = Array.from(m.values());
    if (view === "month") return list.sort((a, b) => b.key.localeCompare(a.key));
    return list.sort((a, b) => (showMoney ? b.spend - a.spend : 0) || b.qty - a.qty);
  }, [rows, view, itemMap, showMoney]); // eslint-disable-line react-hooks/exhaustive-deps
  const peak = Math.max(1, ...groups.map((g) => (showMoney ? g.spend : g.qty)));

  // Month comparison uses all purchases, not the filtered list
  const insight = useMemo(() => {
    const thisKey = monthKey(Date.now());
    const now = new Date();
    const lastKey = monthKey(new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime());
    const sum = (k: string) => tx.filter((t) => monthKey(t.at) === k).reduce((s, t) => s + (showMoney ? total(t) : Number(t.qty)), 0);
    return { now: sum(thisKey), prev: sum(lastKey), noCost: tx.filter((t) => !cost(t)).length };
  }, [tx, showMoney]);
  const diff = insight.prev ? Math.round(((insight.now - insight.prev) / insight.prev) * 100) : null;

  const pages = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, pages - 1);
  const visible = rows.slice(current * size, (current + 1) * size);

  const open = tx.find((t) => t.id === openId) ?? null;
  const pos = rows.findIndex((t) => t.id === openId);
  const past = useMemo(() => (open ? tx.filter((t) => t.item_id === open.item_id).sort((a, b) => b.at - a.at) : []), [tx, open]);
  const priced = past.filter(cost);
  const previous = open ? past.find((t) => t.at < open.at && cost(t)) : undefined;
  const priceChange = open && previous && cost(open) ? ((cost(open) - cost(previous)) / cost(previous)) * 100 : null;

  const copy = async (label: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopied(label); setTimeout(() => setCopied(""), 1500); } catch {}
  };

  const exportCsv = () => {
    const cell = (v: unknown) => { const s = String(v ?? ""); return `"${(/^[=+@-]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
    const head = ["Date", "Time", "Item", "Category", "Qty", "Unit", ...(showMoney ? ["Unit cost", "Total"] : []), "Supplier", "Invoice", "Reference", "Serials", "Note", "Purchased by"];
    const data = [head, ...rows.map((t) => [day(t.at), clock(t.at), t.item_name, category(t), t.qty, unit(t),
      ...(showMoney ? [cost(t), total(t)] : []), supplier(t), t.invoice_no, t.reference, (t.serials ?? []).join(" "), t.note, t.by_name])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + data.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
    a.download = `purchase-history-${ymd(new Date())}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const stats: { label: string; value: string; hint: string; accent: string; active: boolean; go: () => void }[] = [
    { label: "Purchases", value: num(rows.length), hint: "Show all entries", accent: "bg-slate-400", active: false, go: () => { reset(); setView("entries"); } },
    { label: "Total quantity", value: num(totalQty), hint: "See item wise", accent: "bg-teal-500", active: view === "item", go: () => setView("item") },
    showMoney
      ? { label: "Total spent", value: taka(totalSpend), hint: "See month wise", accent: "bg-amber-500", active: view === "month", go: () => setView("month") }
      : { label: "Suppliers", value: num(options.suppliers.length), hint: "See supplier wise", accent: "bg-amber-500", active: view === "supplier", go: () => setView("supplier") },
    { label: "This month", value: showMoney ? taka(insight.now) : num(insight.now),
      hint: diff === null ? "No purchase last month" : `${diff >= 0 ? "▲" : "▼"} ${Math.abs(diff)}% vs last month`,
      accent: "bg-sky-500", active: range === "month", go: () => { pickRange(range === "month" ? "all" : "month"); setView("entries"); } },
    { label: "Missing cost", value: num(insight.noCost), hint: insight.noCost ? "Click to check them" : "All entries have cost", accent: "bg-rose-500",
      active: f.flag === "nocost", go: () => { setRange("all"); drill({ ...EMPTY, flag: f.flag === "nocost" ? "" : "nocost" }); } },
  ].filter((s) => showMoney || s.label !== "Missing cost");

  const chips: [string, () => void][] = [];
  if (f.q) chips.push([`Search: ${f.q}`, () => change({ q: "" })]);
  if (f.from || f.to) chips.push([`Date: ${f.from || "start"} → ${f.to || "today"}`, () => pickRange("all")]);
  if (f.item) chips.push([`Item: ${options.items.find(([id]) => id === f.item)?.[1]}`, () => change({ item: "" })]);
  if (f.category) chips.push([`Category: ${f.category}`, () => change({ category: "" })]);
  if (f.supplier) chips.push([`Supplier: ${f.supplier}`, () => change({ supplier: "" })]);
  if (f.by) chips.push([`By: ${f.by}`, () => change({ by: "" })]);
  if (f.flag) chips.push([{ nocost: "Missing cost", serial: "With serials", noref: "No invoice/ref" }[f.flag], () => change({ flag: "" })]);
  const advanced = [f.item, f.category, f.supplier, f.by, f.flag, range === "custom" ? "x" : ""].filter(Boolean).length;

  const press = (go: () => void) => ({ tabIndex: 0, onClick: go, onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter") go(); } });

  return (
    <div className="space-y-4 text-slate-900 dark:text-slate-100">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Purchase history</h1>
          <p className={`text-sm ${muted}`}>
            {tx.length ? `${num(tx.length)} purchases · last one on ${day(Math.max(...tx.map((t) => t.at)))}` : "No purchases recorded yet"}
            {tx.length >= MAX && ` · only ${num(MAX)} entries are loaded`}
          </p>
        </div>
        <button onClick={exportCsv} disabled={!rows.length} className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-700 disabled:opacity-40">
          <span aria-hidden="true">⭳</span>Export CSV ({num(rows.length)})
        </button>
      </div>

      <div className={`grid grid-cols-2 gap-3 md:grid-cols-3 ${stats.length === 5 ? "xl:grid-cols-5" : "xl:grid-cols-4"}`}>
        {stats.map((s) => (
          <button key={s.label} type="button" onClick={s.go} aria-pressed={s.active}
            className={`${card} group relative overflow-hidden p-4 text-left transition hover:-translate-y-0.5 hover:border-teal-500 hover:shadow-md ${s.active ? "!border-teal-600 ring-2 ring-teal-600/30" : ""}`}>
            <span className={`absolute inset-y-0 left-0 w-1 ${s.accent}`} />
            <span className={`block text-xs font-semibold uppercase tracking-wide ${muted}`}>{s.label}</span>
            <span className="mt-1 block truncate text-2xl font-bold tabular-nums">{s.value}</span>
            <span className={`mt-0.5 flex justify-between gap-1 text-xs ${muted}`}>{s.hint}<span aria-hidden="true" className="opacity-0 transition group-hover:opacity-100">→</span></span>
          </button>
        ))}
      </div>

      <div className={`${card} space-y-3 p-4`}>
        <div className="flex flex-wrap gap-2">
          <input ref={search} className={`${inp} min-w-[14rem] flex-1`} aria-label="Search" placeholder="Search item, serial, invoice, supplier…  (press /)" value={f.q} onChange={(e) => change({ q: e.target.value })} />
          <select className={`${inp} !w-auto`} aria-label="Sort" value={sort} onChange={(e) => { setSort(e.target.value as SortKey); setPage(0); setView("entries"); }}>
            <option value="new">Newest first</option>
            <option value="old">Oldest first</option>
            <option value="name">Item A–Z</option>
            <option value="qty">Highest quantity</option>
            {showMoney && <option value="total">Highest total</option>}
            {showMoney && <option value="cost">Highest unit cost</option>}
          </select>
          <button type="button" className={btn2} aria-expanded={more} onClick={() => setMore(!more)}>
            Filters{advanced ? ` (${advanced})` : ""} {more ? "▲" : "▼"}
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {RANGES.map(([k, label]) => (
            <button key={k} onClick={() => pickRange(k)} aria-pressed={range === k}
              className={`rounded-full border px-3 py-1 text-sm font-medium transition-colors ${range === k ? "border-teal-600 bg-teal-600 text-white" : "border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"}`}>
              {label}
            </button>
          ))}
        </div>

        {more && (
          <div className="grid gap-2 border-t border-slate-200 pt-3 sm:grid-cols-2 lg:grid-cols-3 dark:border-slate-800">
            <select className={inp} aria-label="Item" value={f.item} onChange={(e) => change({ item: e.target.value })}>
              <option value="">All items</option>{options.items.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
            <select className={inp} aria-label="Category" value={f.category} onChange={(e) => change({ category: e.target.value })}>
              <option value="">All categories</option>{options.categories.map((c) => <option key={c}>{c}</option>)}
            </select>
            <select className={inp} aria-label="Supplier" value={f.supplier} onChange={(e) => change({ supplier: e.target.value })}>
              <option value="">All suppliers</option>{options.suppliers.map((s) => <option key={s}>{s}</option>)}
            </select>
            <select className={inp} aria-label="Purchased by" value={f.by} onChange={(e) => change({ by: e.target.value })}>
              <option value="">All users</option>{options.buyers.map((u) => <option key={u}>{u}</option>)}
            </select>
            <label className={`flex items-center gap-2 text-sm ${muted}`}>From<input type="date" className={inp} value={f.from} max={f.to || undefined} onChange={(e) => { setRange("custom"); change({ from: e.target.value }); }} /></label>
            <label className={`flex items-center gap-2 text-sm ${muted}`}>To<input type="date" className={inp} value={f.to} min={f.from || undefined} onChange={(e) => { setRange("custom"); change({ to: e.target.value }); }} /></label>
            <select className={inp} aria-label="Special filter" value={f.flag} onChange={(e) => change({ flag: e.target.value as Flag })}>
              <option value="">Any entry</option>
              <option value="serial">With serial numbers</option>
              <option value="noref">Missing invoice / reference</option>
              {showMoney && <option value="nocost">Missing unit cost</option>}
            </select>
          </div>
        )}

        {chips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {chips.map(([label, remove]) => (
              <button key={label} onClick={remove} className="rounded-full bg-teal-50 px-3 py-1 font-medium text-teal-800 hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-300">{label} ✕</button>
            ))}
            <button onClick={reset} className={link}>Clear all</button>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex max-w-full overflow-x-auto rounded-lg border border-slate-300 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-900" role="tablist">
          {([["entries", "All entries"], ["item", "By item"], ["supplier", "By supplier"], ["month", "By month"]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-sm font-medium ${view === k ? "bg-teal-600 text-white" : "hover:bg-slate-100 dark:hover:bg-slate-800"}`}>{label}</button>
          ))}
        </div>
        <p className={`text-sm ${muted}`}>{num(rows.length)} entries · {num(totalQty)} qty{showMoney && ` · ${taka(totalSpend)}`}</p>
      </div>

      {!rows.length ? (
        <div className={`${card} py-16 text-center`}>
          <p className="font-semibold">No purchases found</p>
          <p className={`text-sm ${muted}`}>{chips.length ? "Try a different search or clear the filters." : "New stock-in entries will appear here."}</p>
          {chips.length > 0 && <button onClick={reset} className={`mt-3 ${btn2}`}>Clear all filters</button>}
        </div>
      ) : view === "entries" ? (
        <div className={`${card} overflow-hidden`}>
          {/* Phone: cards */}
          <ul className="divide-y divide-slate-100 md:hidden dark:divide-slate-800">
            {visible.map((t) => (
              <li key={t.id} {...press(() => setOpenId(t.id))} className={`flex justify-between gap-3 p-4 ${rowHover}`}>
                <div className="min-w-0">
                  <p className="truncate font-semibold">{t.item_name}</p>
                  <p className={`truncate text-xs ${muted}`}>{[day(t.at), supplier(t), refOf(t)].filter(Boolean).join(" · ")}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="font-semibold tabular-nums">{num(Number(t.qty))} {unit(t)}</p>
                  {showMoney && <p className={`text-xs tabular-nums ${muted}`}>{money(total(t))}</p>}
                </div>
              </li>
            ))}
          </ul>
          {/* Larger screens: table */}
          <div className="hidden max-h-[65vh] overflow-auto md:block">
            <table className="w-full text-left text-sm">
              <thead className={`sticky top-0 z-10 bg-slate-50 dark:bg-slate-800 ${muted}`}>
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Item</th>
                  <th className={`${th} text-right`}>Quantity</th>
                  {showMoney && <th className={`${th} text-right`}>Unit cost</th>}
                  {showMoney && <th className={`${th} text-right`}>Total</th>}
                  <th className={th}>Supplier / Invoice</th>
                  <th className={th}>By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visible.map((t) => (
                  <tr key={t.id} {...press(() => setOpenId(t.id))} className={rowHover}>
                    <td className="whitespace-nowrap p-3"><span className="block font-medium">{day(t.at)}</span><span className={`text-xs ${muted}`}>{clock(t.at)}</span></td>
                    <td className="min-w-[11rem] p-3">
                      <span className="block font-semibold">{t.item_name}</span>
                      <span className={`text-xs ${muted}`}>{[category(t), t.serials?.length ? `${t.serials.length} serials` : ""].filter(Boolean).join(" · ")}</span>
                    </td>
                    <td className="whitespace-nowrap p-3 text-right font-semibold tabular-nums">{num(Number(t.qty))} <span className={`text-xs font-normal ${muted}`}>{unit(t)}</span></td>
                    {showMoney && <td className="whitespace-nowrap p-3 text-right tabular-nums">{cost(t) ? taka(cost(t)) : <span className="rounded bg-rose-100 px-1.5 py-0.5 text-xs font-medium text-rose-700 dark:bg-rose-950 dark:text-rose-300">Missing</span>}</td>}
                    {showMoney && <td className="whitespace-nowrap p-3 text-right font-semibold tabular-nums">{money(total(t))}</td>}
                    <td className="p-3"><span className="block">{supplier(t) || <span className={muted}>—</span>}</span><span className={`font-mono text-xs ${muted}`}>{refOf(t)}</span></td>
                    <td className="whitespace-nowrap p-3">{t.by_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={`flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-sm dark:border-slate-800 ${muted}`}>
            <label className="flex items-center gap-2">Rows
              <select className={`${inp} !w-auto !py-1.5`} value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(0); }}>
                {[25, 50, 100].map((n) => <option key={n}>{n}</option>)}
              </select>
            </label>
            <div className="flex items-center gap-2">
              <span>{current * size + 1}–{Math.min((current + 1) * size, rows.length)} of {num(rows.length)}</span>
              <button className={btn2} disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
              <button className={btn2} disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
            </div>
          </div>
        </div>
      ) : (
        <div className={`${card} overflow-hidden`}>
          <ul className="max-h-[65vh] divide-y divide-slate-100 overflow-auto dark:divide-slate-800">
            {groups.map((g) => {
              const go = () => {
                if (view === "item") drill({ item: g.key });
                else if (view === "supplier") { if (g.key) drill({ supplier: g.key }); }
                else {
                  const [y, m] = g.key.split("-").map(Number);
                  setRange("custom");
                  drill({ from: `${g.key}-01`, to: ymd(new Date(y, m, 0)) });
                }
              };
              return (
                <li key={g.key} {...press(go)} className={`p-4 ${rowHover}`}>
                  <div className="flex justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{g.name}</p>
                      <p className={`text-xs ${muted}`}>{[g.sub, `${g.entries} purchases`, `last ${day(g.last)}`].filter(Boolean).join(" · ")}</p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <p className="font-semibold">{showMoney ? money(g.spend) : num(g.qty)}</p>
                      {showMoney && <p className={`text-xs ${muted}`}>{num(g.qty)} {view === "item" ? itemMap.get(g.key)?.unit : "qty"}{view === "item" && g.spend ? ` · avg ${taka(g.spend / g.qty)}` : ""}</p>}
                    </div>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div className="h-full rounded-full bg-teal-500" style={{ width: `${((showMoney ? g.spend : g.qty) / peak) * 100}%` }} />
                  </div>
                </li>
              );
            })}
          </ul>
          <p className={`border-t border-slate-200 px-4 py-3 text-xs dark:border-slate-800 ${muted}`}>Click a row to see its purchases.</p>
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60" onClick={() => setOpenId(null)}>
          <aside role="dialog" aria-label="Purchase details" onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-md flex-col bg-white shadow-2xl dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-800">
              <div>
                <h3 className="text-lg font-bold leading-tight">{open.item_name}</h3>
                <p className={`text-sm ${muted}`}>{[category(open), `${day(open.at)}, ${clock(open.at)}`].filter(Boolean).join(" · ")}</p>
              </div>
              <button onClick={() => setOpenId(null)} aria-label="Close" className="rounded-lg px-2 py-1 hover:bg-slate-100 dark:hover:bg-slate-800">✕</button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              <div className="grid grid-cols-2 gap-3 text-center">
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><p className={`text-xs font-semibold uppercase ${muted}`}>Quantity</p><p className="text-xl font-bold tabular-nums">{num(Number(open.qty))} {unit(open)}</p></div>
                <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><p className={`text-xs font-semibold uppercase ${muted}`}>{showMoney ? "Total" : "In stock now"}</p><p className="text-xl font-bold tabular-nums">{showMoney ? money(total(open)) : num(itemMap.get(open.item_id)?.current_stock ?? 0)}</p></div>
              </div>

              <dl className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {([
                  ["Unit cost", showMoney && cost(open) ? taka(cost(open)) : ""],
                  ["Price change", showMoney && priceChange !== null ? (priceChange === 0 ? "Same as last time" : `${priceChange > 0 ? "▲" : "▼"} ${Math.abs(priceChange).toFixed(1)}% from ${taka(cost(previous!))}`) : ""],
                  ["Supplier", supplier(open)],
                  ["Invoice", open.invoice_no],
                  ["Reference", open.reference],
                  ["Purchased by", open.by_name],
                  ["In stock now", showMoney && itemMap.has(open.item_id) ? `${num(itemMap.get(open.item_id)!.current_stock)} ${unit(open)}` : ""],
                  ["Note", open.note],
                ] as [string, string | undefined][]).filter(([, v]) => v).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-2.5"><dt className={muted}>{k}</dt><dd className="text-right font-medium">{v}</dd></div>
                ))}
              </dl>

              <div>
                <div className="mb-2 flex items-center justify-between text-sm">
                  <h4 className="font-semibold">Item history ({past.length})</h4>
                  <button className={link} onClick={() => { setRange("all"); drill({ ...EMPTY, item: open.item_id }); setOpenId(null); }}>See all</button>
                </div>
                {showMoney && priced.length > 0 && (
                  <p className={`mb-2 text-xs ${muted}`}>Lowest {taka(Math.min(...priced.map(cost)))} · Highest {taka(Math.max(...priced.map(cost)))}</p>
                )}
                <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm dark:divide-slate-800 dark:border-slate-800">
                  {past.slice(0, 5).map((t) => (
                    <li key={t.id}>
                      <button onClick={() => setOpenId(t.id)} className={`flex w-full justify-between gap-3 px-3 py-2 text-left ${rowHover} ${t.id === open.id ? "font-semibold text-teal-700 dark:text-teal-300" : ""}`}>
                        <span>{day(t.at)}</span>
                        <span className="tabular-nums">{num(Number(t.qty))} {unit(t)}{showMoney && cost(t) ? ` @ ${taka(cost(t))}` : ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>

              {!!open.serials?.length && (
                <div>
                  <div className="mb-2 flex items-center justify-between text-sm">
                    <h4 className="font-semibold">Serial numbers ({open.serials.length})</h4>
                    <button className={link} onClick={() => copy("serials", open.serials!.join("\n"))}>{copied === "serials" ? "Copied ✓" : "Copy all"}</button>
                  </div>
                  <ul className="max-h-60 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2 font-mono text-xs dark:border-slate-800">
                    {open.serials.map((s) => <li key={s} className="rounded px-2 py-1 even:bg-slate-50 dark:even:bg-slate-800/50">{s}</li>)}
                  </ul>
                </div>
              )}
            </div>

            <div className="flex justify-between gap-2 border-t border-slate-200 p-4 dark:border-slate-800">
              <button className={btn2} disabled={pos <= 0} onClick={() => setOpenId(rows[pos - 1].id)}>← Previous</button>
              <button className={btn2} disabled={pos < 0 || pos >= rows.length - 1} onClick={() => setOpenId(rows[pos + 1].id)}>Next →</button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}