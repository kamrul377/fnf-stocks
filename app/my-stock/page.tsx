"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useQ } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { DeviceSerial, InventoryItem, Requisition } from "@/types/inventory";

const card =
  "rounded-2xl border border-slate-200/80 bg-white shadow-sm transition-colors dark:border-slate-800 dark:bg-slate-900/90";
const muted = "text-slate-500 dark:text-slate-400";
const input =
  "w-full rounded-xl border border-slate-300 bg-slate-50/50 py-2 pl-9 pr-8 text-sm outline-none transition focus:border-teal-600 focus:bg-white focus:ring-2 focus:ring-teal-600/20 dark:border-slate-700 dark:bg-slate-950 dark:focus:border-teal-500 dark:focus:bg-slate-900";

const since = (d: DeviceSerial) => d.history?.[d.history.length - 1]?.at ?? 0;
const formatDate = (at: number) =>
  at ? new Date(at).toLocaleDateString("en-GB", { dateStyle: "medium" }) : "—";
const formatDateTime = (at: number) =>
  new Date(at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
const daysAgo = (at: number) => {
  if (!at) return "";
  const d = Math.floor((Date.now() - at) / 86_400_000);
  return d <= 0 ? "Today" : d === 1 ? "1 day ago" : `${d} days ago`;
};

const PURPOSE: Record<string, string> = {
  "Personal Field Stock":
    "bg-teal-50 text-teal-700 ring-teal-600/25 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-400/25",
  "POP Setup":
    "bg-violet-50 text-violet-700 ring-violet-600/25 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-400/25",
};
const purposeStyle = (p: string) =>
  PURPOSE[p] ??
  "bg-sky-50 text-sky-700 ring-sky-600/25 dark:bg-sky-500/10 dark:text-sky-300 dark:ring-sky-400/25";

/* Crisp Inline SVG Icons */
const Icons = {
  Router: () => (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M5 12a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v4a2 2 0 01-2 2M5 12a2 2 0 00-2 2v4a2 2 0 002 2h14a2 2 0 002-2v-4a2 2 0 00-2-2m-2-4h.01M17 16h.01" />
    </svg>
  ),
  Clock: () => (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6l4 2m6-2a10 10 0 11-20 0 10 10 0 0120 0z" />
    </svg>
  ),
  CheckBadge: () => (
    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
    </svg>
  ),
  Search: () => (
    <svg className="h-4 w-4 text-slate-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
    </svg>
  ),
  Copy: () => (
    <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
    </svg>
  ),
  Check: () => (
    <svg className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  ),
  EmptyBox: () => (
    <svg className="mx-auto h-12 w-12 text-slate-300 dark:text-slate-700" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.4}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4" />
    </svg>
  ),
};

function CopyableCode({ value }: { value?: string }) {
  const [copied, setCopied] = useState(false);
  if (!value) return <span className={muted}>—</span>;

  const handleCopy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      title="Click to copy"
      className="group inline-flex items-center gap-1.5 rounded-md bg-slate-100/80 px-2 py-1 font-mono text-xs font-medium text-slate-700 transition hover:bg-teal-50 hover:text-teal-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-teal-950/60 dark:hover:text-teal-300"
    >
      <span>{value}</span>
      <span className="opacity-50 transition group-hover:opacity-100">
        {copied ? <Icons.Check /> : <Icons.Copy />}
      </span>
    </button>
  );
}

