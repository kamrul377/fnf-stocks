"use client";
import { useState } from "react";
import { collection } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ, useAction } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { Msg, Need, taka } from "@/components/ui";
import { recordPurchase } from "@/services/inventoryService";
import { InventoryItem } from "@/types/inventory";

type Unit = { serial_number: string; mac_address: string };
const emptyUnit = (): Unit => ({ serial_number: "", mac_address: "" });

const formatMac = (v: string) =>
  v.toUpperCase().replace(/[^0-9A-F]/g, "").slice(0, 12).match(/.{1,2}/g)?.join(":") ?? "";

const TYPES: Record<string, string> = { SERIALIZED: "Serialized", LENGTH_BASED: "Fiber", QUANTITY_BASED: "Quantity" };

const field =
  "w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/25 [color-scheme:light] dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-teal-400 dark:[color-scheme:dark]";
const panel = "rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-4 dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-500 dark:text-slate-400";
const link = "text-sm font-medium text-teal-700 hover:underline dark:text-teal-400";
const badge = "rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300";

function Step({ n, title, hint }: { n: number; title: string; hint: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-teal-600 text-sm font-semibold text-white">{n}</span>
      <div>
        <h2 className="font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
        <p className={`text-sm ${muted}`}>{hint}</p>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</span>
      {children}
    </label>
  );
}

