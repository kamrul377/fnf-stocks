"use client";
import { useState } from "react";
import { collection } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ, useAction } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { DeviceSerial, InventoryItem } from "@/types/inventory";
import { Msg } from "@/components/ui";
import { deleteSerial, receiveDevice, returnDevice } from "@/services/inventoryService";

const STATUS: Record<string, { label: string; badge: string; dot: string }> = {
  IN_STOCK: { label: "In stock", dot: "bg-emerald-500", badge: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" },
  RETURNED_USED: { label: "Returned (used)", dot: "bg-teal-500", badge: "bg-teal-50 text-teal-700 dark:bg-teal-500/10 dark:text-teal-300" },
  ASSIGNED_CLIENT: { label: "At client", dot: "bg-sky-500", badge: "bg-sky-50 text-sky-700 dark:bg-sky-500/10 dark:text-sky-300" },
  ASSIGNED_POP: { label: "At POP", dot: "bg-indigo-500", badge: "bg-indigo-50 text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300" },
  WITH_TECHNICIAN: { label: "With technician", dot: "bg-amber-500", badge: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300" },
  FAULTY_RMA: { label: "Faulty / RMA", dot: "bg-rose-500", badge: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300" },
};
const FIELD = ["ASSIGNED_CLIENT", "ASSIGNED_POP", "WITH_TECHNICIAN"];
const PAGE = 25;
const card = "rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-500 dark:text-slate-400";
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 dark:border-slate-700 dark:bg-slate-950";
const ghost = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800";
const primary = "rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40";

const Badge = ({ s }: { s: string }) => (
  <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS[s]?.badge ?? "bg-slate-100 dark:bg-slate-800"}`}>
    <span className={`h-1.5 w-1.5 rounded-full ${STATUS[s]?.dot ?? "bg-slate-400"}`} />{STATUS[s]?.label ?? s}
  </span>
);

type Action = { title: string; text: string; danger?: boolean; needNote?: boolean; done: string; go: (note: string) => Promise<unknown> };

export default function Devices() {
  const { user, can } = useAuth();
  const { msg, run } = useAction();
  const all = useQ<DeviceSerial>(() => collection(db, "serials"), "s");
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");

  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [itemId, setItemId] = useState("");
  const [page, setPage] = useState(0);
  const [openSn, setOpenSn] = useState("");
  const [action, setAction] = useState<Action | null>(null);
  const [note, setNote] = useState("");
  const [copied, setCopied] = useState("");

  const canReturn = can("can_manage_rma_returns") || can("can_direct_withdraw") || can("can_approve_requests");
  const name = (id: string) => items.find((i) => i.id === id)?.name ?? "Unknown item";
  const open = all.find((d) => d.serial_number === openSn);

  // Ignore separators so a MAC matches with or without colons
  const plain = (v?: string) => (v ?? "").toUpperCase().replace(/[\s:-]/g, "");
  const k = plain(q);
  const base = all.filter((d) => (!itemId || d.item_id === itemId) &&
    (!k || [d.serial_number, d.mac_address, d.holder_ref, name(d.item_id)].some((v) => plain(v).includes(k))));
  const rows = base.filter((d) => !status || d.status === status).sort((a, b) => a.serial_number.localeCompare(b.serial_number));
  const pages = Math.max(1, Math.ceil(rows.length / PAGE));
  const current = Math.min(page, pages - 1);
  const deviceItems = items.filter((i) => i.tracking === "SERIALIZED");

  const ask = (a: Action) => { setNote(""); setAction(a); };
  const copy = async (v: string) => { try { await navigator.clipboard.writeText(v); setCopied(v); } catch {} };
  const exportCsv = () => {
    const cell = (v: unknown) => { const s = String(v ?? ""); return `"${(/^[=+\-@]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
    const data = [["Serial", "MAC", "Item", "Status", "Holder"], ...rows.map((d) => [d.serial_number, d.mac_address, name(d.item_id), STATUS[d.status]?.label ?? d.status, d.holder_ref])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + data.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
    a.download = "devices.csv"; a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4 text-slate-900 dark:text-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Devices</h1>
          <p className={`text-sm ${muted}`}>Track every serialized unit: where it is and what happened to it.</p>
        </div>
        <button className={primary} onClick={exportCsv} disabled={!rows.length}>Export CSV</button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {Object.entries(STATUS).map(([key, s]) => (
          <button key={key} aria-pressed={status === key} onClick={() => { setStatus(status === key ? "" : key); setPage(0); }}
            className={`${card} p-3 text-left ${status === key ? "!border-teal-600 ring-1 ring-teal-600" : ""}`}>
            <span className={`flex items-center gap-2 text-sm ${muted}`}><span className={`h-2 w-2 rounded-full ${s.dot}`} />{s.label}</span>
            <span className="text-2xl font-bold tabular-nums">{base.filter((d) => d.status === key).length}</span>
          </button>
        ))}
      </div>

      <section className={`${card} overflow-hidden`}>
        <div className="flex flex-wrap gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
          <div className="min-w-[14rem] flex-1">
            <input className={input} autoFocus placeholder="Search or scan serial, MAC, client ID or item" aria-label="Search devices" value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />
          </div>
          <div className="w-52">
            <select className={input} aria-label="Item" value={itemId} onChange={(e) => { setItemId(e.target.value); setPage(0); }}>
              <option value="">All device models</option>{deviceItems.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </select>
          </div>
          {(q || status || itemId) && <button className={ghost} onClick={() => { setQ(""); setStatus(""); setItemId(""); setPage(0); }}>Reset</button>}
        </div>
        {!openSn && <div className="px-3"><Msg m={msg} /></div>}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className={`bg-slate-50 dark:bg-slate-800/60 ${muted}`}>
              <tr>{["Serial number", "MAC address", "Item", "Status", "Holder"].map((h) => <th key={h} className="border-r border-slate-200 px-4 py-2.5 font-semibold last:border-r-0 dark:border-slate-800">{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.slice(current * PAGE, (current + 1) * PAGE).map((d) => (
                <tr key={d.serial_number} onClick={() => setOpenSn(d.serial_number)} className="cursor-pointer border-t border-slate-200 even:bg-slate-50/70 hover:bg-teal-50 dark:border-slate-800 dark:even:bg-slate-800/30 dark:hover:bg-teal-950/40">
                  <td className="border-r border-slate-200 px-4 py-3 font-mono font-medium dark:border-slate-800"><button>{d.serial_number}</button></td>
                  <td className="border-r border-slate-200 px-4 font-mono dark:border-slate-800">{d.mac_address || "Not set"}</td>
                  <td className="border-r border-slate-200 px-4 dark:border-slate-800">{name(d.item_id)}</td>
                  <td className="border-r border-slate-200 px-4 dark:border-slate-800"><Badge s={d.status} /></td>
                  <td className="px-4">{d.holder_ref || <span className={muted}>Store</span>}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5} className={`py-12 text-center ${muted}`}>{all.length ? "No devices match your search." : "No devices yet. Add them from Stock In."}</td></tr>}
            </tbody>
          </table>
        </div>

        <div className={`flex items-center justify-between border-t border-slate-200 p-3 text-sm dark:border-slate-800 ${muted}`}>
          <span>{rows.length} devices, page {current + 1} of {pages}</span>
          <div className="flex gap-2">
            <button className={ghost} disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</button>
            <button className={ghost} disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</button>
          </div>
        </div>
      </section>

      {open && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-950/60" onClick={() => setOpenSn("")}>
          <aside onClick={(e) => e.stopPropagation()} className="h-full w-full max-w-md space-y-5 overflow-y-auto bg-white p-5 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div><h3 className="font-mono text-lg font-semibold">{open.serial_number}</h3><p className={`mb-1 text-sm ${muted}`}>{name(open.item_id)}</p><Badge s={open.status} /></div>
              <button aria-label="Close" className="px-2" onClick={() => setOpenSn("")}>✕</button>
            </div>
            <div className="flex flex-wrap gap-2">
              <button className={ghost} onClick={() => copy(open.serial_number)}>{copied === open.serial_number ? "Serial copied" : "Copy serial"}</button>
              {open.mac_address && <button className={ghost} onClick={() => copy(open.mac_address!)}>{copied === open.mac_address ? "MAC copied" : "Copy MAC"}</button>}
            </div>
            <p className="text-sm"><span className={muted}>Current holder: </span>{open.holder_ref || "Store"}</p>

            {user && canReturn && (
              <div className="flex flex-wrap gap-2">
                {FIELD.includes(open.status) && (["GOOD", "FAULTY"] as const).map((c) => (
                  <button key={c} className={c === "GOOD" ? primary : ghost} onClick={() => ask({ title: c === "GOOD" ? "Receive into stock?" : "Receive as faulty?", text: c === "GOOD" ? "The unit returns to available stock." : "The unit is sent to RMA and not counted in stock.", needNote: true, done: "Device received", go: (n) => receiveDevice(user, open.serial_number, c, "", n) })}>
                    {c === "GOOD" ? "Receive: good" : "Receive: faulty"}
                  </button>
                ))}
                {(open.status === "IN_STOCK" || open.status === "RETURNED_USED") && (
                  <button className={ghost} onClick={() => ask({ title: "Mark as faulty?", text: "The unit is removed from available stock.", needNote: true, done: "Marked as faulty", go: (n) => returnDevice(user, open.serial_number, "FAULTY_RMA", n) })}>Mark faulty</button>
                )}
                {open.status === "FAULTY_RMA" && (
                  <button className={primary} onClick={() => ask({ title: "Return to stock?", text: "Use this after the unit is repaired or replaced.", needNote: true, done: "Returned to stock", go: (n) => returnDevice(user, open.serial_number, "RETURNED_USED", n) })}>Repaired, add to stock</button>
                )}
              </div>
            )}

            <div>
              <h4 className="mb-3 font-semibold">History</h4>
              <ol className="space-y-4 border-l border-slate-200 pl-4 dark:border-slate-800">
                {[...(open.history ?? [])].reverse().map((h, i) => (
                  <li key={i} className="relative text-sm">
                    <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full ${STATUS[h.status]?.dot ?? "bg-slate-400"}`} />
                    <p className="font-semibold">{STATUS[h.status]?.label ?? h.status}</p>
                    {h.ref && <p>{h.ref}</p>}
                    <p className={`text-xs ${muted}`}>{new Date(h.at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}</p>
                  </li>
                ))}
              </ol>
            </div>

            {user?.role === "admin" && (
              <button className={`${ghost} text-rose-600`} onClick={() => ask({ title: "Delete device?", text: "The serial and its history are permanently removed.", danger: true, done: "Device deleted", go: async () => { await deleteSerial(open.serial_number); setOpenSn(""); } })}>Delete device</button>
            )}
            <Msg m={msg} />
          </aside>
        </div>
      )}

      {action && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-slate-950/60 p-4">
          <div role="alertdialog" className={`${card} w-full max-w-sm space-y-3 p-5`}>
            <h3 className="font-semibold">{action.title}</h3>
            <p className={`text-sm ${muted}`}>{action.text}</p>
            {action.needNote && <input className={input} placeholder="Note (optional)" aria-label="Note" value={note} onChange={(e) => setNote(e.target.value)} />}
            <div className="flex justify-end gap-2">
              <button className={ghost} onClick={() => setAction(null)}>Cancel</button>
              <button className={action.danger ? "rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white" : primary}
                onClick={() => { const a = action, n = note.trim(); setAction(null); run(async () => { await a.go(n); }, a.done); }}>Confirm</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}