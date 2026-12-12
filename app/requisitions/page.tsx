"use client";
import { useMemo, useState } from "react";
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
  Phone, Calendar, FileText, Sparkles, ChevronDown, ChevronUp, ShieldAlert,
  Layers, Cpu, ArrowRightLeft
} from "lucide-react";

/* ---------------- ISP Configuration & Constants ---------------- */
const PURPOSES: {
  key: Purpose;
  Icon: any;
  title: string;
  hint: string;
  ref: string;
  badge: string;
}[] = [
  {
    key: "New Client Connection",
    Icon: Home,
    title: "New FTTH Connection",
    hint: "ONU, drop fiber, patch cord & TJ box for new subscriber",
    ref: "Client ID / PPPoE User",
    badge: "Installation",
  },
  {
    key: "Existing Client",
    Icon: RefreshCw,
    title: "Existing Client Service",
    hint: "ONU swap, router upgrade, shifting or reconnection",
    ref: "Client ID / PPPoE User",
    badge: "Support",
  },
  {
    key: "Ticket/Maintenance",
    Icon: Wrench,
    title: "Ticket & Fiber Maintenance",
    hint: "Link down repair, core splicing, joint enclosure & sleeves",
    ref: "Ticket # / OLT-PON Port",
    badge: "Maintenance",
  },
  {
    key: "POP Setup",
    Icon: Radio,
    title: "POP / Distribution Setup",
    hint: "OLT, SFP module, switch, splitter, ODF & backbone cable",
    ref: "POP / Sub-POP Name",
    badge: "Infrastructure",
  },
  {
    key: "Personal Field Stock",
    Icon: Briefcase,
    title: "Field Tech Van / Bag Stock",
    hint: "Buffer stock (connectors, sleeves, ties, patch cords)",
    ref: "Technician / Team Name",
    badge: "Buffer Stock",
  },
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
  PENDING: {
    label: "Pending Approval",
    Icon: Clock,
    cls: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
  },
  APPROVED_ISSUED: {
    label: "Approved & Issued",
    Icon: CheckCircle2,
    cls: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
  },
  REJECTED: {
    label: "Rejected",
    Icon: XCircle,
    cls: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/50 dark:text-red-300 dark:border-red-800",
  },
} as const;

