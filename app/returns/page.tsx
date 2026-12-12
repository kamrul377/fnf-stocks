"use client";
import { useState } from "react";
import { collection, limit, orderBy, query } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ, useAction } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { Msg, Need } from "@/components/ui";
import { receiveDevice, receiveStock, recoverFiber } from "@/services/inventoryService";
import { ClientFiber, DeviceSerial, InventoryItem, StockTransaction, UserProfile } from "@/types/inventory";

const WHERE: Record<string, { label: string; cls: string }> = {
  ASSIGNED_CLIENT: { label: "At client", cls: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300" },
  ASSIGNED_POP: { label: "At POP", cls: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300" },
  WITH_TECHNICIAN: { label: "With staff", cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" },
};
type Cond = "GOOD" | "FAULTY";
const card = "rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-500 dark:text-slate-400";
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 dark:border-slate-700 dark:bg-slate-950";
const primary = "rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40";
const ghost = "rounded-lg border border-slate-300 px-3 py-2.5 text-sm font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800";
const when = (d: DeviceSerial) => d.history?.[d.history.length - 1]?.at ?? 0;
const m = (n: number) => `${n.toLocaleString("en-BD")} m`;
const outstanding = (f: ClientFiber) => f.issued - f.recovered - f.lost;

function FiberCard({ f }: { f: ClientFiber }) {
  const { user } = useAuth();
  const { msg, run } = useAction();
  const [len, setLen] = useState("");
  const [note, setNote] = useState("");
  const out = outstanding(f), n = Number(len), valid = len !== "" && n >= 0 && n <= out;
  return (
    <div className={`${card} space-y-3 p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div><p className="font-semibold">Client {f.client_id}</p><p className={`text-sm ${muted}`}>{f.item_name}</p></div>
        <p className="text-right"><span className="block text-xl font-bold tabular-nums text-amber-600">{m(out)}</span><span className={`text-xs ${muted}`}>outstanding</span></p>
      </div>
      <p className={`text-xs ${muted}`}>Issued {m(f.issued)}, recovered {m(f.recovered)}, loss {m(f.lost)}</p>
      <div className="flex gap-2">
        <input className={input} type="number" min={0} max={out} step="0.01" aria-label="Length received" placeholder="Length received (m)" value={len} onChange={(e) => setLen(e.target.value)} />
        <button type="button" className={ghost} onClick={() => setLen(String(out))}>All</button>
      </div>
      <input className={input} aria-label="Note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      {valid && <p className={`text-sm ${n < out ? "text-amber-600" : "text-teal-600"}`}>Back to stock: {m(n)}. Recorded as loss: {m(out - n)}.</p>}
      {len !== "" && !valid && <p role="alert" className="text-sm text-red-600">Enter a length from 0 to {m(out)}.</p>}
      <button className={`${primary} w-full`} disabled={!valid} onClick={() => user && run(() => recoverFiber(user, f.client_id, f.item_id, n, note), "Fiber received")}>Receive fiber</button>
      <Msg m={msg} />
    </div>
  );
}

function MaterialForm({ items }: { items: InventoryItem[] }) {
  const { user } = useAuth();
  const { msg, run } = useAction();
  const [f, setF] = useState({ id: "", qty: "", from: "", note: "" });
  const item = items.find((i) => i.id === f.id);
  const set = (patch: Partial<typeof f>) => setF((p) => ({ ...p, ...patch }));
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !item) return;
    run(async () => { await receiveStock(user, item.id, Number(f.qty), f.from, f.note); setF({ id: "", qty: "", from: "", note: "" }); }, "Received into stock");
  };
  return (
    <form onSubmit={submit} className={`${card} max-w-2xl space-y-4 p-5`}>
      <div><h2 className="font-semibold">Unused fiber or accessories</h2><p className={`text-sm ${muted}`}>For material returned by staff or a POP. For a client disconnect, use the Client fiber tab.</p></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">Item
          <select className={input} required value={f.id} onChange={(e) => set({ id: e.target.value })}>
            <option value="">Choose an item</option>{items.filter((i) => i.tracking !== "SERIALIZED").map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium">Quantity{item ? ` (${item.unit})` : ""}
          <input className={input} required type="number" min={0.01} step="0.01" value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
        </label>
        <label className="text-sm font-medium">Returned by
          <input className={input} required placeholder="Staff name or POP" value={f.from} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label className="text-sm font-medium">Note
          <input className={input} placeholder="Optional" value={f.note} onChange={(e) => set({ note: e.target.value })} />
        </label>
      </div>
      <button className={primary}>Add to stock</button>
      <Msg m={msg} />
    </form>
  );
}

export default function Returns() {
  const { user, can } = useAuth();
  const { msg, run } = useAction();
  const serials = useQ<DeviceSerial>(() => collection(db, "serials"), "s");
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");
  const fiber = useQ<ClientFiber>(() => collection(db, "client_fiber"), "cf");
  const usersOk = user?.role === "admin" || user?.role === "manager" || can("can_direct_withdraw") || can("can_create_users");
  const users = useQ<UserProfile>(() => (usersOk ? collection(db, "users") : null), usersOk ? "u" : "no-users");
  const ledgerOk = can("can_view_full_ledger");
  const tx = useQ<StockTransaction>(() => (ledgerOk ? query(collection(db, "transactions"), orderBy("at", "desc"), limit(200)) : null), ledgerOk ? "t" : "none");

  const [tab, setTab] = useState<"devices" | "fiber" | "material">("devices");
  const [q, setQ] = useState("");
  const [where, setWhere] = useState("");
  const [sel, setSel] = useState<Record<string, Cond>>({});
  const [note, setNote] = useState("");

  const itemName = (id: string) => items.find((i) => i.id === id)?.name ?? "Unknown item";
  const holder = (d: DeviceSerial) => d.status === "WITH_TECHNICIAN" ? (users.find((u) => u.uid === d.holder_ref)?.name ?? "Staff") : (d.holder_ref || "Unknown");
  const inField = serials.filter((d) => d.status in WHERE);
  const k = q.trim().toLowerCase();
  const list = inField
    .filter((d) => (!where || d.status === where) && `${d.serial_number} ${d.mac_address ?? ""} ${holder(d)} ${itemName(d.item_id)}`.toLowerCase().includes(k))
    .sort((a, b) => when(b) - when(a));
  const picked = inField.filter((d) => sel[d.serial_number]);
  const faulty = picked.filter((d) => sel[d.serial_number] === "FAULTY").length;
  const fiberOut = fiber.filter((f) => outstanding(f) > 0);
  const recent = tx.filter((t) => t.type === "RETURN").slice(0, 6);

  const choose = (sn: string, c?: Cond) => setSel((p) => {
    const next = { ...p };
    if (c) next[sn] = c; else delete next[sn];
    return next;
  });
  // A scanned serial or a single match gets selected on Enter
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || !k) return;
    const hit = list.find((d) => d.serial_number.toLowerCase() === k) ?? (list.length === 1 ? list[0] : undefined);
    if (hit) { choose(hit.serial_number, "GOOD"); setQ(""); }
  };
  const receive = () => {
    if (!user) return;
    run(async () => {
      for (const d of picked) {
        await receiveDevice(user, d.serial_number, sel[d.serial_number], holder(d), note);
        choose(d.serial_number); // drop each one as it succeeds, so a retry skips it
      }
      setNote("");
    }, `${picked.length} device(s) received`);
  };

  const tabs = [["devices", "Devices", inField.length], ["fiber", "Client fiber", fiberOut.length], ["material", "Fiber / material return", null]] as const;

  return (
    <Need p="can_manage_rma_returns">
      <div className="space-y-4 text-slate-900 dark:text-slate-100">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Receive from field</h1>
          <p className={`text-sm ${muted}`}>Bring devices and material back to the store after a disconnect, POP removal or staff return.</p>
        </div>

        <div className="flex gap-6 overflow-x-auto border-b border-slate-200 dark:border-slate-800">
          {tabs.map(([key, label, n]) => (
            <button key={key} onClick={() => { setTab(key); setQ(""); }} aria-pressed={tab === key}
              className={`whitespace-nowrap border-b-2 py-3 text-sm font-semibold ${tab === key ? "border-teal-600 text-teal-700 dark:text-teal-300" : `border-transparent ${muted}`}`}>
              {label}{n !== null && <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800">{n}</span>}
            </button>
          ))}
        </div>

        {tab === "devices" && (
          <>
            <p className={`text-sm ${muted}`}>1. Scan or search. 2. Mark each device Good (back to stock) or Faulty (to RMA). 3. Confirm at the bottom.</p>
            <div className="flex flex-wrap gap-2">
              <div className="min-w-[14rem] flex-1">
                <input className={input} autoFocus aria-label="Search devices" placeholder="Scan serial, or search MAC, client, staff, item" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onEnter} />
              </div>
              {[["", "All"], ...Object.entries(WHERE).map(([key, w]) => [key, w.label])].map(([key, label]) => (
                <button key={key} onClick={() => setWhere(key)} aria-pressed={where === key} className={where === key ? primary : ghost}>{label}</button>
              ))}
            </div>

            <ul className={`${card} divide-y divide-slate-200 overflow-hidden dark:divide-slate-800`}>
              {list.map((d) => {
                const c = sel[d.serial_number];
                return (
                  <li key={d.serial_number} className={`flex flex-wrap items-center gap-3 p-4 ${c === "GOOD" ? "bg-teal-50 dark:bg-teal-950/30" : c === "FAULTY" ? "bg-rose-50 dark:bg-rose-950/30" : ""}`}>
                    <div className="min-w-[12rem] flex-1">
                      <p className="font-semibold">{itemName(d.item_id)}</p>
                      <p className={`font-mono text-xs ${muted}`}>{d.serial_number}{d.mac_address ? `, ${d.mac_address}` : ""}</p>
                    </div>
                    <div className="min-w-[10rem]">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${WHERE[d.status].cls}`}>{WHERE[d.status].label}</span>
                      <p className={`mt-1 text-xs ${muted}`}>{holder(d)}, since {new Date(when(d)).toLocaleDateString("en-GB")}</p>
                    </div>
                    <div className="flex gap-2">
                      {(["GOOD", "FAULTY"] as const).map((v) => (
                        <button key={v} aria-pressed={c === v} onClick={() => choose(d.serial_number, c === v ? undefined : v)}
                          className={`rounded-lg border px-4 py-2 text-sm font-semibold ${c !== v ? "border-slate-300 dark:border-slate-700" : v === "GOOD" ? "border-teal-600 bg-teal-600 text-white" : "border-rose-600 bg-rose-600 text-white"}`}>
                          {v === "GOOD" ? "Good" : "Faulty"}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
              {!list.length && <li className={`py-12 text-center text-sm ${muted}`}>{inField.length ? "No devices match your search." : "No devices are out in the field."}</li>}
            </ul>

            {picked.length > 0 && (
              <div className={`${card} sticky bottom-3 z-10 flex flex-wrap items-center gap-3 p-3 shadow-xl`}>
                <p className="text-sm font-semibold">{picked.length} selected: {picked.length - faulty} good, {faulty} faulty</p>
                <div className="min-w-[12rem] flex-1"><input className={input} aria-label="Note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} /></div>
                <button className={ghost} onClick={() => setSel({})}>Clear</button>
                <button className={primary} onClick={receive}>Confirm receive</button>
              </div>
            )}
            <Msg m={msg} />
          </>
        )}

        {tab === "fiber" && (fiberOut.length ? (
          <>
            <input className={input} aria-label="Search client" placeholder="Search client ID" value={q} onChange={(e) => setQ(e.target.value)} />
            <div className="grid items-start gap-3 md:grid-cols-2 xl:grid-cols-3">
              {fiberOut.filter((f) => f.client_id.toLowerCase().includes(k)).map((f) => <FiberCard key={`${f.client_id}-${f.item_id}`} f={f} />)}
            </div>
          </>
        ) : <p className={`${card} py-12 text-center text-sm ${muted}`}>No fiber is outstanding at any client.</p>)}

        {tab === "material" && <MaterialForm items={items} />}

        {ledgerOk && recent.length > 0 && (
          <section className={`${card} p-4`}>
            <h2 className="mb-2 font-semibold">Recently received</h2>
            <ul className="divide-y divide-slate-100 text-sm dark:divide-slate-800">
              {recent.map((t) => (
                <li key={t.id} className="flex justify-between gap-3 py-2">
                  <span><b>{t.item_name}</b> {t.serials?.[0]}<span className={`block text-xs ${muted}`}>{t.note}</span></span>
                  <span className={`whitespace-nowrap text-right text-xs ${muted}`}>{new Date(t.at).toLocaleDateString("en-GB")}<br />{t.by_name}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Need>
  );
}