"use client";
import { useEffect, useMemo, useState } from "react";
import { collection, deleteDoc, doc, orderBy, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ, useAction } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { fulfillRequisition, IssueLine, rejectRequisition, submitRequisition } from "@/services/inventoryService";
import { InventoryItem, Purpose, Requisition, RequisitionLine } from "@/types/inventory";
import { DeleteBtn, LinePicker, Msg, btn, btn2, inp } from "@/components/ui";
import {
  Home, RefreshCw, Wrench, Radio, Briefcase, Search, Plus, Minus, Trash2,
  AlertTriangle, CheckCircle2, Clock, XCircle, Package, User, MapPin,
  Phone, Calendar, FileText, Sparkles, ShieldAlert, Layers, Cpu, ArrowRightLeft, X, Loader2,
} from "lucide-react";

/* ---------------- ISP Configuration & Constants ---------------- */
const PURPOSES: { key: Purpose; Icon: any; title: string; hint: string; ref: string; badge: string }[] = [
  { key: "New Client Connection", Icon: Home, title: "New FTTH Connection", hint: "ONU, drop fiber, patch cord & TJ box for new subscriber", ref: "Client ID / PPPoE User", badge: "Installation" },
  { key: "Existing Client", Icon: RefreshCw, title: "Existing Client Service", hint: "ONU swap, router upgrade, shifting or reconnection", ref: "Client ID / PPPoE User", badge: "Support" },
  { key: "Ticket/Maintenance", Icon: Wrench, title: "Ticket & Fiber Maintenance", hint: "Link down repair, core splicing, joint enclosure & sleeves", ref: "Ticket # / OLT-PON Port", badge: "Maintenance" },
  { key: "POP Setup", Icon: Radio, title: "POP / Distribution Setup", hint: "OLT, SFP module, switch, splitter, ODF & backbone cable", ref: "POP / Sub-POP Name", badge: "Infrastructure" },
  { key: "Personal Field Stock", Icon: Briefcase, title: "Field Tech Van / Bag Stock", hint: "Buffer stock (connectors, sleeves, ties, patch cords)", ref: "Technician / Team Name", badge: "Buffer Stock" },
];

const REASONS = [
  "Faulty ONU / Router (Power/LOS/Port issue)",
  "Fiber cut / Drop cable damaged",
  "Speed / Bandwidth package upgrade",
  "Extra / Secondary Mesh Router",
  "Client home relocation / shifting",
  "Reconnection (Inactive client)",
  "Other",
];

const URGENCY = [
  { key: "LOW", label: "Low", hint: "Routine (3–5 days)", dot: "bg-slate-400", active: "border-slate-500 bg-slate-50 dark:bg-slate-800/80" },
  { key: "NORMAL", label: "Normal", hint: "Standard (24–48h)", dot: "bg-teal-500", active: "border-teal-600 bg-teal-50/70 dark:bg-teal-950/40" },
  { key: "HIGH", label: "Urgent", hint: "Link Down / Today", dot: "bg-red-500", active: "border-red-600 bg-red-50/70 dark:bg-red-950/40" },
] as const;