function Stat({
  icon,
  label,
  sublabel,
  value,
  iconBg,
  accent,
}: {
  icon: React.ReactNode;
  label: string;
  sublabel: string;
  value: React.ReactNode;
  iconBg: string;
  accent: string;
}) {
  return (
    <div className={`${card} relative flex items-center justify-between overflow-hidden p-5`}>
      <span className={`absolute inset-y-0 left-0 w-1 ${accent}`} />
      <div>
        <div className={`text-xs font-semibold uppercase tracking-wider ${muted}`}>{label}</div>
        <div className="mt-1 text-3xl font-bold tracking-tight tabular-nums">{value}</div>
        <div className={`mt-0.5 text-xs ${muted}`}>{sublabel}</div>
      </div>
      <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${iconBg}`}>
        {icon}
      </div>
    </div>
  );
}

export default function MyStock() {
  const { user } = useAuth();
  const items = useQ<InventoryItem>(() => collection(db, "items"), "i");
  const reqs = useQ<Requisition>(
    () => (user ? query(collection(db, "requisitions"), where("requested_by", "==", user.uid)) : null),
    `r-${user?.uid}`
  );

  const [all, setAll] = useState<DeviceSerial[]>([]);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedItem, setSelectedItem] = useState<string>("ALL");

  useEffect(() => {
    if (!user) return;
    return onSnapshot(
      query(collection(db, "serials"), where("holder_ref", "==", user.uid)),
      (s) => {
        setAll(s.docs.map((d) => d.data() as DeviceSerial));
        setErr("");
        setLoaded(true);
      },
      (e) => {
        setErr(e.message);
        setLoaded(true);
      }
    );
  }, [user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  const itemName = (id: string) => items.find((i) => i.id === id)?.name ?? id;

  const mine = useMemo(
    () => all.filter((d) => d.status === "WITH_TECHNICIAN").sort((a, b) => since(b) - since(a)),
    [all]
  );

  const summary = useMemo(() => {
    const m = new Map<string, number>();
    mine.forEach((d) => m.set(d.item_id, (m.get(d.item_id) ?? 0) + 1));
    return Array.from(m.entries())
      .map(([id, n]) => ({ id, n }))
      .sort((a, b) => b.n - a.n);
  }, [mine, items]); // eslint-disable-line react-hooks/exhaustive-deps

  const q = search.trim().toLowerCase();
  const shown = useMemo(
    () =>
      mine.filter((d) => {
        if (selectedItem !== "ALL" && d.item_id !== selectedItem) return false;
        if (!q) return true;
        return [itemName(d.item_id), d.serial_number, d.mac_address]
          .join(" ")
          .toLowerCase()
          .includes(q);
      }),
    [mine, selectedItem, q, items] // eslint-disable-line react-hooks/exhaustive-deps
  );

  const issuedAll = useMemo(
    () =>
      reqs
        .filter((r) => r.status === "APPROVED_ISSUED")
        .sort((a, b) => (b.processed_at ?? 0) - (a.processed_at ?? 0)),
    [reqs]
  );
  const issued = issuedAll.slice(0, 10);
  const pending = reqs.filter((r) => r.status === "PENDING").length;

  return (
    <div className="mx-auto max-w-6xl space-y-6 pb-8 text-slate-900 dark:text-slate-100">
      {/* Page Header */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">My Handover Stock</h1>
          <p className={`mt-1 text-sm ${muted}`}>
            Active serialized devices in your custody and recent requisition dispatches.
          </p>
        </div>
        {loaded && mine.length > 0 && (
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-teal-50 px-3 py-1 text-xs font-semibold text-teal-700 ring-1 ring-inset ring-teal-600/20 dark:bg-teal-500/10 dark:text-teal-300 dark:ring-teal-400/20">
            <span className="h-1.5 w-1.5 rounded-full bg-teal-500" />
            Live Inventory Synced
          </span>
        )}
      </div>

      {/* Error Alert */}
      {err && (
        <div
          role="alert"
          className="rounded-xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-800 dark:border-rose-900/80 dark:bg-rose-950/40 dark:text-rose-300"
        >
          <div className="font-semibold">Unable to load inventory data</div>
          <div className="mt-0.5 opacity-90">{err}</div>
          {err.includes("permission") && (
            <div className="mt-1.5 text-xs">
              Publish the latest <code className="rounded bg-rose-100 px-1 py-0.5 dark:bg-rose-900/50">firestore.rules</code> in Firebase and reload.
            </div>
          )}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Stat
          icon={<Icons.Router />}
          label="Devices in Hand"
          sublabel="Currently assigned to you"
          value={loaded ? mine.length : "—"}
          iconBg="bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-400"
          accent="bg-teal-500"
        />
        <Stat
          icon={<Icons.Clock />}
          label="Pending Requests"
          sublabel="Awaiting store approval"
          value={pending}
          iconBg="bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400"
          accent="bg-amber-500"
        />
        <Stat
          icon={<Icons.CheckBadge />}
          label="Issued Requisitions"
          sublabel="Total approved dispatches"
          value={issuedAll.length}
          iconBg="bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400"
          accent="bg-sky-500"
        />
      </div>

      {/* Devices With Me Section */}
      <section className={`${card} overflow-hidden`}>
        <div className="flex flex-col gap-3 border-b border-slate-200/80 p-5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold">Custody Devices</h2>
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {shown.length}
              </span>
            </div>
            <p className={`mt-0.5 text-xs ${muted}`}>
              Click any Serial or MAC address to copy it to clipboard.
            </p>
          </div>

          {mine.length > 0 && (
            <div className="relative w-full sm:w-72">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center">
                <Icons.Search />
              </span>
              <input
                className={input}
                aria-label="Search my devices"
                placeholder="Search item, serial or MAC..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  aria-label="Clear search"
                  className="absolute inset-y-0 right-2.5 flex items-center text-xs text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  ✕
                </button>
              )}
            </div>
          )}
        </div>

        {/* Interactive Category Filter Pills */}
        {summary.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200/80 bg-slate-50/50 px-5 py-3 dark:border-slate-800 dark:bg-slate-950/40">
            <button
              type="button"
              onClick={() => setSelectedItem("ALL")}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                selectedItem === "ALL"
                  ? "bg-teal-600 text-white shadow-sm"
                  : "bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800"
              }`}
            >
              All Items
              <span
                className={`rounded-full px-1.5 py-0.2 text-[11px] font-semibold ${
                  selectedItem === "ALL"
                    ? "bg-white/20 text-white"
                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                }`}
              >
                {mine.length}
              </span>
            </button>

            {summary.map((s) => {
              const active = selectedItem === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSelectedItem(active ? "ALL" : s.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition ${
                    active
                      ? "bg-teal-600 text-white shadow-sm"
                      : "bg-white text-slate-700 ring-1 ring-inset ring-slate-200 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:ring-slate-700 dark:hover:bg-slate-800"
                  }`}
                >
                  {itemName(s.id)}
                  <span
                    className={`rounded-full px-1.5 py-0.2 text-[11px] font-semibold ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-teal-50 text-teal-700 dark:bg-teal-500/15 dark:text-teal-300"
                    }`}
                  >
                    {s.n}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Table / Skeleton / Empty State */}
        {!loaded ? (
          <div className="space-y-3 p-5">
            {[1, 2, 3].map((n) => (
              <div key={n} className="h-12 animate-pulse rounded-xl bg-slate-100 dark:bg-slate-800/70" />
            ))}
          </div>
        ) : mine.length > 0 ? (
          <div className="max-h-[60vh] overflow-auto">
            <table className="w-full text-left text-sm">
              <thead
                className={`sticky top-0 z-10 border-b border-slate-200 bg-slate-50/95 text-[11px] uppercase tracking-wider backdrop-blur dark:border-slate-800 dark:bg-slate-900/95 ${muted}`}
              >
                <tr>
                  <th className="px-5 py-3.5 font-semibold">Device / Model</th>
                  <th className="px-5 py-3.5 font-semibold">Serial Number</th>
                  <th className="px-5 py-3.5 font-semibold">MAC Address</th>
                  <th className="px-5 py-3.5 font-semibold">Assigned Since</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {shown.map((s) => (
                  <tr
                    key={s.serial_number}
                    className="transition-colors hover:bg-teal-50/40 dark:hover:bg-teal-950/20"
                  >
                    <td className="px-5 py-3.5 font-semibold text-slate-800 dark:text-slate-100">
                      {itemName(s.item_id)}
                    </td>
                    <td className="px-5 py-3.5">
                      <CopyableCode value={s.serial_number} />
                    </td>
                    <td className="px-5 py-3.5">
                      <CopyableCode value={s.mac_address} />
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <span className="block text-sm font-medium">{formatDate(since(s))}</span>
                      <span className={`text-xs ${muted}`}>{daysAgo(since(s))}</span>
                    </td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr>
                    <td colSpan={4} className={`py-12 text-center text-sm ${muted}`}>
                      No devices match your current filter or search query.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : !err ? (
          <div className="px-6 py-14 text-center">
            <Icons.EmptyBox />
            <p className="mt-3 text-base font-semibold">No devices in your custody</p>
            <p className={`mx-auto mt-1 max-w-md text-sm ${muted}`}>
              Devices appear here when assigned directly by a manager or issued under a{" "}
              <span className="font-medium text-slate-700 dark:text-slate-300">Personal Field Stock</span>{" "}
              requisition.
            </p>
          </div>
        ) : null}
      </section>

      {/* Issued Requisitions Section */}
      <section className={`${card} overflow-hidden`}>
        <div className="flex items-center justify-between border-b border-slate-200/80 p-5 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold">Recent Requisition Dispatches</h2>
            <p className={`mt-0.5 text-xs ${muted}`}>
              Showing latest {issued.length} of {issuedAll.length} approved requests
            </p>
          </div>
        </div>

        {issued.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className={`text-sm ${muted}`}>No requisitions have been issued to you yet.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {issued.map((r) => (
              <div key={r.id} className="space-y-3.5 p-5 transition-colors hover:bg-slate-50/50 dark:hover:bg-slate-800/20">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${purposeStyle(
                      r.purpose
                    )}`}
                  >
                    {r.purpose}
                  </span>
                  {r.reference && (
                    <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                      Ref: {r.reference}
                    </span>
                  )}
                  <span className={`ml-auto text-xs ${muted}`}>
                    {r.processed_at ? formatDateTime(r.processed_at) : ""}
                  </span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {r.lines.map((l, i) => (
                    <div
                      key={i}
                      className="flex flex-col justify-between rounded-xl border border-slate-200/80 bg-slate-50/40 p-3.5 text-sm dark:border-slate-800 dark:bg-slate-950/40"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold leading-snug text-slate-800 dark:text-slate-200">
                          {l.item_name}
                        </span>
                        <span className="shrink-0 rounded-md bg-teal-600/10 px-2 py-0.5 text-xs font-bold text-teal-700 ring-1 ring-inset ring-teal-600/20 dark:bg-teal-500/15 dark:text-teal-300">
                          × {l.qty}
                        </span>
                      </div>

                      {(l.serials?.length || l.drum_id) && (
                        <div className={`mt-2 space-y-1 border-t border-slate-200/60 pt-2 font-mono text-[11px] dark:border-slate-800 ${muted}`}>
                          {l.serials?.length ? (
                            <div className="break-all">
                              <span className="font-sans font-medium text-slate-600 dark:text-slate-400">SN: </span>
                              {l.serials.join(", ")}
                            </div>
                          ) : null}
                          {l.drum_id ? (
                            <div>
                              <span className="font-sans font-medium text-slate-600 dark:text-slate-400">Drum: </span>
                              {l.drum_id}
                            </div>
                          ) : null}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className={`flex items-center gap-1.5 text-xs ${muted}`}>
                  <span className="h-1.5 w-1.5 rounded-full bg-slate-400 dark:bg-slate-600" />
                  {r.purpose === "Personal Field Stock"
                    ? "Added to your personal custody stock."
                    : r.purpose === "POP Setup"
                    ? `Dispatched for POP setup (${r.reference}).`
                    : `Dispatched for client installation (${r.reference}).`}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}