const stockBadge = (i: InventoryItem) =>
  i.current_stock <= 0
    ? { t: "Out of stock", c: "bg-red-50 text-red-700 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800" }
    : i.current_stock <= i.min_stock
    ? { t: `Low · ${i.current_stock} ${i.unit}`, c: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800" }
    : { t: `${i.current_stock.toLocaleString("en-BD")} ${i.unit}`, c: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800" };

const qtyLabel = (i?: InventoryItem) => (i?.tracking === "LENGTH_BASED" ? "meters" : i?.unit ?? "pcs");
const lbl = "text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5";

/* ---------------- Approver Fulfillment Panel ---------------- */
function Fulfil({ req, items }: { req: Requisition; items: InventoryItem[] }) {
  const { user } = useAuth();
  const { msg, run } = useAction();
  const [lines, setLines] = useState<IssueLine[]>(req.lines.map(l => ({ item_id: l.item_id, qty: l.qty })));
  const [reason, setReason] = useState("");
  const [showReject, setShowReject] = useState(false);

  return (
    <div className="mt-4 rounded-xl border border-teal-200/80 dark:border-teal-800/80 bg-gradient-to-b from-teal-50/60 to-white dark:from-teal-950/30 dark:to-slate-900 p-4 sm:p-5 space-y-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-teal-100 dark:border-teal-900 pb-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <Package className="w-4 h-4 text-teal-600" /> Store Fulfillment & Serial Allocation
          </h4>
          <p className="text-xs text-slate-500">Verify stock levels, assign MAC/Serial numbers or fiber drum IDs before issuing.</p>
        </div>
        {req.old_serial && (
          <div className="flex items-center gap-2 rounded-lg bg-amber-100/80 dark:bg-amber-950/80 border border-amber-300 dark:border-amber-800 px-3 py-1.5 text-xs text-amber-900 dark:text-amber-200">
            <ArrowRightLeft className="w-3.5 h-3.5 shrink-0" />
            <span>RMA Return Expected: <b>{req.old_serial}</b></span>
          </div>
        )}
      </div>

      <div className="space-y-3">
        {req.lines.map((l, i) => {
          const it = items.find(x => x.id === l.item_id);
          if (!it) {
            return (
              <div key={i} className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4" /> {l.item_name}: Item no longer exists in master inventory.
              </div>
            );
          }
          const insufficient = it.current_stock < l.qty;
          return (
            <div key={i} className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5 shadow-2xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm text-slate-900 dark:text-slate-100">{l.item_name}</span>
                  <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-bold text-slate-700 dark:text-slate-300">
                    Req: {l.qty} {qtyLabel(it)}
                  </span>
                </div>
                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${stockBadge(it).c}`}>
                  Stock: {stockBadge(it).t}
                </span>
              </div>

              {l.note && (
                <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/60 px-2.5 py-1.5 rounded-md">
                  Note: {l.note}
                </p>
              )}

              {insufficient && (
                <p className="text-xs text-red-600 flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" /> Insufficient stock to fulfill full requested quantity.
                </p>
              )}

              {it.tracking === "SERIALIZED" && (
                <p className="text-xs text-teal-700 dark:text-teal-400 font-medium">
                  Select exactly {l.qty} serial / MAC address(es) from available stock:
                </p>
              )}

              <LinePicker
                item={it}
                value={lines[i]}
                onChange={v => setLines(lines.map((x, k) => (k === i ? v : x)))}
              />
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
        <button
          type="button"
          className={btn + " flex items-center gap-2 shadow-sm"}
          onClick={() => user && run(() => fulfillRequisition(user, req.id, lines), "Requisition approved & stock issued")}
        >
          <CheckCircle2 className="w-4 h-4" /> Approve & Issue Stock
        </button>

        {!showReject ? (
          <button
            type="button"
            onClick={() => setShowReject(true)}
            className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400 px-3 py-2 rounded-lg hover:bg-red-50 dark:hover:bg-red-950/40 transition"
          >
            Reject Requisition…
          </button>
        ) : (
          <div className="flex flex-1 sm:max-w-md items-center gap-2">
            <input
              className={inp + " text-xs"}
              placeholder="Enter rejection reason (required)…"
              value={reason}
              onChange={e => setReason(e.target.value)}
            />
            <button
              type="button"
              disabled={!reason.trim()}
              className="rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-medium px-3 py-2 transition shrink-0"
              onClick={() => user && reason.trim() && run(() => rejectRequisition(user, req.id, reason.trim()), "Requisition rejected")}
            >
              Confirm Reject
            </button>
          </div>
        )}
      </div>
      <Msg m={msg} />
    </div>
  );
}

/* ---------------- Main Page ---------------- */
export default function Requisitions() {
  const { user, can } = useAuth();
  const { msg, run } = useAction();
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");
  const approver = can("can_approve_requests");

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
  const [popZone, setPopZone] = useState(""); // ISP specific: OLT / Zone
  const [techName, setTechName] = useState(""); // ISP specific: Assigned field tech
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
  const [open, setOpen] = useState<string | null>(null);
  const [tab, setTab] = useState<"ALL" | Requisition["status"]>("ALL");
  const [lq, setLq] = useState("");

  const P = PURPOSES.find(p => p.key === purpose)!;
  const isClient = purpose === "New Client Connection" || purpose === "Existing Client";
  const needsRef = purpose !== "Personal Field Stock";

  const cats = useMemo(() => ["All", ...Array.from(new Set(items.map(i => i.category))).sort()], [items]);
  const shown = items.filter(
    i =>
      (cat === "All" || i.category === cat) &&
      (!search || `${i.name} ${i.brand_model} ${i.category}`.toLowerCase().includes(search.toLowerCase()))
  );

  const inCart = (id: string) => lines.find(l => l.item_id === id);
  const add = (i: InventoryItem) => {
    if (!inCart(i.id)) {
      // Smart ISP default: 100m for length-based fiber, 1 pc for hardware
      const defaultQty = i.tracking === "LENGTH_BASED" ? 100 : 1;
      setLines([...lines, { item_id: i.id, item_name: i.name, qty: defaultQty }]);
    }
  };
  const setQty = (id: string, q: number) =>
    setLines(lines.map(l => (l.item_id === id ? { ...l, qty: Math.max(1, q || 1) } : l)));
  const setNote = (id: string, note: string) =>
    setLines(lines.map(l => (l.item_id === id ? { ...l, note } : l)));
  const remove = (id: string) => setLines(lines.filter(l => l.item_id !== id));

  // Quick ISP FTTH Kit Auto-fill (matches keywords from your existing items)
  const applyFtthPreset = () => {
    const keywords = [
      { kw: "onu", qty: 1 },
      { kw: "patch", qty: 1 },
      { kw: "drop", qty: 100 },
      { kw: "tj", qty: 1 },
    ];
    const matched: RequisitionLine[] = [];
    keywords.forEach(({ kw, qty }) => {
      const found = items.find(it => it.name.toLowerCase().includes(kw) && it.current_stock > 0);
      if (found && !matched.some(m => m.item_id === found.id)) {
        matched.push({ item_id: found.id, item_name: found.name, qty });
      }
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
    ]
      .filter(Boolean)
      .join(" | ");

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
        lines: lines.map(l => ({ ...l, note: l.note || undefined })),
      });
      setLines([]);
      setRef("");
      setPopZone("");
      setTechName("");
      setNotes("");
      setCName("");
      setCPhone("");
      setAddr("");
      setNeedBy("");
      setOldSerial("");
      setOldRecovered(false);
    }, "Requisition submitted successfully. Track approval status below.");
  };

  // Metrics & Filtering
  const sorted = useMemo(() => [...reqs].sort((a, b) => b.created_at - a.created_at), [reqs]);
  const pendingCount = sorted.filter(r => r.status === "PENDING").length;
  const urgentPendingCount = sorted.filter(r => r.status === "PENDING" && r.urgency === "HIGH").length;
  const issuedCount = sorted.filter(r => r.status === "APPROVED_ISSUED").length;

  const count = (s: "ALL" | Requisition["status"]) =>
    s === "ALL" ? sorted.length : sorted.filter(r => r.status === s).length;

  const list = sorted.filter(
    r =>
      (tab === "ALL" || r.status === tab) &&
      (!lq ||
        `${r.reference} ${r.requested_by_name} ${r.purpose} ${r.contact_name ?? ""} ${r.lines.map(l => l.item_name).join(" ")}`
          .toLowerCase()
          .includes(lq.toLowerCase()))
  );

  return (
    <div className="max-w-7xl mx-auto space-y-8 pb-12">
      {/* ---------------- Top Operational Header & KPI Strip ---------------- */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400 mb-1">
            <Cpu className="w-4 h-4" /> ISP Store & Field Operations
          </div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Material Requisitions
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
            Request ONUs, fiber optic cables, splicing gear, and POP hardware with live stock verification.
          </p>
        </div>

        {/* Mini KPI Cards */}
        <div className="grid grid-cols-3 gap-3 shrink-0">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 shadow-2xs">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-500" /> Pending
            </div>
            <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{pendingCount}</div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 shadow-2xs">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-red-500" /> Urgent
            </div>
            <div className="text-xl font-bold text-red-600 dark:text-red-400 mt-0.5">{urgentPendingCount}</div>
          </div>
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 shadow-2xs">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" /> Issued
            </div>
            <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">{issuedCount}</div>
          </div>
        </div>
      </div>

      {/* ---------------- Request Builder Form ---------------- */}
      {can("can_request_stock") && (
        <form onSubmit={submit} className="grid gap-6 lg:grid-cols-12 items-start">
          {/* Left 8 Columns: Steps */}
          <div className="lg:col-span-8 space-y-6">
            {/* STEP 1: Purpose */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xs space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">1</span>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">Deployment Purpose</h2>
                </div>
                {purpose === "New Client Connection" && (
                  <button
                    type="button"
                    onClick={applyFtthPreset}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-teal-50 hover:bg-teal-100 dark:bg-teal-950/60 dark:hover:bg-teal-900/60 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 px-3 py-1.5 text-xs font-medium transition"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Auto-fill Standard FTTH Kit
                  </button>
                )}
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {PURPOSES.map(p => {
                  const Icon = p.Icon;
                  const active = purpose === p.key;
                  return (
                    <button
                      type="button"
                      key={p.key}
                      onClick={() => setPurpose(p.key)}
                      className={`group text-left rounded-xl border p-4 transition-all ${
                        active
                          ? "border-teal-600 bg-teal-50/60 dark:bg-teal-950/30 ring-2 ring-teal-600/20"
                          : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className={`p-2 rounded-lg ${active ? "bg-teal-600 text-white" : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"}`}>
                          <Icon className="w-4 h-4" />
                        </div>
                        <span className="text-[11px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                          {p.badge}
                        </span>
                      </div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-white mt-3">{p.title}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">{p.hint}</div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* STEP 2: ISP Technical & Subscriber Details */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xs space-y-5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">2</span>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Job & Subscriber Details</h2>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className={lbl}>
                    {P.ref} {needsRef && <span className="text-red-500">*</span>}
                  </label>
                  <input
                    className={inp}
                    value={ref}
                    onChange={e => setRef(e.target.value)}
                    required={needsRef}
                    placeholder={`e.g. ${purpose === "POP Setup" ? "Gulshan-POP-02" : purpose === "Ticket/Maintenance" ? "TKT-4092 / PON-03" : "CID-10482"}`}
                  />
                </div>

                <div>
                  <label className={lbl}>
                    <Radio className="w-3.5 h-3.5" /> POP / OLT / Area Zone
                  </label>
                  <input
                    className={inp}
                    value={popZone}
                    onChange={e => setPopZone(e.target.value)}
                    placeholder="e.g. Agrabad POP / OLT-1 PON-4"
                  />
                </div>

                <div>
                  <label className={lbl}>
                    <User className="w-3.5 h-3.5" /> Assigned Technician / Splicer
                  </label>
                  <input
                    className={inp}
                    value={techName}
                    onChange={e => setTechName(e.target.value)}
                    placeholder="Field engineer handling the task"
                  />
                </div>

                <div>
                  <label className={lbl}>
                    <Calendar className="w-3.5 h-3.5" /> Target Date (Optional)
                  </label>
                  <input className={inp} type="date" value={needBy} onChange={e => setNeedBy(e.target.value)} />
                </div>

                {purpose === "Existing Client" && (
                  <div className="sm:col-span-2 rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20 p-4 grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className={lbl}>Service / Replacement Reason *</label>
                      <select className={inp} value={reason} onChange={e => setReason(e.target.value)}>
                        {REASONS.map(r => (
                          <option key={r}>{r}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={lbl}>Old ONU / Router Serial or MAC</label>
                      <input
                        className={inp}
                        value={oldSerial}
                        onChange={e => setOldSerial(e.target.value)}
                        placeholder="e.g. ZTEGC8A192B0"
                      />
                    </div>
                    {oldSerial.trim() && (
                      <label className="sm:col-span-2 flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={oldRecovered}
                          onChange={e => setOldRecovered(e.target.checked)}
                          className="rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                        />
                        Faulty/old device has already been collected from subscriber premises (ready for RMA handover)
                      </label>
                    )}
                  </div>
                )}

                {isClient && (
                  <div className="sm:col-span-2 grid gap-4 sm:grid-cols-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div>
                      <label className={lbl}>
                        <User className="w-3.5 h-3.5" /> Subscriber Name
                      </label>
                      <input className={inp} value={cName} onChange={e => setCName(e.target.value)} placeholder="Customer full name" />
                    </div>
                    <div>
                      <label className={lbl}>
                        <Phone className="w-3.5 h-3.5" /> Subscriber Phone
                      </label>
                      <input className={inp} value={cPhone} onChange={e => setCPhone(e.target.value)} placeholder="01XXXXXXXXX" />
                    </div>
                    <div className="sm:col-span-2">
                      <label className={lbl}>
                        <MapPin className="w-3.5 h-3.5" /> {purpose === "New Client Connection" ? "Installation Address / Building & Floor" : "Subscriber Address"}
                      </label>
                      <input className={inp} value={addr} onChange={e => setAddr(e.target.value)} placeholder="House, Road, Block, Landmark..." />
                    </div>
                  </div>
                )}
              </div>

              {/* Priority Selector */}
              <div className="pt-2">
                <label className={lbl}>SLA / Urgency Level</label>
                <div className="grid grid-cols-3 gap-3">
                  {URGENCY.map(u => {
                    const active = urgency === u.key;
                    return (
                      <button
                        type="button"
                        key={u.key}
                        onClick={() => setUrgency(u.key)}
                        className={`rounded-xl border-2 p-3 text-left transition ${
                          active ? u.active : "border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 hover:bg-slate-100/70"
                        }`}
                      >
                        <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                          <span className={`w-2 h-2 rounded-full ${u.dot}`} />
                          {u.label}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">{u.hint}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* STEP 3: Equipment & Cable Catalog */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">3</span>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white">Select Hardware & Cables</h2>
                </div>
                <span className="text-xs text-slate-500">{shown.length} items available</span>
              </div>

              {/* Search & Category Pills */}
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  className={inp + " pl-10"}
                  placeholder="Search ONU (EPON/GPON), dual-band router, drop fiber, SFP, splitter, patch cord…"
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                />
              </div>

              <div className="flex flex-wrap gap-1.5">
                {cats.map(c => (
                  <button
                    type="button"
                    key={c}
                    onClick={() => setCat(c)}
                    className={`rounded-full px-3 py-1 text-xs font-medium border transition ${
                      cat === c
                        ? "bg-teal-600 text-white border-teal-600 shadow-2xs"
                        : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>

              {/* Catalog Scroll Area */}
              <div className="max-h-96 overflow-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                {shown.length === 0 && (
                  <div className="p-8 text-center text-sm text-slate-500">
                    No matching inventory items found. Try clearing your filter.
                  </div>
                )}
                {shown.map(i => {
                  const b = stockBadge(i);
                  const sel = inCart(i.id);
                  return (
                    <div
                      key={i.id}
                      className={`flex items-center justify-between gap-3 p-3.5 transition ${
                        sel ? "bg-teal-50/40 dark:bg-teal-950/20" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"
                      }`}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">{i.name}</span>
                          {i.tracking === "SERIALIZED" && (
                            <span className="hidden md:inline-block text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                              Serial/MAC
                            </span>
                          )}
                          {i.tracking === "LENGTH_BASED" && (
                            <span className="hidden md:inline-block text-[10px] font-medium uppercase tracking-wider px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400">
                              Drum/Meter
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {[i.brand_model, i.category].filter(Boolean).join(" · ")}
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className={`hidden sm:inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${b.c}`}>
                          {b.t}
                        </span>
                        {sel ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 px-2.5 py-1.5 text-xs font-semibold">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Added ({sel.qty})
                          </span>
                        ) : (
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-teal-600 hover:text-teal-600 px-3 py-1.5 text-xs font-medium transition"
                            onClick={() => add(i)}
                          >
                            <Plus className="w-3.5 h-3.5" /> Add
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* STEP 4: Store Instructions */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xs space-y-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-teal-600 text-xs font-bold text-white">4</span>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">Store & Splicing Notes (Optional)</h2>
              </div>
              <textarea
                className={inp}
                rows={2}
                placeholder="Mention specific ONU brand preference (e.g. XPON vs EPON), splitter ratio (1:8 / 1:16), or delivery instructions…"
                value={notes}
                onChange={e => setNotes(e.target.value)}
              />
            </section>
          </div>

          {/* Right 4 Columns: Sticky Requisition Summary Cart */}
          <div className="lg:col-span-4 lg:sticky lg:top-20">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">Requisition Summary</h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {P.title} {ref ? `· ${ref}` : ""}
                  </p>
                </div>
                <span className="rounded-full bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 px-2.5 py-1 text-xs font-bold">
                  {lines.length} {lines.length === 1 ? "Item" : "Items"}
                </span>
              </div>

              {/* Meta Pills */}
              <div className="flex flex-wrap gap-1.5 text-xs">
                <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-1 font-medium text-slate-700 dark:text-slate-300">
                  Priority: {urgency}
                </span>
                {popZone && (
                  <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-1 font-medium text-slate-700 dark:text-slate-300">
                    Zone: {popZone}
                  </span>
                )}
              </div>

              {/* Cart Items */}
              {lines.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-6 text-center space-y-2">
                  <Layers className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
                  <p className="text-sm font-medium text-slate-600 dark:text-slate-400">Your requisition list is empty</p>
                  <p className="text-xs text-slate-400">Select equipment or cables from Step 3 to build your request.</p>
                </div>
              ) : (
                <div className="space-y-3 max-h-[420px] overflow-auto pr-1">
                  {lines.map(l => {
                    const it = items.find(i => i.id === l.item_id);
                    const step = it?.tracking === "LENGTH_BASED" ? 10 : 1;
                    return (
                      <div
                        key={l.item_id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 p-3 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">{l.item_name}</span>
                          <button
                            type="button"
                            title="Remove item"
                            className="text-slate-400 hover:text-red-600 transition p-0.5"
                            onClick={() => remove(l.item_id)}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5 hover:bg-slate-100"
                            onClick={() => setQty(l.item_id, l.qty - step)}
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            className={inp + " text-center font-semibold py-1"}
                            type="number"
                            min={1}
                            value={l.qty}
                            onChange={e => setQty(l.item_id, Number(e.target.value))}
                          />
                          <button
                            type="button"
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-1.5 hover:bg-slate-100"
                            onClick={() => setQty(l.item_id, l.qty + step)}
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                          <span className="text-xs font-medium text-slate-500 w-14 text-right">{qtyLabel(it)}</span>
                        </div>

                        {it && l.qty > it.current_stock && (
                          <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0" /> Only {it.current_stock} {qtyLabel(it)} in store.
                          </p>
                        )}

                        <input
                          className={inp + " text-xs py-1.5"}
                          placeholder="Item note (e.g. SC/APC, 4-core)…"
                          value={l.note ?? ""}
                          onChange={e => setNote(l.item_id, e.target.value)}
                        />
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pt-2 space-y-2">
                <button className={btn + " w-full py-2.5 font-semibold shadow-sm"} disabled={!canSubmit}>
                  Submit Requisition
                </button>
                {!canSubmit && lines.length > 0 && needsRef && (
                  <p className="text-xs text-amber-600 text-center">
                    Please enter <b>{P.ref}</b> in Step 2 to submit.
                  </p>
                )}
              </div>
              <Msg m={msg} />
            </div>
          </div>
        </form>
      )}

      {/* ---------------- Requisition History & Approval Queue ---------------- */}
      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              {approver ? "Store Approval Queue & History" : "My Requisition Requests"}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {approver
                ? "Review field requests, assign serials/drums, and issue equipment."
                : "Track approval status and issued serial numbers for your jobs."}
            </p>
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              className={inp + " pl-9 text-sm"}
              placeholder="Search ID, client, tech, item…"
              value={lq}
              onChange={e => setLq(e.target.value)}
            />
          </div>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          {(["ALL", "PENDING", "APPROVED_ISSUED", "REJECTED"] as const).map(s => (
            <button
              key={s}
              onClick={() => setTab(s)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border transition ${
                tab === s
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-teal-600 dark:border-teal-600"
                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              {s === "ALL" ? "All Requests" : STATUS[s].label} ({count(s)})
            </button>
          ))}
        </div>

        {/* Requisition Cards */}
        {list.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-10 text-center text-sm text-slate-500">
            No requisitions match your current filter.
          </div>
        ) : (
          <div className="space-y-3.5">
            {list.map(r => {
              const p = PURPOSES.find(x => x.key === r.purpose);
              const PIcon = p?.Icon ?? Package;
              const st = STATUS[r.status];
              const StIcon = st.Icon;
              const isOpen = open === r.id;

              return (
                <div
                  key={r.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-900/60 hover:border-slate-300 dark:hover:border-slate-700 p-4 sm:p-5 transition space-y-3"
                >
                  {/* Top Row */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold text-sm text-slate-900 dark:text-white">
                        <PIcon className="w-4 h-4 text-teal-600" /> {p?.title ?? r.purpose}
                      </span>

                      {r.reference && (
                        <span className="rounded-md bg-slate-200/70 dark:bg-slate-800 px-2.5 py-0.5 text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">
                          {r.reference}
                        </span>
                      )}

                      <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}>
                        <StIcon className="w-3.5 h-3.5" /> {st.label}
                      </span>

                      {r.urgency === "HIGH" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-600 text-white px-2.5 py-0.5 text-xs font-semibold">
                          Urgent
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2.5">
                      {approver && r.status === "PENDING" && (
                        <button
                          type="button"
                          className={btn2 + " inline-flex items-center gap-1.5 text-xs font-semibold"}
                          onClick={() => setOpen(isOpen ? null : r.id)}
                        >
                          {isOpen ? (
                            <>
                              Close <ChevronUp className="w-3.5 h-3.5" />
                            </>
                          ) : (
                            <>
                              Process & Issue <ChevronDown className="w-3.5 h-3.5" />
                            </>
                          )}
                        </button>
                      )}
                      <DeleteBtn onDelete={() => deleteDoc(doc(db, "requisitions", r.id))} />
                    </div>
                  </div>

                  {/* Metadata Line */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span>
                      Requested by <b className="text-slate-700 dark:text-slate-300">{r.requested_by_name}</b>
                    </span>
                    <span>{new Date(r.created_at).toLocaleString()}</span>
                    {r.needed_by && (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">Target: {r.needed_by}</span>
                    )}
                  </div>

                  {/* Subscriber / Replacement Details */}
                  {(r.reason || r.contact_name || r.contact_phone || r.address) && (
                    <div className="flex flex-wrap gap-3 rounded-lg bg-white dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800 px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
                      {r.reason && (
                        <span className="flex items-center gap-1.5">
                          <RefreshCw className="w-3.5 h-3.5 text-amber-600" />
                          <b>{r.reason}</b>
                          {r.old_serial && <span className="font-mono text-slate-500">(Old: {r.old_serial})</span>}
                        </span>
                      )}
                      {(r.contact_name || r.contact_phone) && (
                        <span className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          {[r.contact_name, r.contact_phone].filter(Boolean).join(" · ")}
                        </span>
                      )}
                      {r.address && (
                        <span className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-slate-400" /> {r.address}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Requested & Issued Line Items */}
                  <div className="flex flex-wrap gap-2">
                    {r.lines.map((l, i) => (
                      <div
                        key={i}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs space-y-1"
                      >
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {l.qty}× {l.item_name}
                          {l.note && <span className="font-normal text-slate-500"> — {l.note}</span>}
                        </div>
                        {l.serials?.length ? (
                          <div className="font-mono text-[11px] text-teal-700 dark:text-teal-400">
                            SN/MAC: {l.serials.join(", ")}
                          </div>
                        ) : null}
                        {l.drum_id ? (
                          <div className="font-mono text-[11px] text-blue-700 dark:text-blue-400">
                            Drum ID: {l.drum_id}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>

                  {/* Notes & Rejection Info */}
                  {r.notes && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 flex items-start gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" /> {r.notes}
                    </p>
                  )}
                  {r.rejection_reason && (
                    <p className="text-xs font-medium text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 px-3 py-2 rounded-lg">
                      Rejection Reason: {r.rejection_reason}
                    </p>
                  )}
                  {r.processed_at && (
                    <p className="text-[11px] text-slate-400">
                      Processed on {new Date(r.processed_at).toLocaleString()}
                    </p>
                  )}

                  {/* Expandable Approver Drawer */}
                  {isOpen && <Fulfil req={r} items={items} />}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}