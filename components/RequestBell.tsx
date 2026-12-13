"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAuth } from "@/components/AuthProvider";
import { Requisition } from "@/types/inventory";

type Req = Requisition & { id: string };
const summary = (r: Req) => r.lines.map((l) => `${l.qty}× ${l.item_name}`).join(", ");

export default function RequestBell({ href }: { href: string }) {
  const { user, can } = useAuth();
  const router = useRouter();
  const approver = !!user && can("can_approve_requests");
  const [list, setList] = useState<Req[]>([]);
  const [open, setOpen] = useState(false);
  const [toast, setToast] = useState<Req | null>(null);
  const [mounted, setMounted] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!approver || !user) return;
    let first = true;
    return onSnapshot(
      query(collection(db, "requisitions"), where("status", "==", "PENDING")),
      (s) => {
        setList(s.docs.map((d) => ({ ...(d.data() as Requisition), id: d.id })));
        if (!first) {
          const added = s.docChanges().filter((c) => c.type === "added").map((c) => ({ ...(c.doc.data() as Requisition), id: c.doc.id }));
          const fresh = added.find((r) => r.requested_by !== user.uid);
          if (fresh) setToast(fresh);
        }
        first = false;
      },
      () => {}
    );
  }, [approver, user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 8000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      const t = e.target as Node;
      if (btn.current?.contains(t) || panel.current?.contains(t)) return;
      setOpen(false);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!approver) return null;

  const sorted = [...list].sort((a, b) => (a.urgency === "HIGH" ? 0 : 1) - (b.urgency === "HIGH" ? 0 : 1) || b.created_at - a.created_at);
  const urgent = list.filter((r) => r.urgency === "HIGH").length;

  const go = (filter: "PENDING" | "URGENT") => {
    try { sessionStorage.setItem("req-filter", filter); } catch {}
    setOpen(false); setToast(null);
    router.push(href);
    window.dispatchEvent(new Event("req-filter"));
  };

  const dropdown = open && (
    <div ref={panel} role="dialog" aria-label="Pending requests"
      className="fixed inset-x-3 top-[4.25rem] z-[80] rounded-xl border border-slate-200 bg-white shadow-2xl sm:inset-x-auto sm:right-6 sm:w-96 dark:border-slate-700 dark:bg-slate-900">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">Pending requests</p>
        <span className="text-xs text-slate-500">{urgent > 0 ? `${urgent} urgent` : `${list.length} waiting`}</span>
      </div>
      <div className="max-h-[60vh] divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
        {sorted.length === 0 && <p className="px-4 py-8 text-center text-sm text-slate-500">No pending requests.</p>}
        {sorted.slice(0, 6).map((r) => (
          <button key={r.id} type="button" onClick={() => go("PENDING")} className="block w-full px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800">
            <div className="flex items-center gap-2">
              <b className="truncate text-sm text-slate-900 dark:text-white">{r.requested_by_name}</b>
              {r.urgency === "HIGH" && <span className="rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-semibold text-white">Urgent</span>}
              <span className="ml-auto shrink-0 text-[11px] text-slate-400">{new Date(r.created_at).toLocaleTimeString("en-GB", { timeStyle: "short" })}</span>
            </div>
            <p className="text-xs text-slate-500">{r.purpose}{r.reference ? ` · ${r.reference}` : ""}</p>
            <p className="mt-0.5 line-clamp-2 text-xs text-slate-700 dark:text-slate-300">{summary(r)}</p>
          </button>
        ))}
      </div>
      {list.length > 0 && (
        <div className="flex gap-2 border-t border-slate-100 p-2 dark:border-slate-800">
          <button type="button" onClick={() => go("PENDING")} className="flex-1 rounded-lg bg-teal-600 px-3 py-2 text-sm font-semibold text-white hover:bg-teal-700">View all pending</button>
          {urgent > 0 && <button type="button" onClick={() => go("URGENT")} className="rounded-lg border border-red-300 px-3 py-2 text-sm font-semibold text-red-600 hover:bg-red-50 dark:border-red-900 dark:hover:bg-red-950/40">Urgent ({urgent})</button>}
        </div>
      )}
    </div>
  );

  const popup = toast && (
    <button type="button" onClick={() => go(toast.urgency === "HIGH" ? "URGENT" : "PENDING")}
      className={`fixed inset-x-3 bottom-4 z-[90] rounded-xl border bg-white p-4 text-left shadow-2xl sm:inset-x-auto sm:bottom-5 sm:right-5 sm:w-80 dark:bg-slate-900 ${toast.urgency === "HIGH" ? "border-red-400" : "border-teal-300 dark:border-teal-800"}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-400">New requisition{toast.urgency === "HIGH" ? " · Urgent" : ""}</p>
      <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{toast.requested_by_name} · {toast.purpose}</p>
      <p className="mt-0.5 line-clamp-3 text-xs text-slate-600 dark:text-slate-300">{summary(toast)}</p>
      <p className="mt-2 text-xs font-medium text-teal-700 dark:text-teal-400">Tap to review →</p>
    </button>
  );

  return (
    <>
      <button ref={btn} type="button" aria-label={`${list.length} pending requests`} aria-expanded={open} onClick={() => setOpen(!open)}
        className="relative grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800">
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 0 0 4 0" />
        </svg>
        {list.length > 0 && (
          <span className={`absolute -right-1 -top-1 grid min-w-[1.25rem] place-items-center rounded-full px-1 text-[11px] font-bold text-white ${urgent ? "bg-red-600" : "bg-amber-500"}`}>{list.length}</span>
        )}
      </button>

      {/* Rendered on document.body so the header's blur effect cannot trap fixed positioning */}
      {mounted && createPortal(<>{dropdown}{popup}</>, document.body)}
    </>
  );
}