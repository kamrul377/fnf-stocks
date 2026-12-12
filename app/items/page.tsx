"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { collection, deleteDoc, doc, query, setDoc, updateDoc, where, writeBatch } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ, useAction } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { InventoryItem, Tracking, Unit, StockTransaction } from "@/types/inventory";
import { Msg, Need, taka } from "@/components/ui";

type Item = InventoryItem & { image_url?: string };
type Form = { name: string; brand_model: string; category: string; unit: Unit; tracking: Tracking; min_stock: number; image_url: string };
const empty: Form = { name: "", brand_model: "", category: "", unit: "pcs", tracking: "SERIALIZED", min_stock: 0, image_url: "" };

const ICON: Record<Tracking, string> = {
  SERIALIZED: "M3 14h18v6H3zM7 17h.01M11 17h.01M8 14 6 5M16 14l2-9",
  LENGTH_BASED: "M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 11a1 1 0 1 0 1 1h8",
  QUANTITY_BASED: "M12 3 4 7v10l8 4 8-4V7zM4 7l8 4 8-4M12 11v10",
};
const TRACK: Record<Tracking, { title: string; desc: string; unit: Unit }> = {
  SERIALIZED: { title: "Device", desc: "ONU, router, switch. Tracked by serial and MAC.", unit: "pcs" },
  LENGTH_BASED: { title: "Fiber / cable", desc: "Tracked by total length.", unit: "meter" },
  QUANTITY_BASED: { title: "Accessory", desc: "Patch cord, splitter, connector. Simple count.", unit: "pcs" },
};
type St = "IN" | "LOW" | "OUT";
const stOf = (i: Item): St => (i.current_stock <= 0 ? "OUT" : i.current_stock <= i.min_stock ? "LOW" : "IN");
const ST = {
  IN: { label: "In stock", soft: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/20 dark:bg-emerald-500/10 dark:text-emerald-300" },
  LOW: { label: "Low stock", soft: "bg-amber-50 text-amber-700 ring-1 ring-amber-600/20 dark:bg-amber-500/10 dark:text-amber-300" },
  OUT: { label: "Out of stock", soft: "bg-rose-50 text-rose-700 ring-1 ring-rose-600/20 dark:bg-rose-500/10 dark:text-rose-300" },
};
const card = "rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const primary = "rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40";
const inp = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100";
const btn2 = "rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800";
const muted = "text-slate-500 dark:text-slate-400";

function Picture({ item, className }: { item: Pick<Item, "image_url" | "tracking" | "name">; className: string }) {
  return (
    <div className={`grid shrink-0 place-items-center overflow-hidden ${item.image_url ? "bg-white" : "bg-teal-50 text-teal-600 dark:bg-teal-950/40 dark:text-teal-300"} ${className}`}>
      {item.image_url ? <img src={item.image_url} alt={item.name} className="h-full w-full object-contain p-1" />
        : <svg viewBox="0 0 24 24" className="h-1/2 w-1/2" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICON[item.tracking]} /></svg>}
    </div>
  );
}