export default function Purchases() {
  const { user } = useAuth();
  const { msg, run } = useAction();
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");
  const suppliers = useQ<{ id: string; name?: string }>(() => collection(db, "suppliers"), "s");

  const [id, setId] = useState("");
  const [search, setSearch] = useState("");
  const [type, setType] = useState("");
  const [inv, setInv] = useState("");
  const [sup, setSup] = useState("");
  const [cost, setCost] = useState("");
  const [qty, setQty] = useState("");
  const [units, setUnits] = useState<Unit[]>([emptyUnit()]);
  const [bulk, setBulk] = useState("");
  const [error, setError] = useState("");

  const item = items.find((i) => i.id === id);
  const serialized = item?.tracking === "SERIALIZED";
  const fiber = item?.tracking === "LENGTH_BASED";

  const q = search.trim().toLowerCase();
  const results = items.filter(
    (i) => (!type || i.tracking === type) && `${i.name} ${i.brand_model ?? ""} ${i.category ?? ""}`.toLowerCase().includes(q)
  );

  const filled = units.filter((u) => u.serial_number.trim());
  const total = serialized ? filled.length : Number(qty) || 0;
  const unitCost = Number(cost) || 0;
  const current = Number(item?.current_stock || 0);
  const round = (n: number) => Math.round(n * 100) / 100;

  const resetStock = () => {
    setQty("");
    setUnits([emptyUnit()]);
    setBulk("");
    setError("");
  };

  const pick = (newId: string) => {
    setId(newId);
    setSearch("");
    resetStock();
  };

  const setUnit = (idx: number, patch: Partial<Unit>) =>
    setUnits((list) => list.map((u, i) => (i === idx ? { ...u, ...patch } : u)));

  const addBulk = () => {
    const parsed = bulk
      .split("\n")
      .map((line) => line.trim().split(/[,\t ]+/))
      .filter(([sn]) => sn)
      .map(([sn, mac = ""]) => ({ serial_number: sn, mac_address: formatMac(mac) }));
    if (!parsed.length) return;
    setUnits((list) => [...list.filter((u) => u.serial_number || u.mac_address), ...parsed]);
    setBulk("");
  };

  // Barcode scanners send Enter: move to the next box instead of submitting
  const onScanEnter = (e: React.KeyboardEvent, next: number) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (next === units.length * 2) setUnits((list) => [...list, emptyUnit()]);
    setTimeout(() => document.querySelector<HTMLInputElement>(`[data-scan="${next}"]`)?.focus(), 0);
  };

  const validate = () => {
    if (total <= 0) return "Quantity must be greater than 0.";
    if (!serialized) return "";
    if (units.some((u) => !u.serial_number.trim() || u.mac_address.length !== 17))
      return "Each unit needs a serial number and a 12-character MAC. Remove any empty rows.";
    const dup = (v: string[]) => new Set(v).size !== v.length;
    if (dup(units.map((u) => u.serial_number.trim().toUpperCase()))) return "A serial number is entered twice.";
    if (dup(units.map((u) => u.mac_address))) return "A MAC address is entered twice.";
    return "";
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !item) return;
    const problem = validate();
    setError(problem);
    if (problem) return;

    run(async () => {
      await recordPurchase(user, {
        item_id: item.id,
        invoice_no: inv.trim(),
        supplier: sup.trim(),
        unit_cost: unitCost,
        qty: total,
        units: serialized
          ? units.map((u) => ({ serial_number: u.serial_number.trim(), mac_address: u.mac_address }))
          : undefined,
      });
      setInv("");
      setSup("");
      setCost("");
      resetStock();
    }, "Stock-in recorded successfully.");
  };

  const rows: [string, string][] = item
    ? [
        ["Item", item.name],
        ["Invoice", inv || "Not entered"],
        ["Supplier", sup || "Not entered"],
        ["Unit cost", taka(unitCost)],
        ["Current stock", `${current} ${item.unit}`],
        ["Adding", `+${round(total)} ${item.unit}`],
        ["New stock", `${round(current + total)} ${item.unit}`],
      ]
    : [];

  return (
    <Need p="can_record_purchase">
      <div className="mx-auto max-w-6xl space-y-5 text-slate-900 dark:text-slate-100">
        <header className="border-b border-slate-200 pb-4 dark:border-slate-800">
          <h1 className="text-2xl font-semibold tracking-tight">Stock In</h1>
          <p className={`text-sm ${muted}`}>Record purchased materials and devices against a supplier invoice.</p>
        </header>

        <form onSubmit={submit} className="grid items-start gap-5 lg:grid-cols-[1fr_340px]">
          <div className="min-w-0 space-y-5">
            <section className={panel}>
              <Step n={1} title="Select item" hint="Search by name, model or category." />
              {item ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50 p-3 dark:border-teal-900 dark:bg-teal-950/40">
                  <div>
                    <p className="font-semibold">{item.name} <span className={badge}>{TYPES[item.tracking]}</span></p>
                    <p className={`text-sm ${muted}`}>{[item.brand_model, item.category].filter(Boolean).join(", ")}</p>
                  </div>
                  <button type="button" onClick={() => pick("")} className={link}>Change</button>
                </div>
              ) : (
                <>
                  <input
                    className={field}
                    aria-label="Search items"
                    placeholder="Search items"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== "Enter") return;
                      e.preventDefault();
                      if (results[0]) pick(results[0].id);
                    }}
                  />
                  <div className="flex flex-wrap gap-2">
                    {[["", "All"], ...Object.entries(TYPES)].map(([key, name]) => (
                      <button key={key} type="button" aria-pressed={type === key} onClick={() => setType(key)}
                        className={`rounded-full border px-3 py-1 text-sm ${type === key ? "border-teal-600 bg-teal-600 text-white" : "border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300"}`}>
                        {name}
                      </button>
                    ))}
                  </div>
                  <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {results.map((i) => (
                      <li key={i.id}>
                        <button type="button" onClick={() => pick(i.id)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
                          <span className="min-w-0">
                            <span className="block text-sm font-medium">{i.name}</span>
                            <span className={`block text-xs ${muted}`}>{[i.brand_model, i.category].filter(Boolean).join(", ")}</span>
                          </span>
                          <span className="shrink-0 text-right text-sm tabular-nums">
                            {i.current_stock} {i.unit}
                            <span className={`block text-xs ${muted}`}>{TYPES[i.tracking]}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                    {!results.length && <li className={`p-4 text-sm ${muted}`}>No items found. Try another search or filter.</li>}
                  </ul>
                </>
              )}
            </section>

            <section className={panel}>
              <Step n={2} title="Purchase details" hint="Enter these exactly as shown on the invoice." />
              <div className="grid gap-4 sm:grid-cols-3">
                <Field label="Invoice / memo no.">
                  <input className={field} required value={inv} onChange={(e) => setInv(e.target.value)} placeholder="INV-2026-01" />
                </Field>
                <Field label="Supplier">
                  <input className={field} required list="suppliers" value={sup} onChange={(e) => setSup(e.target.value)} placeholder="Supplier name" />
                </Field>
                <Field label={`Unit cost (৳${item ? ` per ${item.unit}` : ""})`}>
                  <input className={field} required type="number" min={0.01} step="0.01" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="0.00" />
                </Field>
              </div>
              <datalist id="suppliers">
                {suppliers.map((s) => <option key={s.id} value={s.name ?? ""} />)}
              </datalist>
            </section>

            <section className={panel}>
              <Step n={3} title={serialized ? `Serial and MAC (${filled.length})` : "Quantity"}
                hint={!item ? "Select an item first." : serialized ? "Type or scan each unit." : fiber ? "Enter the total length received." : "Enter the total quantity received."} />
              {item && !serialized && (
                <Field label={`${fiber ? "Total fiber length" : "Quantity"} (${item.unit})`}>
                  <input className={`${field} text-lg font-semibold`} required type="number" min={fiber ? 0.01 : 1} step={fiber ? "0.01" : "1"} value={qty} onChange={(e) => setQty(e.target.value)} />
                </Field>
              )}
              {serialized && (
                <>
                  {units.map((u, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <span className={`w-6 shrink-0 text-xs tabular-nums ${muted}`}>{idx + 1}</span>
                      <div className="grid min-w-0 flex-1 gap-2 sm:grid-cols-2">
                        <input className={field} data-scan={idx * 2} aria-label={`Serial number ${idx + 1}`} placeholder="Serial number" value={u.serial_number} onChange={(e) => setUnit(idx, { serial_number: e.target.value })} onKeyDown={(e) => onScanEnter(e, idx * 2 + 1)} />
                        <input className={`${field} font-mono`} data-scan={idx * 2 + 1} aria-label={`MAC address ${idx + 1}`} placeholder="MAC address" value={u.mac_address} onChange={(e) => setUnit(idx, { mac_address: formatMac(e.target.value) })} onKeyDown={(e) => onScanEnter(e, idx * 2 + 2)} />
                      </div>
                      <button type="button" aria-label={`Remove unit ${idx + 1}`} disabled={units.length === 1} onClick={() => setUnits(units.filter((_, i) => i !== idx))} className="px-2 text-red-600 disabled:opacity-30 dark:text-red-400">✕</button>
                    </div>
                  ))}
                  <button type="button" onClick={() => setUnits([...units, emptyUnit()])} className={link}>Add unit</button>
                  <details className="text-sm">
                    <summary className={`cursor-pointer ${muted}`}>Paste multiple units</summary>
                    <textarea className={`${field} mt-2 font-mono`} rows={4} value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder="One per line: SERIAL, MAC" />
                    <button type="button" onClick={addBulk} className={`mt-2 ${link}`}>Add pasted units</button>
                  </details>
                </>
              )}
            </section>
          </div>

          <aside className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 lg:sticky lg:top-4 dark:border-slate-700 dark:bg-slate-900">
            <h2 className="font-semibold">Purchase summary</h2>
            {item ? (
              <>
                <dl className="divide-y divide-slate-200 text-sm tabular-nums dark:divide-slate-800">
                  {rows.map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-4 py-2">
                      <dt className={muted}>{k}</dt>
                      <dd className={`text-right font-medium ${k === "Adding" ? "text-teal-700 dark:text-teal-300" : ""}`}>{v}</dd>
                    </div>
                  ))}
                </dl>
                <div className="rounded-xl bg-teal-600 p-4 text-white dark:bg-teal-900">
                  <p className="text-sm text-teal-50">Total purchase value</p>
                  <p className="text-3xl font-semibold tabular-nums">{taka(total * unitCost)}</p>
                </div>
              </>
            ) : (
              <p className={`text-sm ${muted}`}>Select an item to see the summary.</p>
            )}
            {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/50 dark:text-red-300">{error}</p>}
            <button disabled={!item || total <= 0} className="w-full rounded-lg bg-teal-600 px-4 py-3 text-sm font-semibold text-white hover:bg-teal-700 focus-visible:ring-2 focus-visible:ring-teal-400 disabled:cursor-not-allowed disabled:opacity-40">
              Confirm stock in
            </button>
            <Msg m={msg} />
          </aside>
        </form>
      </div>
    </Need>
  );
}