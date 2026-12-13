"use client";
import { useEffect, useState } from "react";
import { collection, doc, updateDoc } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { useQ, useAction } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { Msg, Need } from "@/components/ui";
import { CREATABLE, createStaff } from "@/services/userService";
import { Role, UserProfile } from "@/types/inventory";

type Staff = UserProfile & { zone?: string; staff_code?: string; last_seen?: any; last_logout?: any };
const ROLES: Record<string, { label: string; hint: string }> = {
  admin: { label: "Admin", hint: "Full control" },
  manager: { label: "Manager", hint: "Approvals and stock oversight" },
  technician: { label: "Technician", hint: "Field installation and repair" },
  noc: { label: "NOC", hint: "POP and core network" },
  support: { label: "Support", hint: "Customer tickets and replacements" },
};
const blank = { name: "", email: "", phone: "", password: "", role: "technician" as Role, zone: "", staff_code: "" };
type Modal = { mode: "create" } | { mode: "edit" | "password" | "delete"; target: Staff };

const card = "rounded-2xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900";
const muted = "text-slate-500 dark:text-slate-400";
const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-600/20 dark:border-slate-700 dark:bg-slate-950";
const primary = "rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-40";
const ghost = "rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800";

// Password change, edit, delete and forced logout need the Admin SDK, so they go through our own API
async function adminApi(body: object) {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch("/api/admin/users", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
}

const newPassword = () =>
  Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"[n % 54]).join("");

export default function Users() {
  const { user } = useAuth();
  const { msg, run } = useAction();
  const users = useQ<Staff>(() => collection(db, "users"), "u");
  const [modal, setModal] = useState<Modal | null>(null);
  const [f, setF] = useState(blank);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");

  // online / last seen / last logout
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const ms = (t: any) => t?.toMillis?.() ?? 0;
  const isOnline = (u: Staff) => now - ms(u.last_seen) < 120_000;
  const fmt = (t: any) => (ms(t) ? new Date(ms(t)).toLocaleString() : "Never");

  const isAdmin = user?.role === "admin";
  const creatable: Role[] = (user && CREATABLE[user.role]?.length ? CREATABLE[user.role] : Object.keys(ROLES)) as Role[];
  const set = (patch: Partial<typeof blank>) => setF((p) => ({ ...p, ...patch }));
  const q = search.trim().toLowerCase();
  const list = users
    .filter((u) => (!role || u.role === role) && [u.name, u.email, u.phone, u.zone, u.staff_code].join(" ").toLowerCase().includes(q))
    .sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const onlineCount = users.filter(isOnline).length;

  const open = (m: Modal) => {
    setShow(false);
    if (m.mode === "create") setF({ ...blank, role: creatable.includes("technician") ? "technician" : creatable[0] });
    else setF({ ...blank, name: m.target.name ?? "", email: m.target.email ?? "", phone: m.target.phone ?? "", role: m.target.role, zone: m.target.zone ?? "", staff_code: m.target.staff_code ?? "" });
    setModal(m);
  };
  const perform = (job: () => Promise<unknown>, done: string) => {
    setBusy(true);
    run(async () => {
      try { await job(); setModal(null); } finally { setBusy(false); }
    }, done);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !modal || busy) return;
    if (modal.mode === "create") {
      perform(() => createStaff(user, { ...f, name: f.name.trim(), email: f.email.trim(), phone: f.phone.trim(), zone: f.zone.trim(), staff_code: f.staff_code.trim().toUpperCase() } as any), "Staff account created");
    } else if (modal.mode === "edit") perform(() => adminApi({ action: "edit", uid: modal.target.uid, profile: f }), "Account updated");
    else if (modal.mode === "password") perform(() => adminApi({ action: "password", uid: modal.target.uid, password: f.password }), "Password changed");
    else perform(() => adminApi({ action: "delete", uid: modal.target.uid }), "Account deleted");
  };
  const toggleActive = (u: Staff) => run(() => updateDoc(doc(db, "users", u.uid), { active: !u.active }), `${u.name} ${u.active ? "disabled" : "enabled"}`);
  const forceLogout = (u: Staff) => run(() => adminApi({ action: "logout", uid: u.uid }), `${u.name} logged out`);

  const form = modal?.mode === "create" || modal?.mode === "edit";
  const needsPassword = modal?.mode === "create" || modal?.mode === "password";
  const passwordField = needsPassword && (
    <div className="space-y-1.5">
      <label className="text-sm font-semibold" htmlFor="pw">{modal?.mode === "create" ? "Temporary password" : "New password"}</label>
      <div className="flex gap-2">
        <input id="pw" className={`${input} font-mono`} required minLength={6} autoComplete="new-password" type={show ? "text" : "password"} value={f.password} onChange={(e) => set({ password: e.target.value })} />
        <button type="button" className={ghost} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</button>
        <button type="button" className={ghost} onClick={() => { set({ password: newPassword() }); setShow(true); }}>Generate</button>
      </div>
      <p className={`text-xs ${muted}`}>At least 6 characters. Copy it now and share it privately.</p>
    </div>
  );
  const textField = (key: "name" | "email" | "phone" | "zone" | "staff_code", label: string, placeholder: string, required = false, type = "text") => (
    <label className="block space-y-1.5 text-sm font-semibold">
      {label}{!required && <span className={`font-normal ${muted}`}> (optional)</span>}
      <input className={`${input} font-normal`} type={type} required={required} placeholder={placeholder} value={f[key]} onChange={(e) => set({ [key]: e.target.value })} />
    </label>
  );

  return (
    <Need p="can_create_users">
      <div className="space-y-4 text-slate-900 dark:text-slate-100">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Staff</h1>
            <p className={`text-sm ${muted}`}>{users.length} accounts, {users.filter((u) => u.active).length} active, {onlineCount} online now</p>
          </div>
          <button className={primary} onClick={() => open({ mode: "create" })}>+ Add staff</button>
        </div>
        {!modal && <Msg m={msg} />}

        <section className={`${card} overflow-hidden`}>
          <div className="flex flex-wrap gap-2 border-b border-slate-200 p-3 dark:border-slate-800">
            <div className="min-w-[14rem] flex-1"><input className={input} aria-label="Search staff" placeholder="Search name, email, phone, zone or ID" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
            <div className="w-44">
              <select className={input} aria-label="Role" value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">All roles</option>{Object.entries(ROLES).map(([k, r]) => <option key={k} value={k}>{r.label}</option>)}
              </select>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className={`bg-slate-50 dark:bg-slate-800/60 ${muted}`}>
                <tr>{["Staff member", "Phone", "POP / zone", "Role", "Status", "Session", ...(isAdmin ? ["Actions"] : [])].map((h) => <th key={h} className="border-r border-slate-200 px-4 py-2.5 font-semibold last:border-r-0 dark:border-slate-800">{h}</th>)}</tr>
              </thead>
              <tbody>
                {list.map((u) => (
                  <tr key={u.uid} className="border-t border-slate-200 even:bg-slate-50/70 hover:bg-teal-50 dark:border-slate-800 dark:even:bg-slate-800/30 dark:hover:bg-teal-950/40">
                    <td className="border-r border-slate-200 px-4 py-3 dark:border-slate-800">
                      <div className="flex items-center gap-3">
                        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-teal-600 font-semibold uppercase text-white">{u.name?.charAt(0) || "?"}</span>
                        <span><b className="block">{u.name}{u.uid === user?.uid ? " (you)" : ""}</b><span className={`text-xs ${muted}`}>{u.email}{u.staff_code ? `, ${u.staff_code}` : ""}</span></span>
                      </div>
                    </td>
                    <td className="whitespace-nowrap border-r border-slate-200 px-4 dark:border-slate-800">{u.phone || "Not set"}</td>
                    <td className="border-r border-slate-200 px-4 dark:border-slate-800">{u.zone || "Not set"}</td>
                    <td className="border-r border-slate-200 px-4 dark:border-slate-800">{ROLES[u.role]?.label ?? u.role}</td>
                    <td className="border-r border-slate-200 px-4 dark:border-slate-800">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${u.active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" : "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"}`}>{u.active ? "Active" : "Disabled"}</span>
                    </td>
                    <td className="whitespace-nowrap border-r border-slate-200 px-4 text-xs dark:border-slate-800">
                      {isOnline(u)
                        ? <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300">● Online</span>
                        : <span className={muted}>Last seen: {fmt(u.last_seen)}</span>}
                      <div className={muted}>Last logout: {fmt(u.last_logout)}</div>
                    </td>
                    {isAdmin && (
                      <td className="px-4 py-2">
                        <div className="flex gap-1.5 whitespace-nowrap">
                          <button className={ghost} onClick={() => open({ mode: "edit", target: u })}>Edit</button>
                          <button className={ghost} onClick={() => open({ mode: "password", target: u })}>Password</button>
                          {u.uid !== user?.uid && <>
                            {isOnline(u) && <button className={ghost} onClick={() => forceLogout(u)}>Logout</button>}
                            <button className={ghost} onClick={() => toggleActive(u)}>{u.active ? "Disable" : "Enable"}</button>
                            <button className={`${ghost} text-rose-600`} onClick={() => open({ mode: "delete", target: u })}>Delete</button>
                          </>}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
                {!list.length && <tr><td colSpan={isAdmin ? 7 : 6} className={`py-12 text-center ${muted}`}>No staff found.</td></tr>}
              </tbody>
            </table>
          </div>
        </section>

        {modal && (
          <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/60">
            <form onSubmit={submit} className="flex h-full w-full max-w-lg flex-col bg-white dark:bg-slate-900">
              <header className="flex items-start justify-between border-b border-slate-200 p-5 dark:border-slate-800">
                <div>
                  <h2 className="text-lg font-bold">{{ create: "Add staff member", edit: "Edit account", password: "Change password", delete: "Delete account" }[modal.mode]}</h2>
                  <p className={`text-sm ${muted}`}>{modal.mode === "create" ? "Creates a login and sets what they can access." : modal.target.name}</p>
                </div>
                <button type="button" aria-label="Close" className="px-2" onClick={() => setModal(null)}>✕</button>
              </header>

              <div className="flex-1 space-y-6 overflow-y-auto p-5">
                {form && (
                  <>
                    <fieldset className="space-y-3">
                      <legend className="mb-2 font-bold">Personal details</legend>
                      {textField("name", "Full name", "Mahmudul Hasan", true)}
                      {textField("email", "Work email", "staff@company.com", true, "email")}
                      {textField("phone", "Mobile number", "017XXXXXXXX", true, "tel")}
                    </fieldset>
                    <fieldset>
                      <legend className="mb-2 font-bold">Role</legend>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {(modal.mode === "create" ? creatable : Object.keys(ROLES) as Role[]).map((r) => (
                          <button key={r} type="button" aria-pressed={f.role === r} disabled={modal.mode === "edit" && modal.target.uid === user?.uid} onClick={() => set({ role: r })}
                            className={`rounded-xl border p-3 text-left disabled:opacity-50 ${f.role === r ? "border-teal-600 bg-teal-50 ring-1 ring-teal-600 dark:bg-teal-950/40" : "border-slate-200 dark:border-slate-700"}`}>
                            <b className="block text-sm">{ROLES[r]?.label ?? r}</b><span className={`text-xs ${muted}`}>{ROLES[r]?.hint}</span>
                          </button>
                        ))}
                      </div>
                    </fieldset>
                    <fieldset className="grid gap-3 sm:grid-cols-2">
                      <legend className="mb-2 font-bold">Work assignment</legend>
                      {textField("zone", "POP / zone", "GEC Zone")}
                      {textField("staff_code", "Staff ID", "TECH-014")}
                    </fieldset>
                  </>
                )}
                {passwordField}
                {modal.mode === "delete" && <p className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">The login is removed permanently. Past ledger entries stay. This cannot be undone.</p>}
                <Msg m={msg} />
              </div>

              <footer className="flex justify-end gap-2 border-t border-slate-200 p-4 dark:border-slate-800">
                <button type="button" className={ghost} onClick={() => setModal(null)}>Cancel</button>
                <button className={modal.mode === "delete" ? "rounded-lg bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40" : primary} disabled={busy}>
                  {busy ? "Please wait…" : { create: "Create account", edit: "Save changes", password: "Change password", delete: "Delete account" }[modal.mode]}
                </button>
              </footer>
            </form>
          </div>
        )}
      </div>
    </Need>
  );
}