"use client";
import { useState } from "react";
import { collection } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ, useAction } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { Msg, Need } from "@/components/ui";
import { directWithdraw, IssueLine } from "@/services/inventoryService";
import { DeviceSerial, DeviceStatus, InventoryItem, UserProfile } from "@/types/inventory";

type Target = "Staff" | "Client" | "POP";
const TARGETS: Record<Target, { title: string; hint: string; status: DeviceStatus }> = {
  Staff: { title: "Staff member", hint: "Support or technician takes it", status: "WITH_TECHNICIAN" },
  Client: { title: "Client", hint: "Install at a customer", status: "ASSIGNED_CLIENT" },
  POP: { title: "POP", hint: "Send to a POP or node", status: "ASSIGNED_POP" },
};
const card = "rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-500 dark:text-slate-400";
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 dark:border-slate-700 dark:bg-slate-950";
const primary = "rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40";

export default function IssueStock() {
  const { user } = useAuth();
  const { msg, run } = useAction();
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");
  const users = useQ<UserProfile>(() => collection(db, "users"), "u");
  const serials = useQ<DeviceSerial>(() => collection(db, "serials"), "s");

  const [target, setTarget] = useState<Target>("Staff");
  const [client, setClient] = useState("");
  const [staffId, setStaffId] = useState("");
  const [note, setNote] = useState("");
  const [cart, setCart] = useState<IssueLine[]>([]);
  const [id, setId] = useState("");
  const [search, setSearch] = useState("");
  const [qty, setQty] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [sq, setSq] = useState("");
  const [busy, setBusy] = useState(false);

  const staff = users.filter((u) => u.active && ["support", "technician"].includes(u.role)).sort((a, b) => a.name.localeCompare(b.name));
  const person = staff.find((u) => u.uid === staffId);
  const reference = target === "Staff" ? staffId : client.trim();
  const byId = (v: string) => items.find((i) => i.id === v);
  const item = byId(id);
  const serialized = item?.tracking === "SERIALIZED";
  const inCart = (v: string) => cart.filter((l) => l.item_id === v).reduce((a, l) => a + l.qty, 0);
  const left = item ? item.current_stock - inCart(item.id) : 0;
  const amount = serialized ? picked.length : Number(qty) || 0;
  const valid = !!item && amount > 0 && amount <= left && (item.tracking === "LENGTH_BASED" || Number.isInteger(amount));

  const used = new Set(cart.flatMap((l) => l.serials ?? []));
  const available = serials.filter((d) => d.item_id === id && ["IN_STOCK", "RETURNED_USED"].includes(d.status) && !used.has(d.serial_number));
  const shown = available.filter((d) => `${d.serial_number} ${d.mac_address ?? ""}`.toLowerCase().includes(sq.trim().toLowerCase()));
  const results = items.filter((i) => `${i.name} ${i.brand_model ?? ""} ${i.category}`.toLowerCase().includes(search.trim().toLowerCase()));

  const pick = (v: string) => { setId(v); setQty(""); setPicked([]); setSq(""); setSearch(""); };
  const toggle = (sn: string) => setPicked((p) => (p.includes(sn) ? p.filter((x) => x !== sn) : [...p, sn]));
  const onScan = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const hit = available.find((d) => d.serial_number.toLowerCase() === sq.trim().toLowerCase()) ?? (shown.length === 1 ? shown[0] : undefined);
    if (hit && !picked.includes(hit.serial_number)) { toggle(hit.serial_number); setSq(""); }
  };
  const addLine = () => {
    if (!item || !valid) return;
    setCart([...cart, { item_id: item.id, qty: amount, serials: serialized ? picked : undefined }]);
    pick("");
  };
  const submit = () => {
    if (!user || !reference || !cart.length || busy) return;
    const text = target === "Staff" ? `Issued to ${person?.name} (${person?.role}) by ${user.name}${note ? `. ${note}` : ""}` : note;
    setBusy(true);
    run(async () => {
      try {
        await directWithdraw(user, cart, { status: TARGETS[target].status, reference, note: text || undefined });
        setCart([]); setNote(""); setClient(""); pick("");
      } finally {
        setBusy(false);
      }
    }, target === "Staff" ? `Issued to ${person?.name}` : "Stock issued");
  };

  return (
    <Need p="can_direct_withdraw">
      <div className="space-y-4 text-slate-900 dark:text-slate-100">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Issue stock</h1>
          <p className={`text-sm ${muted}`}>Hand out devices and material from the store.</p>
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-[1fr_360px]">
          <div className="min-w-0 space-y-4">
            <section className={card}>
              <h2 className="font-semibold">1. Who is taking it?</h2>
              <div className="grid gap-2 sm:grid-cols-3">
                {(Object.keys(TARGETS) as Target[]).map((k) => (
                  <button key={k} type="button" aria-pressed={target === k} onClick={() => { setTarget(k); setClient(""); setStaffId(""); }}
                    className={`rounded-xl border p-3 text-left ${target === k ? "border-teal-600 bg-teal-50 ring-1 ring-teal-600 dark:bg-teal-950/40" : "border-slate-200 dark:border-slate-700"}`}>
                    <span className="block font-semibold">{TARGETS[k].title}</span><span className={`text-xs ${muted}`}>{TARGETS[k].hint}</span>
                  </button>
                ))}
              </div>
              {target === "Staff" ? (
                <select className={input} aria-label="Staff member" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                  <option value="">Choose a staff member</option>{staff.map((u) => <option key={u.uid} value={u.uid}>{u.name} ({u.role})</option>)}
                </select>
              ) : (
                <input className={input} aria-label={target === "Client" ? "Client ID" : "POP name"} placeholder={target === "Client" ? "Client ID" : "POP name"} value={client} onChange={(e) => setClient(e.target.value)} />
              )}
            </section>

            <section className={card}>
              <h2 className="font-semibold">2. Add items</h2>
              {!item ? (
                <>
                  <input className={input} aria-label="Search items" placeholder="Search name, model or category" value={search} onChange={(e) => setSearch(e.target.value)} />
                  <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                    {results.map((i) => {
                      const free = i.current_stock - inCart(i.id);
                      return (
                        <li key={i.id}>
                          <button type="button" disabled={free <= 0} onClick={() => pick(i.id)} className="flex w-full justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-teal-50 disabled:opacity-40 dark:hover:bg-teal-950/40">
                            <span><b className="block">{i.name}</b><span className={`text-xs ${muted}`}>{[i.brand_model, i.category].filter(Boolean).join(", ")}</span></span>
                            <span className={`whitespace-nowrap tabular-nums ${free <= i.min_stock ? "text-amber-600" : "text-teal-600"}`}>{free} {i.unit}</span>
                          </button>
                        </li>
                      );
                    })}
                    {!results.length && <li className={`p-4 text-sm ${muted}`}>No items found.</li>}
                  </ul>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60">
                    <p><b>{item.name}</b><span className={`block text-sm ${muted}`}>{left} {item.unit} available</span></p>
                    <button type="button" className="text-sm font-semibold text-teal-700 dark:text-teal-300" onClick={() => pick("")}>Change</button>
                  </div>
                  {serialized ? (
                    <>
                      <input className={input} autoFocus aria-label="Scan serial" placeholder="Scan or search serial / MAC" value={sq} onChange={(e) => setSq(e.target.value)} onKeyDown={onScan} />
                      <ul className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                        {shown.map((d) => (
                          <li key={d.serial_number}>
                            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
                              <input type="checkbox" className="accent-teal-600" checked={picked.includes(d.serial_number)} onChange={() => toggle(d.serial_number)} />
                              <span className="font-mono">{d.serial_number}</span><span className={`font-mono text-xs ${muted}`}>{d.mac_address}</span>
                            </label>
                          </li>
                        ))}
                        {!shown.length && <li className={`p-3 text-sm ${muted}`}>No available serial found.</li>}
                      </ul>
                    </>
                  ) : (
                    <input className={input} autoFocus type="number" min={0} max={left} step={item.tracking === "LENGTH_BASED" ? "0.01" : "1"} aria-label="Quantity" placeholder={`Quantity (${item.unit})`} value={qty} onChange={(e) => setQty(e.target.value)} />
                  )}
                  {amount > left && <p role="alert" className="text-sm text-red-600">Only {left} {item.unit} available.</p>}
                  <button type="button" className={primary} disabled={!valid} onClick={addLine}>Add to list{amount > 0 ? ` (${amount} ${item.unit})` : ""}</button>
                </>
              )}
            </section>
          </div>

          <aside className={`${card} lg:sticky lg:top-20`}>
            <h2 className="font-semibold">3. Check and issue</h2>
            <p className="text-sm"><span className={muted}>To: </span><b>{target === "Staff" ? person?.name ?? "Not selected" : client || "Not entered"}</b></p>
            <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
              {cart.map((l, n) => (
                <li key={n} className="flex justify-between gap-3 py-2">
                  <span className="min-w-0"><b className="block">{byId(l.item_id)?.name}</b><span className={`block break-all font-mono text-xs ${muted}`}>{l.serials?.join(", ")}</span></span>
                  <span className="flex items-start gap-2 whitespace-nowrap">{l.qty} {byId(l.item_id)?.unit}
                    <button type="button" aria-label="Remove" className="text-red-600" onClick={() => setCart(cart.filter((_, x) => x !== n))}>✕</button>
                  </span>
                </li>
              ))}
              {!cart.length && <li className={`py-6 text-center ${muted}`}>No items added yet.</li>}
            </ul>
            <textarea className={input} rows={2} aria-label="Note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button type="button" className={`${primary} w-full`} disabled={!reference || !cart.length || busy} onClick={submit}>{busy ? "Issuing…" : "Issue stock"}</button>
            <Msg m={msg} />
          </aside>
        </div>
      </div>
    </Need>
  );
}