const STATUS = {
  PENDING: { label: "Pending Approval", Icon: Clock, cls: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800", bar: "border-l-amber-400" },
  APPROVED_ISSUED: { label: "Approved & Issued", Icon: CheckCircle2, cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800", bar: "border-l-emerald-500" },
  REJECTED: { label: "Rejected", Icon: XCircle, cls: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800", bar: "border-l-red-500" },
} as const;
const UNKNOWN_STATUS = { label: "Unknown", Icon: Package, cls: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700", bar: "border-l-slate-300" };

const stockBadge = (i: InventoryItem) =>
  i.current_stock <= 0
    ? { t: "Out of stock", c: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800" }
    : i.current_stock <= i.min_stock
    ? { t: `Low · ${i.current_stock} ${i.unit}`, c: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800" }
    : { t: `${i.current_stock.toLocaleString("en-BD")} ${i.unit}`, c: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800" };

const qtyLabel = (i?: InventoryItem) => (i?.tracking === "LENGTH_BASED" ? "meters" : i?.unit ?? "pcs");
const lbl = "text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5";
const panel = "rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm";
const PAGE = 15;
const stamp = (at: number) => new Date(at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });

/* ---------------- Approver drawer: review, allocate serials, issue or reject ---------------- */
function Detail({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return <div className="flex items-start gap-2 text-sm text-slate-700 dark:text-slate-300"><span className="mt-0.5 text-slate-400">{icon}</span><span className="min-w-0 break-words">{children}</span></div>;
}

function ProcessDrawer({ req, items, onClose, onDone }: { req: Requisition; items: InventoryItem[]; onClose: () => void; onDone: (m: string) => void }) {
  const { user } = useAuth();
  const { msg, run } = useAction();
  const [lines, setLines] = useState<IssueLine[]>(req.lines.map((l) => ({ item_id: l.item_id, qty: l.qty })));
  const [reason, setReason] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onClose(); };
    document.addEventListener("keydown", esc);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", esc); document.body.style.overflow = prev; };
  }, [busy, onClose]);

  const missing = req.lines.some((l) => !items.some((i) => i.id === l.item_id));
  const short = req.lines.some((l) => { const it = items.find((i) => i.id === l.item_id); return it && it.current_stock < l.qty; });
  const p = PURPOSES.find((x) => x.key === req.purpose);

  // Runs the job once, closes the drawer on success, keeps it open (with the error) on failure
  const act = (job: () => Promise<unknown>, done: string) => {
    if (busy || !user) return;
    setBusy(true);
    run(async () => {
      try { await job(); onDone(done); } finally { setBusy(false); }
    }, done);
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60">
      <aside role="dialog" aria-modal="true" aria-label="Process requisition" className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl dark:bg-slate-900">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5 dark:border-slate-800">
          <div className="min-w-0 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">{p?.title ?? req.purpose}</h2>
              {req.urgency === "HIGH" && <span className="rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold text-white">Urgent</span>}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              {req.reference && <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">{req.reference}</span>}
              <span>by <b className="text-slate-700 dark:text-slate-300">{req.requested_by_name}</b></span>
              <span>{stamp(req.created_at)}</span>
            </div>
          </div>
          <button type="button" aria-label="Close" disabled={busy} onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 disabled:opacity-40 dark:hover:bg-slate-800"><X className="h-5 w-5" /></button>
        </header>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {(req.needed_by || req.reason || req.contact_name || req.contact_phone || req.address || req.notes) && (
            <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-800/30">
              {req.needed_by && <Detail icon={<Calendar className="h-4 w-4" />}>Target date: <b>{req.needed_by}</b></Detail>}
              {req.reason && <Detail icon={<RefreshCw className="h-4 w-4" />}>{req.reason}</Detail>}
              {(req.contact_name || req.contact_phone) && <Detail icon={<User className="h-4 w-4" />}>{[req.contact_name, req.contact_phone].filter(Boolean).join(" · ")}</Detail>}
              {req.address && <Detail icon={<MapPin className="h-4 w-4" />}>{req.address}</Detail>}
              {req.notes && <Detail icon={<FileText className="h-4 w-4" />}>{req.notes}</Detail>}
            </section>
          )}

          {req.old_serial && (
            <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
              <ArrowRightLeft className="h-4 w-4 shrink-0" />
              <span>Old device expected back: <b className="font-mono">{req.old_serial}</b></span>
            </div>
          )}

          {(missing || short) && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{missing ? "An item in this request no longer exists in the inventory, so it cannot be issued." : "Some items have less stock than requested. Check each line below."}</span>
            </div>
          )}

          <section className="space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><Package className="h-4 w-4 text-teal-600" />Allocate stock ({req.lines.length} {req.lines.length === 1 ? "item" : "items"})</h3>
            {req.lines.map((l, i) => {
              const it = items.find((x) => x.id === l.item_id);
              if (!it) return (
                <div key={i} className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
                  <AlertTriangle className="h-4 w-4" /> {l.item_name}: item no longer exists.
                </div>
              );
              const b = stockBadge(it);
              return (
                <div key={i} className="space-y-2.5 rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">{l.item_name}</span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">Requested: {l.qty} {qtyLabel(it)}</span>
                    </div>
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${b.c}`}>Stock: {b.t}</span>
                  </div>
                  {l.note && <p className="rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-400">Note: {l.note}</p>}
                  {it.current_stock < l.qty && <p className="flex items-center gap-1.5 text-xs font-medium text-red-600"><AlertTriangle className="h-3.5 w-3.5" />Not enough stock for the full quantity.</p>}
                  {it.tracking === "SERIALIZED" && <p className="text-xs font-medium text-teal-700 dark:text-teal-400">Select exactly {l.qty} serial / MAC address(es):</p>}
                  <LinePicker item={it} value={lines[i]} onChange={(v) => setLines(lines.map((x, k) => (k === i ? v : x)))} />
                </div>
              );
            })}
          </section>
          <Msg m={msg} />
        </div>

        <footer className="border-t border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
          {rejecting ? (
            <div className="flex flex-wrap items-center gap-2">
              <input autoFocus className={inp + " min-w-[12rem] flex-1 text-sm"} placeholder="Reason for rejection (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
              <button type="button" className={btn2} disabled={busy} onClick={() => setRejecting(false)}>Back</button>
              <button type="button" disabled={busy || !reason.trim()} className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                onClick={() => act(() => rejectRequisition(user!, req.id, reason.trim()), "Requisition rejected")}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}Confirm reject
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" disabled={busy} onClick={() => setRejecting(true)} className="rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-40 dark:text-red-400 dark:hover:bg-red-950/40">Reject…</button>
              <div className="flex gap-2">
                <button type="button" className={btn2} disabled={busy} onClick={onClose}>Cancel</button>
                <button type="button" disabled={busy || missing} className={btn + " inline-flex items-center gap-2"}
                  onClick={() => act(() => fulfillRequisition(user!, req.id, lines), "Requisition approved and stock issued")}>
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {busy ? "Issuing…" : "Approve & issue stock"}
                </button>
              </div>
            </div>
          )}
        </footer>
      </aside>
    </div>
  );
}

/* ---------------- Main Page ---------------- */
export default function Requisitions() {
  const { user, can } = useAuth();
  const { msg, run } = useAction();
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");
  const approver = can("can_approve_requests");
  const isAdmin = user?.role === "admin"; // Firestore rules allow delete for admin only

  const reqs = useQ<Requisition>(
    () =>
      user
        ? approver
          ? query(collection(db, "requisitions"), orderBy("created_at", "desc"))
          : query(collection(db, "requisitions"), where("requested_by", "==", user.uid))
        : null,
    `${user?.uid}${approver}`
  );

  // Form State
  const [purpose, setPurpose] = useState<Purpose>("New Client Connection");
  const [ref, setRef] = useState("");
  const [popZone, setPopZone] = useState("");
  const [techName, setTechName] = useState("");
  const [cName, setCName] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [addr, setAddr] = useState("");
  const [needBy, setNeedBy] = useState("");
  const [reason, setReason] = useState(REASONS[0]);
  const [oldSerial, setOldSerial] = useState("");
  const [oldRecovered, setOldRecovered] = useState(false);
  const [urgency, setUrgency] = useState<"LOW" | "NORMAL" | "HIGH">("NORMAL");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<RequisitionLine[]>([]);
  const [search, setSearch] = useState("");
  const [cat, setCat] = useState("All");

  // List State
  const [processId, setProcessId] = useState<string | null>(null);
  const [tab, setTab] = useState<"ALL" | Requisition["status"]>("ALL");
  const [lq, setLq] = useState("");
  const [onlyUrgent, setOnlyUrgent] = useState(false);
  const [shownCount, setShownCount] = useState(PAGE);
  const [notice, setNotice] = useState("");

  // Jump to the queue with a filter applied (used by the clickable cards and the notification bell)
  const jump = (status: "ALL" | Requisition["status"], urgent = false) => {
    setTab(status); setOnlyUrgent(urgent); setShownCount(PAGE); setLq("");
    document.getElementById("req-queue")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  useEffect(() => {
    const apply = () => {
      let v: string | null = null;
      try { v = sessionStorage.getItem("req-filter"); sessionStorage.removeItem("req-filter"); } catch {}
      if (v === "PENDING" || v === "URGENT") jump("PENDING", v === "URGENT");
    };
    apply();
    window.addEventListener("req-filter", apply);
    return () => window.removeEventListener("req-filter", apply);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(""), 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const P = PURPOSES.find((p) => p.key === purpose)!;
  const isClient = purpose === "New Client Connection" || purpose === "Existing Client";
  const needsRef = purpose !== "Personal Field Stock";

  const cats = useMemo(() => ["All", ...Array.from(new Set(items.map((i) => i.category))).sort()], [items]);
  const shown = items.filter(
    (i) =>
      (cat === "All" || i.category === cat) &&
      (!search || `${i.name} ${i.brand_model} ${i.category}`.toLowerCase().includes(search.toLowerCase()))
  );

  const inCart = (id: string) => lines.find((l) => l.item_id === id);
  const add = (i: InventoryItem) => {
    if (!inCart(i.id)) {
      const defaultQty = i.tracking === "LENGTH_BASED" ? 100 : 1;
      setLines([...lines, { item_id: i.id, item_name: i.name, qty: defaultQty }]);
    }
  };
  const setQty = (id: string, q: number) => setLines(lines.map((l) => (l.item_id === id ? { ...l, qty: Math.max(1, q || 1) } : l)));
  const setNote = (id: string, note: string) => setLines(lines.map((l) => (l.item_id === id ? { ...l, note } : l)));
  const remove = (id: string) => setLines(lines.filter((l) => l.item_id !== id));

  const applyFtthPreset = () => {
    const keywords = [{ kw: "onu", qty: 1 }, { kw: "patch", qty: 1 }, { kw: "drop", qty: 100 }, { kw: "tj", qty: 1 }];
    const matched: RequisitionLine[] = [];
    keywords.forEach(({ kw, qty }) => {
      const found = items.find((it) => it.name.toLowerCase().includes(kw) && it.current_stock > 0);
      if (found && !matched.some((m) => m.item_id === found.id)) matched.push({ item_id: found.id, item_name: found.name, qty });
    });
    if (matched.length > 0) setLines(matched);
  };

  const canSubmit = lines.length > 0 && (!needsRef || ref.trim().length > 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canSubmit) return;
    const enrichedNotes = [
      popZone ? `POP/OLT Zone: ${popZone.trim()}` : "",
      techName ? `Field Tech: ${techName.trim()}` : "",
      purpose === "Existing Client" && oldSerial ? `Old Device Status: ${oldRecovered ? "Recovered by Tech" : "Pending Recovery"}` : "",
      notes.trim(),
    ].filter(Boolean).join(" | ");

    run(async () => {
      await submitRequisition(user, {
        purpose,
        reference: ref.trim(),
        urgency,
        notes: enrichedNotes,
        needed_by: needBy || undefined,
        reason: purpose === "Existing Client" ? reason : undefined,
        old_serial: purpose === "Existing Client" ? oldSerial.trim() || undefined : undefined,
        contact_name: isClient ? cName || undefined : undefined,
        contact_phone: isClient ? cPhone || undefined : undefined,
        address: isClient ? addr || undefined : undefined,
        lines: lines.map((l) => ({ ...l, note: l.note || undefined })),
      });
      setLines([]); setRef(""); setPopZone(""); setTechName(""); setNotes("");
      setCName(""); setCPhone(""); setAddr(""); setNeedBy(""); setOldSerial(""); setOldRecovered(false);
    }, "Requisition submitted successfully. Track approval status below.");
  };

  // Approvers see urgent pending first, then pending, then everything else. Newest first within each group.
  const rank = (r: Requisition) => (r.status === "PENDING" ? (r.urgency === "HIGH" ? 0 : 1) : 2);
  const sorted = useMemo(
    () => [...reqs].sort((a, b) => (approver ? rank(a) - rank(b) : 0) || b.created_at - a.created_at),
    [reqs, approver]
  );
  const pendingCount = sorted.filter((r) => r.status === "PENDING").length;
  const urgentPendingCount = sorted.filter((r) => r.status === "PENDING" && r.urgency === "HIGH").length;
  const issuedCount = sorted.filter((r) => r.status === "APPROVED_ISSUED").length;
  const count = (s: "ALL" | Requisition["status"]) => (s === "ALL" ? sorted.length : sorted.filter((r) => r.status === s).length);

  const list = sorted.filter(
    (r) =>
      (tab === "ALL" || r.status === tab) && (!onlyUrgent || r.urgency === "HIGH") &&
      (!lq ||
        `${r.reference} ${r.requested_by_name} ${r.purpose} ${r.contact_name ?? ""} ${r.lines.map((l) => l.item_name).join(" ")}`
          .toLowerCase().includes(lq.toLowerCase()))
  );
  const visible = list.slice(0, shownCount);

  // The drawer only exists while the request is still pending, so it can never stay open after issuing
  const active = processId ? reqs.find((r) => r.id === processId && r.status === "PENDING") : undefined;

  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-12">
      {/* ---------------- Header & KPIs ---------------- */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400 mb-1">
            <Cpu className="w-4 h-4" /> ISP Store & Field Operations
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">Material Requisitions</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">Request ONUs, fiber optic cables, splicing gear, and POP hardware with live stock verification.</p>
        </div>
        <div className="grid grid-cols-3 gap-3 shrink-0">
          {[
            { l: "Pending", v: pendingCount, I: Clock, ic: "text-amber-500", vc: "text-slate-900 dark:text-white", go: () => jump("PENDING") },
            { l: "Urgent", v: urgentPendingCount, I: ShieldAlert, ic: "text-red-500", vc: "text-red-600 dark:text-red-400", go: () => jump("PENDING", true) },
            { l: "Issued", v: issuedCount, I: CheckCircle2, ic: "text-emerald-500", vc: "text-emerald-600 dark:text-emerald-400", go: () => jump("APPROVED_ISSUED") },
          ].map((k) => (
            <button type="button" key={k.l} onClick={k.go} title={`Show ${k.l.toLowerCase()} requests`}
              className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-left shadow-sm transition hover:border-teal-500 hover:shadow-md dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-1.5 text-xs text-slate-500"><k.I className={`h-3.5 w-3.5 ${k.ic}`} /> {k.l}</div>
              <div className={`mt-0.5 text-xl font-bold tabular-nums ${k.vc}`}>{k.v}</div>
            </button>
          ))}
        </div>
      </div>

      {/* ---------------- Request Builder Form ---------------- */}
      {can("can_request_stock") && (
        <form onSubmit={submit} className="grid gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-8 space-y-6">
            {/* STEP 1 */}
            <section className={`${panel} p-5 sm:p-6 space-y-4`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">1</span>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">Deployment Purpose</h2>
                </div>
                {purpose === "New Client Connection" && (
                  <button type="button" onClick={applyFtthPreset} className="inline-flex items-center gap-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 px-3 py-1.5 text-xs font-medium transition">
                    <Sparkles className="w-3.5 h-3.5" /> Auto-fill Standard FTTH Kit
                  </button>
                )}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {PURPOSES.map((p) => {
                  const Icon = p.Icon;
                  const on = purpose === p.key;
                  return (
                    <button type="button" key={p.key} onClick={() => setPurpose(p.key)} aria-pressed={on}
                      className={`group text-left rounded-xl border p-4 transition-all ${on ? "border-teal-600 bg-teal-50/60 dark:bg-teal-950/30 ring-2 ring-teal-600/20" : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className={`p-2 rounded-lg ${on ? "bg-teal-600 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"}`}><Icon className="w-4 h-4" /></div>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">{p.badge}</span>
                      </div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-white mt-3">{p.title}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">{p.hint}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* STEP 2 */}
            <section className={`${panel} p-5 sm:p-6 space-y-5`}>
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">2</span>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Job & Subscriber Details</h2>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={lbl}>{P.ref} {needsRef && <span className="text-red-500">*</span>}</label>
                  <input className={inp} value={ref} onChange={(e) => setRef(e.target.value)} required={needsRef}
                    placeholder={`e.g. ${purpose === "POP Setup" ? "Gulshan-POP-02" : purpose === "Ticket/Maintenance" ? "TKT-4092 / PON-03" : "CID-10482"}`} />
                </div>
                <div>
                  <label className={lbl}><Radio className="w-3.5 h-3.5" /> POP / OLT / Area Zone</label>
                  <input className={inp} value={popZone} onChange={(e) => setPopZone(e.target.value)} placeholder="e.g. Agrabad POP / OLT-1 PON-4" />
                </div>
                <div>
                  <label className={lbl}><User className="w-3.5 h-3.5" /> Assigned Technician / Splicer</label>
                  <input className={inp} value={techName} onChange={(e) => setTechName(e.target.value)} placeholder="Field engineer handling the task" />
                </div>
                <div>
                  <label className={lbl}><Calendar className="w-3.5 h-3.5" /> Target Date (Optional)</label>
                  <input className={inp} type="date" value={needBy} onChange={(e) => setNeedBy(e.target.value)} />
                </div>

                {purpose === "Existing Client" && (
                  <div className="sm:col-span-2 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className={lbl}>Service / Replacement Reason *</label>
                      <select className={inp} value={reason} onChange={(e) => setReason(e.target.value)}>{REASONS.map((r) => <option key={r}>{r}</option>)}</select>
                    </div>
                    <div>
                      <label className={lbl}>Old ONU / Router Serial or MAC</label>
                      <input className={inp} value={oldSerial} onChange={(e) => setOldSerial(e.target.value)} placeholder="e.g. ZTEGC8A192B0" />
                    </div>
                    {oldSerial.trim() && (
                      <label className="sm:col-span-2 flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input type="checkbox" checked={oldRecovered} onChange={(e) => setOldRecovered(e.target.checked)} className="rounded border-slate-300 text-teal-600 focus:ring-teal-500" />
                        Faulty/old device has already been collected from subscriber premises (ready for RMA handover)
                      </label>
                    )}
                  </div>
                )}

                {isClient && (
                  <div className="sm:col-span-2 grid gap-4 sm:grid-cols-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <label className={lbl}><User className="w-3.5 h-3.5" /> Subscriber Name</label>
                      <input className={inp} value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Customer full name" />
                    </div>
                    <div>
                      <label className={lbl}><Phone className="w-3.5 h-3.5" /> Subscriber Phone</label>
                      <input className={inp} value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="01XXXXXXXXX" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={lbl}><MapPin className="w-3.5 h-3.5" /> {purpose === "New Client Connection" ? "Installation Address / Building & Floor" : "Subscriber Address"}</label>
                      <input className={inp} value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="House, Road, Block, Landmark..." />
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2">
                <label className={lbl}>SLA / Urgency Level</label>
                <div className="grid grid-cols-3 gap-3">
                  {URGENCY.map((u) => {
                    const on = urgency === u.key;
                    return (
                      <button type="button" key={u.key} onClick={() => setUrgency(u.key)} aria-pressed={on}
                        className={`rounded-xl border-2 p-3 text-left transition ${on ? u.active : "border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 hover:bg-slate-100/70"}`}>
                        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><span className={`w-2 h-2 rounded-full ${u.dot}`} />{u.label}</div>
                        <div className="text-xs text-slate-500 mt-0.5">{u.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* STEP 3 */}
            <section className={`${panel} p-5 sm:p-6 space-y-4`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">3</span>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">Select Hardware & Cables</h2>
                </div>
                <span className="text-xs text-slate-500">{shown.length} items available</span>
              </div>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input className={inp + " pl-10"} placeholder="Search ONU (EPON/GPON), dual-band router, drop fiber, SFP, splitter, patch cord…" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-1.5">
                {cats.map((c) => (
                  <button type="button" key={c} onClick={() => setCat(c)}
                    className={`rounded-full px-3 py-1 text-xs font-medium border transition ${cat === c ? "bg-teal-600 text-white border-teal-600 shadow-sm" : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"}`}>
                    {c}
                  </button>
                ))}
              </div>
              <div className="max-h-96 overflow-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                {shown.length === 0 && <div className="p-8 text-center text-sm text-slate-500">No matching inventory items found. Try clearing your filter.</div>}
                {shown.map((i) => {
                  const b = stockBadge(i);
                  const sel = inCart(i.id);
                  return (
                    <div key={i.id} className={`flex items-center justify-between gap-3 p-3.5 transition ${sel ? "bg-teal-50/40 dark:bg-teal-950/20" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"}`}>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">{i.name}</span>
                          {i.tracking === "SERIALIZED" && <span className="hidden md:inline-block text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">Serial/MAC</span>}
                          {i.tracking === "LENGTH_BASED" && <span className="hidden md:inline-block text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400">Drum/Meter</span>}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">{[i.brand_model, i.category].filter(Boolean).join(" · ")}</div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className={`hidden sm:inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${b.c}`}>{b.t}</span>
                        {sel ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-2.5 py-1.5 text-xs font-semibold"><CheckCircle2 className="w-3.5 h-3.5" /> Added ({sel.qty})</span>
                        ) : (
                          <button type="button" className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-teal-600 hover:text-teal-600 px-3 py-1.5 text-xs font-medium transition" onClick={() => add(i)}>
                            <Plus className="w-3.5 h-3.5" /> Add
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* STEP 4 */}
            <section className={`${panel} p-5 sm:p-6 space-y-3`}>
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">4</span>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Store & Splicing Notes (Optional)</h2>
              </div>
              <textarea className={inp} rows={2} placeholder="Mention specific ONU brand preference (e.g. XPON vs EPON), splitter ratio (1:8 / 1:16), or delivery instructions…" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </section>
          </div>

          {/* Summary cart */}
          <div className="lg:col-span-4 lg:sticky lg:top-20">
            <div className={`${panel} p-5 space-y-4`}>
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">Requisition Summary</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{P.title} {ref ? `· ${ref}` : ""}</p>
                </div>
                <span className="rounded-full bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 px-2.5 py-1 text-xs font-bold">{lines.length} {lines.length === 1 ? "Item" : "Items"}</span>
              </div>

              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-1 font-medium text-slate-700 dark:text-slate-300">Priority: {urgency}</span>
                {popZone && <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-1 font-medium text-slate-700 dark:text-slate-300">Zone: {popZone}</span>}
              </div>

              {lines.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center space-y-2">
                  <Layers className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-400">Your requisition list is empty</p>
                  <p className="text-xs text-slate-400">Select equipment or cables from Step 3 to build your request.</p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[420px] overflow-auto pr-1">
                  {lines.map((l) => {
                    const it = items.find((i) => i.id === l.item_id);
                    const step = it?.tracking === "LENGTH_BASED" ? 10 : 1;
                    return (
                      <div key={l.item_id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-3 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">{l.item_name}</span>
                          <button type="button" title="Remove item" aria-label={`Remove ${l.item_name}`} className="text-slate-400 hover:text-red-600 transition p-0.5" onClick={() => remove(l.item_id)}><Trash2 className="w-4 h-4" /></button>
                        </div>
                        <div className="flex items-center gap-2">
                          <button type="button" aria-label="Decrease" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5 hover:bg-slate-100" onClick={() => setQty(l.item_id, l.qty - step)}><Minus className="w-3.5 h-3.5" /></button>
                          <input className={inp + " text-center font-semibold py-1"} type="number" min={1} value={l.qty} onChange={(e) => setQty(l.item_id, Number(e.target.value))} />
                          <button type="button" aria-label="Increase" className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5 hover:bg-slate-100" onClick={() => setQty(l.item_id, l.qty + step)}><Plus className="w-3.5 h-3.5" /></button>
                          <span className="text-xs font-medium text-slate-500 w-14 text-right">{qtyLabel(it)}</span>
                        </div>
                        {it && l.qty > it.current_stock && (
                          <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1"><AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Only {it.current_stock} {qtyLabel(it)} in store.</p>
                        )}
                        <input className={inp + " text-xs py-1.5"} placeholder="Item note (e.g. SC/APC, 4-core)…" value={l.note ?? ""} onChange={(e) => setNote(l.item_id, e.target.value)} />
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pt-2 space-y-2">
                <button className={btn + " w-full py-2.5 font-semibold shadow-sm"} disabled={!canSubmit}>Submit Requisition</button>
                {!canSubmit && lines.length > 0 && needsRef && <p className="text-xs text-amber-600 text-center">Please enter <b>{P.ref}</b> in Step 2 to submit.</p>}
              </div>
              <Msg m={msg} />
            </div>
          </div>
        </form>
      )}

      {/* ---------------- Approval Queue & History ---------------- */}
      <section id="req-queue" className={`${panel} p-5 sm:p-6 space-y-5 scroll-mt-20`}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">{approver ? "Store Approval Queue & History" : "My Requisition Requests"}</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {approver ? "Urgent and pending requests come first. Open one to assign serials or drums and issue it." : "Track approval status and issued serial numbers for your jobs."}
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input className={inp + " pl-9 text-sm"} aria-label="Search requisitions" placeholder="Search ID, client, tech, item…" value={lq} onChange={(e) => { setLq(e.target.value); setShownCount(PAGE); }} />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {(["ALL", "PENDING", "APPROVED_ISSUED", "REJECTED"] as const).map((s) => (
            <button key={s} onClick={() => { setTab(s); setOnlyUrgent(false); setShownCount(PAGE); }} aria-pressed={tab === s}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border transition ${tab === s ? "bg-slate-900 text-white border-slate-900 dark:bg-teal-600 dark:border-teal-600" : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"}`}>
              {s === "ALL" ? "All Requests" : STATUS[s].label} ({count(s)})
            </button>
          ))}
          {onlyUrgent && (
            <button type="button" onClick={() => setOnlyUrgent(false)} className="inline-flex items-center gap-1 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white">
              Urgent only <X className="h-3 w-3" />
            </button>
          )}
        </div>

        {list.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">No requisitions match your current filter.</div>
        ) : (
          <div className="space-y-3">
            {visible.map((r) => {
              const p = PURPOSES.find((x) => x.key === r.purpose);
              const PIcon = p?.Icon ?? Package;
              const st = STATUS[r.status as keyof typeof STATUS] ?? { ...UNKNOWN_STATUS, label: String(r.status) };
              const StIcon = st.Icon;
              return (
                <article key={r.id} className={`rounded-xl border border-l-4 border-slate-200 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-900/60 hover:border-slate-300 dark:hover:border-slate-700 p-4 sm:p-5 transition space-y-3 ${r.status === "PENDING" && r.urgency === "HIGH" ? "border-l-red-500" : st.bar}`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold text-sm text-slate-900 dark:text-white"><PIcon className="w-4 h-4 text-teal-600" /> {p?.title ?? r.purpose}</span>
                      {r.reference && <span className="rounded-md bg-slate-200/70 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">{r.reference}</span>}
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}><StIcon className="w-3.5 h-3.5" /> {st.label}</span>
                      {r.urgency === "HIGH" && <span className="inline-flex items-center rounded-full bg-red-600 text-white px-2.5 py-0.5 text-xs font-semibold">Urgent</span>}
                    </div>
                    <div className="flex items-center gap-2.5">
                      {approver && r.status === "PENDING" && (
                        <button type="button" className={btn + " inline-flex items-center gap-1.5 !py-1.5 text-xs font-semibold"} onClick={() => setProcessId(r.id)}>
                          <Package className="w-3.5 h-3.5" /> Process & issue
                        </button>
                      )}
                      {isAdmin && <DeleteBtn onDelete={() => deleteDoc(doc(db, "requisitions", r.id))} />}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>Requested by <b className="text-slate-700 dark:text-slate-300">{r.requested_by_name}</b></span>
                    <span>{stamp(r.created_at)}</span>
                    {r.needed_by && <span className="text-amber-700 dark:text-amber-400 font-medium">Target: {r.needed_by}</span>}
                  </div>

                  {(r.reason || r.contact_name || r.contact_phone || r.address) && (
                    <div className="flex flex-wrap gap-3 rounded-lg bg-white dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      {r.reason && <span className="flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5 text-amber-600" /><b>{r.reason}</b>{r.old_serial && <span className="font-mono text-slate-500">(Old: {r.old_serial})</span>}</span>}
                      {(r.contact_name || r.contact_phone) && <span className="flex items-center gap-1.5"><User className="w-3.5 h-3.5 text-slate-400" />{[r.contact_name, r.contact_phone].filter(Boolean).join(" · ")}</span>}
                      {r.address && <span className="flex items-center gap-1.5"><MapPin className="w-3.5 h-3.5 text-slate-400" /> {r.address}</span>}
                    </div>
                  )}

                  <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-xs dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-800">
                    {r.lines.map((l, i) => {
                      const it = items.find((x) => x.id === l.item_id);
                      const showStock = approver && r.status === "PENDING" && it;
                      const short = showStock && it!.current_stock < l.qty;
                      return (
                        <div key={i} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                          <div className="min-w-0">
                            <span className="font-semibold text-slate-900 dark:text-slate-100">{l.item_name}</span>
                            {l.note && <span className="text-slate-500"> — {l.note}</span>}
                            {l.serials?.length ? <div className="font-mono text-[11px] text-teal-700 dark:text-teal-400">SN/MAC: {l.serials.join(", ")}</div> : null}
                            {l.drum_id ? <div className="font-mono text-[11px] text-blue-700 dark:text-blue-400">Drum ID: {l.drum_id}</div> : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="rounded-full bg-teal-600 px-2 py-0.5 font-semibold text-white">× {l.qty} {qtyLabel(it)}</span>
                            {showStock && <span className={`rounded-full border px-2 py-0.5 font-medium ${stockBadge(it!).c}`}>In store: {stockBadge(it!).t}</span>}
                            {short && <span className="font-semibold text-red-600">Short</span>}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {r.notes && <p className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-1.5"><FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" /> {r.notes}</p>}
                  {r.rejection_reason && <p className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-3 py-2 rounded-lg">Rejection reason: {r.rejection_reason}</p>}
                  {r.processed_at && <p className="text-[11px] text-slate-400">Processed on {stamp(r.processed_at)}</p>}
                </article>
              );
            })}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-500">
              <span>Showing {visible.length} of {list.length}</span>
              {list.length > shownCount && <button type="button" className={btn2} onClick={() => setShownCount(shownCount + PAGE)}>Show more</button>}
            </div>
          </div>
        )}
      </section>

      {active && approver && (
        <ProcessDrawer key={active.id} req={active} items={items} onClose={() => setProcessId(null)} onDone={(m) => { setProcessId(null); setNotice(m); }} />
      )}

      {notice && (
        <div role="status" className="fixed bottom-5 right-5 z-[60] flex max-w-sm items-start gap-2.5 rounded-xl border border-emerald-200 bg-white px-4 py-3 text-sm shadow-xl dark:border-emerald-900 dark:bg-slate-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <span className="text-slate-800 dark:text-slate-100">{notice}</span>
          <button type="button" aria-label="Dismiss" className="ml-2 text-slate-400 hover:text-slate-700" onClick={() => setNotice("")}><X className="h-4 w-4" /></button>
        </div>
      )}
    </div>
  );
}