const Badge = ({ s }: { s: St }) => <span className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${ST[s].soft}`}>{ST[s].label}</span>;

function History({ item }: { item: Item }) {
  const tx = useQ<StockTransaction & { id: string }>(() => query(collection(db, "transactions"), where("item_id", "==", item.id)), "tx-" + item.id);
  const recent = [...tx].sort((a, b) => b.at - a.at).slice(0, 8);
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold">Recent activity</h4>
      {!recent.length && <p className={`text-sm ${muted}`}>No stock movement recorded.</p>}
      <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
        {recent.map(t => (
          <li key={t.id} className="flex justify-between gap-3 py-2">
            <span>{t.type.replace(/_/g, " ").toLowerCase()}<span className={`block text-xs ${muted}`}>{new Date(t.at).toLocaleDateString("en-GB")} by {t.by_name}{t.reference ? `, ${t.reference}` : ""}</span></span>
            <b className={`tabular-nums ${t.qty < 0 ? "text-red-600" : "text-teal-600"}`}>{t.qty > 0 ? "+" : ""}{t.qty}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function Items() {
  const { user, can } = useAuth(); const { msg, run } = useAction();
  const items = useQ<Item>(() => collection(db, "items"), "i");
  const isAdmin = user?.role === "admin"; const showMoney = can("can_view_dashboard_financials");

  const [view, setView] = useState<"grid" | "list">("list");
  useEffect(() => { try { const v = localStorage.getItem("items_view"); if (v === "grid" || v === "list") setView(v); } catch {} }, []);
  const changeView = (v: "grid" | "list") => { setView(v); try { localStorage.setItem("items_view", v); } catch {} };

  const [search, setSearch] = useState(""); const [cat, setCat] = useState("All");
  const [status, setStatus] = useState<"ALL" | St>("ALL"); const [sort, setSort] = useState("name");
  const [modal, setModal] = useState<null | { id?: string }>(null);
  const [f, setF] = useState<Form>(empty); const fileRef = useRef<HTMLInputElement>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [ask, setAsk] = useState<null | { title: string; text: string; go: () => void }>(null);
  const [imgError, setImgError] = useState("");
  const open = items.find(i => i.id === openId);

  const cats = useMemo(() => Array.from(new Set(items.map(i => i.category?.trim()).filter(Boolean))).sort(), [items]);
  const count = (s: St) => items.filter(i => stOf(i) === s).length;
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(i => (cat === "All" || i.category?.trim() === cat) && (status === "ALL" || stOf(i) === status) &&
      `${i.name} ${i.brand_model ?? ""} ${i.category}`.toLowerCase().includes(q))
      .sort((a, b) => sort === "low" ? a.current_stock - b.current_stock : sort === "value" ? b.current_stock * b.avg_unit_cost - a.current_stock * a.avg_unit_cost : a.name.localeCompare(b.name));
  }, [items, search, cat, status, sort]);
  const value = items.reduce((a, i) => a + i.current_stock * i.avg_unit_cost, 0);
  const duplicate = modal && items.some(i => i.id !== modal.id && i.name.trim().toLowerCase() === f.name.trim().toLowerCase() && (i.brand_model ?? "").trim().toLowerCase() === f.brand_model.trim().toLowerCase());

  const openForm = (i?: Item, copy = false) => {
    setF(i ? { name: copy ? `${i.name} (copy)` : i.name, brand_model: i.brand_model ?? "", category: i.category, unit: i.unit, tracking: i.tracking, min_stock: i.min_stock ?? 0, image_url: i.image_url ?? "" } : empty);
    setImgError(""); setOpenId(null); setModal({ id: copy ? undefined : i?.id });
  };
  // Resize and compress in the browser so any phone photo fits in Firestore
  const pickImage = (file?: File) => {
    if (!file) return;
    setImgError("");
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => {
      const k = Math.min(1, 640 / Math.max(img.width, img.height));
      const c = document.createElement("canvas"); c.width = img.width * k; c.height = img.height * k;
      const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      setF(p => ({ ...p, image_url: c.toDataURL("image/jpeg", 0.82) })); URL.revokeObjectURL(url);
    };
    img.onerror = () => { setImgError("This file could not be read as an image."); URL.revokeObjectURL(url); };
    img.src = url;
    if (fileRef.current) fileRef.current.value = "";
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault(); if (!modal || duplicate) return;
    const data = { ...f, name: f.name.trim(), brand_model: f.brand_model.trim(), category: f.category.trim(), min_stock: Number(f.min_stock) || 0 };
    run(async () => {
      if (!modal.id) { const ref = doc(collection(db, "items")); await setDoc(ref, { ...data, id: ref.id, current_stock: 0, avg_unit_cost: 0 }); }
      else await updateDoc(doc(db, "items", modal.id), data);
      setModal(null);
    }, modal.id ? "Item updated" : "Item created");
  };
  const clearStock = (i: Item) => setAsk({ title: "Clear stock?", text: `${i.name}: ${i.current_stock} ${i.unit} will be set to 0 and logged as an adjustment.`, go: () => {
    if (!user) return;
    run(async () => {
      const b = writeBatch(db);
      b.update(doc(db, "items", i.id), { current_stock: 0 });
      b.set(doc(collection(db, "transactions")), { type: "ADJUSTMENT", item_id: i.id, item_name: i.name, qty: -i.current_stock,
        reference: "STOCK_CLEARED", note: "Stock cleared to 0", by: user.uid, by_name: user.name, at: Date.now() });
      await b.commit();
    }, "Stock cleared");
  } });
  const remove = (i: Item) => setAsk({ title: "Delete item?", text: `${i.name} will be permanently deleted. This cannot be undone.`,
    go: () => { setOpenId(null); run(() => deleteDoc(doc(db, "items", i.id)), "Item deleted"); } });

  const exportCsv = () => {
    const cell = (v: unknown) => { const s = String(v ?? ""); return `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
    const rows = [["Name", "Brand/Model", "Category", "Type", "Stock", "Unit", "Alert at", "Status", ...(showMoney ? ["Avg cost", "Value"] : [])],
      ...list.map(i => [i.name, i.brand_model, i.category, TRACK[i.tracking].title, i.current_stock, i.unit, i.min_stock, ST[stOf(i)].label, ...(showMoney ? [i.avg_unit_cost, i.current_stock * i.avg_unit_cost] : [])])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + rows.map(r => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
    a.download = "items.csv"; a.click(); URL.revokeObjectURL(a.href);
  };

  const tabs: ["ALL" | St, string, number][] = [["ALL", "All", items.length], ["IN", "In stock", count("IN")], ["LOW", "Low stock", count("LOW")], ["OUT", "Out of stock", count("OUT")]];
  const head = ["Item", "Category", "Available", ...(showMoney ? ["Value"] : []), "Status"];

  return (
    <Need p="can_create_edit_items">
      <div className="space-y-4 text-slate-900 dark:text-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Items</h1>
            <p className={`text-sm ${muted}`}>{items.length} items in {cats.length} categories{showMoney ? `, worth ${taka(value)}` : ""}</p>
          </div>
          <div className="flex gap-2">
            <button className={btn2} onClick={exportCsv} disabled={!list.length}>Export CSV</button>
            <button className={primary} onClick={() => openForm()}>+ Add item</button>
          </div>
        </div>
        {!modal && <Msg m={msg} />}

        <section className={`${card} overflow-hidden`}>
          <div className="flex gap-6 overflow-x-auto border-b border-slate-200 px-4 dark:border-slate-800">
            {tabs.map(([k, label, n]) => (
              <button key={k} onClick={() => setStatus(k)} aria-pressed={status === k}
                className={`whitespace-nowrap border-b-2 py-3 text-sm font-semibold ${status === k ? "border-teal-600 text-teal-700 dark:text-teal-300" : `border-transparent ${muted}`}`}>
                {label}<span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{n}</span>
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
            <div className="min-w-[14rem] flex-1">
              <input className={inp} placeholder="Search name, brand or category" aria-label="Search items" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <div className="w-44">
              <select className={inp} aria-label="Category" value={cat} onChange={e => setCat(e.target.value)}>
                <option value="All">All categories</option>{cats.map(c => <option key={c}>{c}</option>)}
              </select>
            </div>
            <div className="w-44">
              <select className={inp} aria-label="Sort by" value={sort} onChange={e => setSort(e.target.value)}>
                <option value="name">Name A to Z</option><option value="low">Lowest stock first</option>{showMoney && <option value="value">Highest value first</option>}
              </select>
            </div>
            <div className="flex rounded-lg border border-slate-300 p-0.5 dark:border-slate-700" role="group" aria-label="View">
              {(["list", "grid"] as const).map(v => (
                <button key={v} onClick={() => changeView(v)} aria-pressed={view === v} className={`rounded-md px-3 py-1.5 text-sm capitalize ${view === v ? "bg-teal-600 text-white" : muted}`}>{v}</button>
              ))}
            </div>
          </div>

          {!list.length ? (
            <div className="py-14 text-center">
              <p className="font-medium">{items.length ? "No items match your filters" : "No items yet"}</p>
              <button className={`${primary} mt-3`} onClick={() => { if (!items.length) return openForm(); setSearch(""); setCat("All"); setStatus("ALL"); }}>{items.length ? "Reset filters" : "Add first item"}</button>
            </div>
          ) : view === "list" ? (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className={`bg-slate-50 dark:bg-slate-800/60 ${muted}`}>
                  <tr>{head.map(h => <th key={h} className="whitespace-nowrap border-r border-slate-200 px-4 py-2.5 font-semibold last:border-r-0 dark:border-slate-800">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {list.map(i => (
                    <tr key={i.id} onClick={() => setOpenId(i.id)} className="cursor-pointer border-t border-slate-200 even:bg-slate-50/70 hover:bg-teal-50 dark:border-slate-800 dark:even:bg-slate-800/30 dark:hover:bg-teal-950/40">
                      <td className="border-r border-slate-200 px-4 py-2.5 dark:border-slate-800">
                        <button className="flex min-w-[13rem] items-center gap-3 text-left">
                          <Picture item={i} className="h-11 w-11 rounded-lg border border-slate-200 dark:border-slate-700" />
                          <span><span className="block font-semibold">{i.name}</span><span className={`block text-xs ${muted}`}>{i.brand_model || TRACK[i.tracking].title}</span></span>
                        </button>
                      </td>
                      <td className="border-r border-slate-200 px-4 dark:border-slate-800">{i.category}</td>
                      <td className="whitespace-nowrap border-r border-slate-200 px-4 font-semibold tabular-nums dark:border-slate-800">{i.current_stock.toLocaleString("en-BD")} {i.unit}</td>
                      {showMoney && <td className="whitespace-nowrap border-r border-slate-200 px-4 tabular-nums dark:border-slate-800">{taka(i.current_stock * i.avg_unit_cost)}</td>}
                      <td className="px-4"><Badge s={stOf(i)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="grid gap-3 p-3 md:grid-cols-2 xl:grid-cols-3">
              {list.map(i => (
                <button key={i.id} onClick={() => setOpenId(i.id)} className="flex gap-4 rounded-xl border border-slate-200 p-3 text-left hover:border-teal-500 hover:shadow-md dark:border-slate-800">
                  <Picture item={i} className="h-24 w-24 rounded-lg border border-slate-100 dark:border-slate-800" />
                  <span className="flex min-w-0 flex-1 flex-col justify-between">
                    <span>
                      <span className="block truncate font-semibold">{i.name}</span>
                      <span className={`block truncate text-sm ${muted}`}>{[i.brand_model, i.category].filter(Boolean).join(", ")}</span>
                    </span>
                    <span className="flex items-center justify-between gap-2">
                      <b className="text-lg tabular-nums">{i.current_stock.toLocaleString("en-BD")} <span className={`text-sm font-normal ${muted}`}>{i.unit}</span></b>
                      <Badge s={stOf(i)} />
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
          <p className={`border-t border-slate-200 px-4 py-2 text-xs dark:border-slate-800 ${muted}`}>Showing {list.length} of {items.length} items</p>
        </section>

        {open && (
          <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/60" onClick={() => setOpenId(null)}>
            <aside onClick={e => e.stopPropagation()} className="h-full w-full max-w-md space-y-5 overflow-y-auto bg-white p-5 dark:bg-slate-900">
              <div className="flex items-start justify-between gap-3">
                <div><h3 className="text-lg font-semibold">{open.name}</h3><Badge s={stOf(open)} /></div>
                <button onClick={() => setOpenId(null)} aria-label="Close" className="px-2">✕</button>
              </div>
              <Picture item={open} className="aspect-[4/3] w-full rounded-xl border border-slate-200 dark:border-slate-800" />
              <dl className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
                {([["Brand / model", open.brand_model || "Not set"], ["Category", open.category], ["Type", TRACK[open.tracking].title], ["Available", `${open.current_stock} ${open.unit}`], ["Low stock alert", `${open.min_stock} ${open.unit}`],
                  ...(showMoney ? [["Average cost", taka(open.avg_unit_cost)], ["Stock value", taka(open.current_stock * open.avg_unit_cost)]] : [])] as [string, string][]).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-2"><dt className={muted}>{k}</dt><dd className="text-right font-medium">{v}</dd></div>
                ))}
              </dl>
              <div className="flex flex-wrap gap-2">
                <button className={primary} onClick={() => openForm(open)}>Edit item</button>
                <button className={btn2} onClick={() => openForm(open, true)}>Duplicate</button>
                {isAdmin && open.tracking !== "SERIALIZED" && open.current_stock > 0 && <button className={btn2} onClick={() => clearStock(open)}>Clear stock</button>}
                <button className={`${btn2} text-red-600`} disabled={open.current_stock > 0} onClick={() => remove(open)}>Delete</button>
              </div>
              {open.current_stock > 0 && <p className={`text-xs ${muted}`}>An item can be deleted only when its stock is 0.</p>}
              {can("can_view_full_ledger") && <History key={open.id} item={open} />}
            </aside>
          </div>
        )}

        {modal && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4">
            <form onSubmit={save} className={`${card} max-h-[92vh] w-full max-w-2xl space-y-4 overflow-y-auto p-6`}>
              <h3 className="text-lg font-semibold">{modal.id ? "Edit item" : "Add new item"}</h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {(Object.keys(TRACK) as Tracking[]).map(k => (
                  <button type="button" key={k} disabled={!!modal.id} aria-pressed={f.tracking === k} onClick={() => setF({ ...f, tracking: k, unit: TRACK[k].unit })}
                    className={`rounded-xl border p-3 text-left ${f.tracking === k ? "border-teal-600 bg-teal-50 ring-1 ring-teal-600 dark:bg-teal-950/40" : "border-slate-200 disabled:opacity-40 dark:border-slate-700"}`}>
                    <span className="block font-medium">{TRACK[k].title}</span><span className={`block text-xs ${muted}`}>{TRACK[k].desc}</span>
                  </button>
                ))}
              </div>
              <div className="grid gap-3 text-sm sm:grid-cols-2">
                <label>Item name *<input className={inp} required autoFocus placeholder="GPON ONU" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
                <label>Brand / model<input className={inp} placeholder="Huawei HG8310M" value={f.brand_model} onChange={e => setF({ ...f, brand_model: e.target.value })} /></label>
                <label>Category *<input className={inp} required list="cat-list" value={f.category} onChange={e => setF({ ...f, category: e.target.value })} /></label>
                <datalist id="cat-list">{cats.map(c => <option key={c} value={c} />)}</datalist>
                <div className="grid grid-cols-2 gap-2">
                  <label>Unit<select className={inp} disabled={!!modal.id} value={f.unit} onChange={e => setF({ ...f, unit: e.target.value as Unit })}>{["pcs", "meter", "feet", "roll", "box"].map(u => <option key={u}>{u}</option>)}</select></label>
                  <label>Alert at<input className={inp} type="number" min={0} value={f.min_stock} onChange={e => setF({ ...f, min_stock: Number(e.target.value) })} /></label>
                </div>
              </div>
              {duplicate && <p role="alert" className="text-sm text-red-600">An item with this name and model already exists.</p>}
              <div className="flex items-center gap-4">
                <Picture item={f} className="h-24 w-24 rounded-xl border border-slate-200 dark:border-slate-700" />
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <button type="button" className={btn2} onClick={() => fileRef.current?.click()}>{f.image_url ? "Change photo" : "Upload photo"}</button>
                    {f.image_url && <button type="button" className={btn2} onClick={() => setF({ ...f, image_url: "" })}>Remove</button>}
                  </div>
                  <p className={`text-xs ${muted}`}>Optional. Photos are resized automatically.</p>
                  {imgError && <p className="text-xs text-red-600">{imgError}</p>}
                </div>
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={e => pickImage(e.target.files?.[0])} />
              </div>
              <Msg m={msg} />
              <div className="flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button type="button" className={btn2} onClick={() => setModal(null)}>Cancel</button>
                <button className={primary} disabled={!!duplicate}>{modal.id ? "Save changes" : "Create item"}</button>
              </div>
            </form>
          </div>
        )}

        {ask && (
          <div className="fixed inset-0 z-[60] grid place-items-center bg-slate-950/60 p-4">
            <div role="alertdialog" className={`${card} w-full max-w-sm space-y-3 p-5`}>
              <h3 className="font-semibold">{ask.title}</h3><p className={`text-sm ${muted}`}>{ask.text}</p>
              <div className="flex justify-end gap-2">
                <button className={btn2} onClick={() => setAsk(null)}>Cancel</button>
                <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white" onClick={() => { ask.go(); setAsk(null); }}>Confirm</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Need>
  );
}