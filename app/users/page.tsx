"use client";
import { useState, useMemo } from "react";
import { db } from "@/lib/firebase";
import { useQ, useAction } from "@/lib/hooks";
import { useAuth } from "@/components/AuthProvider";
import { Msg, Need, btn, inp } from "@/components/ui";
import { CREATABLE, createStaff } from "@/services/userService";
import { collection, doc, updateDoc } from "firebase/firestore";
import { Role, UserProfile } from "@/types/inventory";
import {
  Users as UsersIcon,
  UserPlus,
  ShieldCheck,
  UserCheck,
  UserX,
  Search,
  Mail,
  Phone,
  Lock,
  BadgeCheck,
  MapPin,
  Hash,
  Copy,
  Check,
  ChevronDown,
  ChevronUp,
  Wrench,
  Radio,
  Headphones,
  Briefcase,
  ShieldAlert,
  PackageCheck,
} from "lucide-react";

const ALL_ROLES: Role[] = ["admin", "manager", "technician", "noc", "support"];

type ExtendedUser = UserProfile & {
  zone?: string;
  staff_code?: string;
  created_at?: number;
};

const ROLE_META: Record<
  string,
  {
    label: string;
    hint: string;
    permissions: string[];
    Icon: any;
    badge: string;
    avatar: string;
  }
> = {
  admin: {
    label: "System Admin",
    hint: "Full system governance, user roles & store audit control",
    permissions: ["Manage Users & Roles", "Approve & Issue Stock", "Master Inventory Control"],
    Icon: ShieldAlert,
    badge: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800",
    avatar: "bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950 dark:text-rose-300 dark:border-rose-800",
  },
  manager: {
    label: "Store / Ops Manager",
    hint: "Requisition approvals, serial/drum issuance & stock oversight",
    permissions: ["Approve & Issue Stock", "View All Requisitions", "Manage Inventory"],
    Icon: PackageCheck,
    badge: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800",
    avatar: "bg-purple-100 text-purple-700 border-purple-200 dark:bg-purple-950 dark:text-purple-300 dark:border-purple-800",
  },
  storekeeper: {
    label: "Storekeeper",
    hint: "Warehouse issuance, MAC/Serial scanning & RMA returns",
    permissions: ["Approve & Issue Stock", "Log RMA / Returns"],
    Icon: Briefcase,
    badge: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    avatar: "bg-amber-100 text-amber-700 border-amber-200 dark:bg-amber-950 dark:text-amber-300 dark:border-amber-800",
  },
  technician: {
    label: "Field Technician",
    hint: "FTTH installations, drop fiber splicing & CPE replacement",
    permissions: ["Request Stock", "Track Own Requisitions", "Log Field Usage"],
    Icon: Wrench,
    badge: "bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800",
    avatar: "bg-teal-100 text-teal-700 border-teal-200 dark:bg-teal-950 dark:text-teal-300 dark:border-teal-800",
  },
  noc: {
    label: "NOC Engineer",
    hint: "OLT/POP infrastructure, core backbone & outage tickets",
    permissions: ["Request POP/Core Stock", "Ticket Requisitions"],
    Icon: Radio,
    badge: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800",
    avatar: "bg-blue-100 text-blue-700 border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800",
  },
  support: {
    label: "Customer Support",
    hint: "Subscriber escalations, shifting & replacement tickets",
    permissions: ["Create Client Requisitions", "Track Ticket Status"],
    Icon: Headphones,
    badge: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
    avatar: "bg-slate-200 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  },
};

const lbl =
  "text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5 flex items-center gap-1.5";

export default function Users() {
  const { user } = useAuth();
  const { msg, run } = useAction();

  // Live Firestore "users" collection
  const users = useQ<ExtendedUser>(() => collection(db, "users"), "u");

  const roles: Role[] = useMemo(() => {
    if (!user) return ["technician"];
    const allowed = CREATABLE[user.role] || [];
    return allowed.length > 0 ? allowed : ALL_ROLES;
  }, [user]);

  // Onboarding Form State
  const [showCreateForm, setShowCreateForm] = useState(true);
  const [f, setF] = useState<{
    name: string;
    email: string;
    phone: string;
    password: string;
    role: Role;
    zone: string;
    staff_code: string;
  }>({
    name: "",
    email: "",
    phone: "",
    password: "",
    role: roles.includes("technician") ? "technician" : roles[0] || "technician",
    zone: "",
    staff_code: "",
  });

  // Directory Filter & UI State
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "disabled">("all");
  const [zoneFilter, setZoneFilter] = useState<string>("all");
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyText = (id: string, text: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  // Create Staff Account
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    run(async () => {
      await createStaff(user, {
        name: f.name.trim(),
        email: f.email.trim(),
        phone: f.phone.trim(),
        password: f.password,
        role: f.role,
        ...(f.zone.trim() ? { zone: f.zone.trim() } : {}),
        ...(f.staff_code.trim() ? { staff_code: f.staff_code.trim().toUpperCase() } : {}),
      } as any);

      setF((prev) => ({
        ...prev,
        name: "",
        email: "",
        phone: "",
        password: "",
        zone: "",
        staff_code: "",
      }));
    }, "Staff account created and added to directory.");
  };

  // Update Role (Admin)
  const handleRoleChange = (targetUser: ExtendedUser, newRole: Role) => {
    if (!user || user.role !== "admin" || targetUser.role === newRole) return;
    setBusyUid(targetUser.uid);
    run(async () => {
      await updateDoc(doc(db, "users", targetUser.uid), { role: newRole });
    }, `${targetUser.name}'s role updated to ${ROLE_META[newRole]?.label || newRole}.`).finally(() => {
      setBusyUid(null);
    });
  };

  // Update POP / Zone (Admin)
  const handleZoneUpdate = (targetUser: ExtendedUser, newZone: string) => {
    if (!user || user.role !== "admin") return;
    const trimmed = newZone.trim();
    if ((targetUser.zone || "") === trimmed) return;
    setBusyUid(targetUser.uid);
    run(async () => {
      await updateDoc(doc(db, "users", targetUser.uid), { zone: trimmed || null });
    }, `Updated POP/Zone for ${targetUser.name}.`).finally(() => {
      setBusyUid(null);
    });
  };

  // Toggle Account Active / Disabled (Admin)
  const handleStatusToggle = (targetUser: ExtendedUser) => {
    if (!user || user.role !== "admin" || targetUser.uid === user.uid) return;
    const nextActive = !targetUser.active;
    setBusyUid(targetUser.uid);
    run(async () => {
      await updateDoc(doc(db, "users", targetUser.uid), { active: nextActive });
    }, `${targetUser.name}'s account has been ${nextActive ? "enabled" : "disabled"}.`).finally(() => {
      setBusyUid(null);
    });
  };

  // Unique Zones from Firestore users
  const zones = useMemo(() => {
    const set = new Set<string>();
    users.forEach((u) => {
      if (u.zone?.trim()) set.add(u.zone.trim());
    });
    return Array.from(set).sort();
  }, [users]);

  // Filtered & Sorted Directory
  const filteredUsers = useMemo(() => {
    return [...users]
      .sort((a, b) => (a.name || "").localeCompare(b.name || ""))
      .filter((u) => {
        const matchesRole = roleFilter === "all" || u.role === roleFilter;
        const matchesStatus =
          statusFilter === "all" || (statusFilter === "active" ? u.active : !u.active);
        const matchesZone = zoneFilter === "all" || (u.zone || "") === zoneFilter;
        const q = search.trim().toLowerCase();
        const matchesSearch =
          !q ||
          u.name?.toLowerCase().includes(q) ||
          u.email?.toLowerCase().includes(q) ||
          u.phone?.toLowerCase().includes(q) ||
          u.role?.toLowerCase().includes(q) ||
          u.zone?.toLowerCase().includes(q) ||
          u.staff_code?.toLowerCase().includes(q);
        return matchesRole && matchesStatus && matchesZone && matchesSearch;
      });
  }, [users, search, roleFilter, statusFilter, zoneFilter]);

  const activeCount = users.filter((u) => u.active).length;
  const disabledCount = users.length - activeCount;
  const fieldTechCount = users.filter((u) => u.role === "technician" && u.active).length;
  const selectedRoleMeta = ROLE_META[f.role];

  return (
    <Need p="can_create_users">
      <div className="max-w-7xl mx-auto space-y-8 pb-12">
        {/* ---------------- Page Header & KPI Strip ---------------- */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-6">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-600 dark:text-teal-400 mb-1">
              <ShieldCheck className="w-4 h-4" /> ISP Workforce & Access Governance
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              Staff & Field Team Directory
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
              Provision staff credentials, assign POP/Zone coverage, and control role-based store permissions.
            </p>
          </div>

          {/* 4 Operational KPI Cards */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 shrink-0">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 shadow-2xs">
              <div className="text-xs text-slate-500 flex items-center gap-1.5">
                <UsersIcon className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" /> Total Staff
              </div>
              <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                {users.length}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 shadow-2xs">
              <div className="text-xs text-slate-500 flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5 text-teal-600" /> Active Techs
              </div>
              <div className="text-xl font-bold text-teal-600 dark:text-teal-400 mt-0.5">
                {fieldTechCount}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 shadow-2xs">
              <div className="text-xs text-slate-500 flex items-center gap-1.5">
                <UserCheck className="w-3.5 h-3.5 text-emerald-500" /> Active
              </div>
              <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                {activeCount}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 shadow-2xs">
              <div className="text-xs text-slate-500 flex items-center gap-1.5">
                <UserX className="w-3.5 h-3.5 text-rose-500" /> Disabled
              </div>
              <div className="text-xl font-bold text-rose-600 dark:text-rose-400 mt-0.5">
                {disabledCount}
              </div>
            </div>
          </div>
        </div>

        {/* ---------------- Create Staff Account Card (Collapsible) ---------------- */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xs overflow-hidden">
          <button
            type="button"
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="w-full flex items-center justify-between gap-4 p-5 sm:px-6 text-left hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition cursor-pointer"
          >
            <div className="flex items-center gap-3">
              <div className="p-2.5 rounded-xl bg-teal-50 dark:bg-teal-950/60 text-teal-600 dark:text-teal-400 border border-teal-200/70 dark:border-teal-800/70">
                <UserPlus className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Onboard New Staff Member
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Create login credentials, assign ISP role, and set POP / Zone coverage.
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300">
              {showCreateForm ? (
                <>
                  Hide Form <ChevronUp className="w-4 h-4" />
                </>
              ) : (
                <>
                  Add Staff <ChevronDown className="w-4 h-4" />
                </>
              )}
            </span>
          </button>

          {showCreateForm && (
            <div className="border-t border-slate-100 dark:border-slate-800 p-5 sm:p-6 space-y-5">
              <form onSubmit={add} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className={lbl}>
                      <BadgeCheck className="w-3.5 h-3.5" /> Full Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      className={inp}
                      placeholder="e.g. Mahmudul Hasan"
                      value={f.name}
                      onChange={(e) => setF({ ...f, name: e.target.value })}
                      required
                    />
                  </div>

                  <div>
                    <label className={lbl}>
                      <Mail className="w-3.5 h-3.5" /> Work Email <span className="text-red-500">*</span>
                    </label>
                    <input
                      className={inp}
                      type="email"
                      placeholder="staff@isp-network.com"
                      value={f.email}
                      onChange={(e) => setF({ ...f, email: e.target.value })}
                      required
                    />
                  </div>

                  <div>
                    <label className={lbl}>
                      <Phone className="w-3.5 h-3.5" /> Mobile Number <span className="text-red-500">*</span>
                    </label>
                    <input
                      className={inp}
                      type="tel"
                      placeholder="017XXXXXXXX"
                      value={f.phone}
                      onChange={(e) => setF({ ...f, phone: e.target.value })}
                      required
                    />
                  </div>

                  <div>
                    <label className={lbl}>
                      <Lock className="w-3.5 h-3.5" /> Temporary Password <span className="text-red-500">*</span>
                    </label>
                    <input
                      className={inp}
                      type="password"
                      minLength={6}
                      placeholder="Minimum 6 characters"
                      value={f.password}
                      onChange={(e) => setF({ ...f, password: e.target.value })}
                      required
                    />
                  </div>

                  <div>
                    <label className={lbl}>
                      <MapPin className="w-3.5 h-3.5" /> Assigned POP / Zone (Optional)
                    </label>
                    <input
                      className={inp}
                      placeholder="e.g. Sulakbahar POP / GEC Zone"
                      value={f.zone}
                      onChange={(e) => setF({ ...f, zone: e.target.value })}
                    />
                  </div>

                  <div>
                    <label className={lbl}>
                      <Hash className="w-3.5 h-3.5" /> Staff / Tech ID (Optional)
                    </label>
                    <input
                      className={inp}
                      placeholder="e.g. TECH-014"
                      value={f.staff_code}
                      onChange={(e) => setF({ ...f, staff_code: e.target.value })}
                    />
                  </div>
                </div>

                {/* Role Selector Cards + Live Capability Preview */}
                <div className="space-y-2.5 pt-1">
                  <label className={lbl}>
                    <ShieldCheck className="w-3.5 h-3.5" /> Select Operational Role <span className="text-red-500">*</span>
                  </label>
                  <div className="grid gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                    {roles.map((r) => {
                      const meta = ROLE_META[r];
                      const Icon = meta?.Icon || ShieldCheck;
                      const active = f.role === r;
                      return (
                        <button
                          type="button"
                          key={r}
                          onClick={() => setF({ ...f, role: r })}
                          className={`text-left rounded-xl border p-3 transition cursor-pointer ${
                            active
                              ? "border-teal-600 bg-teal-50/60 dark:bg-teal-950/30 ring-2 ring-teal-600/20"
                              : "border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <div
                              className={`p-1.5 rounded-lg ${
                                active
                                  ? "bg-teal-600 text-white"
                                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </div>
                            <span className="text-xs font-bold uppercase text-slate-900 dark:text-white">
                              {r}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-2 line-clamp-2 leading-relaxed">
                            {meta?.hint || "Standard staff access"}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Selected Role Permission Summary */}
                  {selectedRoleMeta && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 px-4 py-2.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {selectedRoleMeta.label} Permissions:
                        </span>
                        {selectedRoleMeta.permissions.map((perm) => (
                          <span
                            key={perm}
                            className="rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300"
                          >
                            ✓ {perm}
                          </span>
                        ))}
                      </div>

                      <button
                        type="submit"
                        className={`${btn} px-5 py-2 font-semibold shadow-sm cursor-pointer inline-flex items-center gap-2 shrink-0`}
                      >
                        <UserPlus className="w-4 h-4" /> Create Staff Account
                      </button>
                    </div>
                  )}
                </div>
              </form>

              <Msg m={msg} />
            </div>
          )}
        </section>

        {/* ---------------- Staff Directory Section ---------------- */}
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-2xs space-y-5">
          {/* Header & Multi-Filter Controls */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                Team Directory ({filteredUsers.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {user?.role === "admin"
                  ? "Manage roles, POP/Zone assignments, and account status in real time."
                  : "Active and registered ISP staff directory."}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Search Box */}
              <div className="relative w-full sm:w-64">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  className={inp + " pl-9 text-xs py-2"}
                  placeholder="Search name, ID, phone, POP…"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              {/* Zone Filter */}
              {zones.length > 0 && (
                <select
                  aria-label="Filter by Zone"
                  className={inp + " w-auto text-xs py-2"}
                  value={zoneFilter}
                  onChange={(e) => setZoneFilter(e.target.value)}
                >
                  <option value="all">All POPs / Zones</option>
                  {zones.map((z) => (
                    <option key={z} value={z}>
                      {z}
                    </option>
                  ))}
                </select>
              )}

              {/* Status Filter */}
              <select
                aria-label="Filter by Status"
                className={inp + " w-auto text-xs py-2"}
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
              >
                <option value="all">All Status</option>
                <option value="active">Active Only</option>
                <option value="disabled">Disabled Only</option>
              </select>
            </div>
          </div>

          {/* Role Filter Pills */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setRoleFilter("all")}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border transition cursor-pointer ${
                roleFilter === "all"
                  ? "bg-slate-900 text-white border-slate-900 dark:bg-teal-600 dark:border-teal-600"
                  : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
              }`}
            >
              All Roles ({users.length})
            </button>
            {ALL_ROLES.map((r) => {
              const cnt = users.filter((u) => u.role === r).length;
              return (
                <button
                  type="button"
                  key={r}
                  onClick={() => setRoleFilter(r)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-semibold border transition cursor-pointer ${
                    roleFilter === r
                      ? "bg-slate-900 text-white border-slate-900 dark:bg-teal-600 dark:border-teal-600"
                      : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                  }`}
                >
                  {r.toUpperCase()} ({cnt})
                </button>
              );
            })}
          </div>

          {/* Responsive Directory Table */}
          {filteredUsers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 p-12 text-center space-y-2">
              <UsersIcon className="w-8 h-8 text-slate-300 dark:text-slate-600 mx-auto" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                No matching staff accounts found
              </p>
              <p className="text-xs text-slate-400">
                Try adjusting your search query or clearing role/status filters.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/60 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="py-3 px-4">Staff Member</th>
                    <th className="py-3 px-4">Contact</th>
                    <th className="py-3 px-4">POP / Zone</th>
                    <th className="py-3 px-4">Role</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Access Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filteredUsers.map((u) => {
                    const isSelf = user?.uid === u.uid;
                    const canEdit = user?.role === "admin";
                    const isBusy = busyUid === u.uid;
                    const meta = ROLE_META[u.role] || ROLE_META.support;

                    return (
                      <tr
                        key={u.uid}
                        className={`transition ${
                          !u.active
                            ? "bg-slate-50/60 dark:bg-slate-900/40 opacity-75"
                            : "hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                        }`}
                      >
                        {/* 1. Staff Member */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-10 h-10 rounded-full border flex items-center justify-center font-bold text-xs uppercase shrink-0 ${meta.avatar}`}
                            >
                              {u.name?.slice(0, 2) || "ST"}
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-2">
                                <span className="truncate">{u.name}</span>
                                {u.staff_code && (
                                  <span className="font-mono text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                    {u.staff_code}
                                  </span>
                                )}
                                {isSelf && (
                                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-teal-100 text-teal-800 dark:bg-teal-900 dark:text-teal-200">
                                    YOU
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                                {u.email}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* 2. Contact + One-click Copy */}
                        <td className="py-3.5 px-4">
                          {u.phone ? (
                            <button
                              type="button"
                              onClick={() => copyText(u.uid, u.phone)}
                              title="Click to copy phone number"
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-teal-600 dark:hover:text-teal-400 transition cursor-pointer"
                            >
                              <span>{u.phone}</span>
                              {copiedId === u.uid ? (
                                <Check className="w-3.5 h-3.5 text-emerald-500" />
                              ) : (
                                <Copy className="w-3 h-3 text-slate-400" />
                              )}
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400">—</span>
                          )}
                        </td>

                        {/* 3. POP / Zone Assignment (Inline editable for Admin) */}
                        <td className="py-3.5 px-4">
                          {canEdit ? (
                            <input
                              type="text"
                              disabled={isBusy}
                              defaultValue={u.zone || ""}
                              placeholder="Assign POP/Zone…"
                              onBlur={(e) => handleZoneUpdate(u, e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  (e.target as HTMLInputElement).blur();
                                }
                              }}
                              className="w-40 rounded-lg border border-transparent hover:border-slate-200 dark:hover:border-slate-700 focus:border-teal-500 bg-transparent focus:bg-white dark:focus:bg-slate-800 px-2 py-1 text-xs text-slate-700 dark:text-slate-300 placeholder:text-slate-400 focus:outline-none transition"
                            />
                          ) : u.zone ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                              <MapPin className="w-3 h-3 text-teal-600" /> {u.zone}
                            </span>
                          ) : (
                            <span className="text-xs text-slate-400">Unassigned</span>
                          )}
                        </td>

                        {/* 4. Role Selector / Badge */}
                        <td className="py-3.5 px-4">
                          {canEdit ? (
                            <select
                              aria-label={`Change role for ${u.name}`}
                              disabled={isBusy}
                              value={u.role}
                              onChange={(e) => handleRoleChange(u, e.target.value as Role)}
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold uppercase border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40 cursor-pointer ${
                                isBusy ? "opacity-50" : ""
                              }`}
                            >
                              {ALL_ROLES.map((r) => (
                                <option key={r} value={r}>
                                  {r.toUpperCase()}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-xs font-semibold uppercase ${meta.badge}`}
                            >
                              {u.role}
                            </span>
                          )}
                        </td>

                        {/* 5. Account Status */}
                        <td className="py-3.5 px-4">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-xs font-semibold ${
                              u.active
                                ? "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                                : "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                u.active ? "bg-emerald-500" : "bg-rose-500"
                              }`}
                            />
                            {u.active ? "Active" : "Disabled"}
                          </span>
                        </td>

                        {/* 6. Access Control */}
                        <td className="py-3.5 px-4 text-right">
                          {canEdit && !isSelf ? (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleStatusToggle(u)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer disabled:opacity-50 ${
                                u.active
                                  ? "bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800 dark:hover:bg-rose-950/70"
                                  : "bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800 dark:hover:bg-emerald-950/70"
                              }`}
                            >
                              {u.active ? "Disable" : "Enable"}
                            </button>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </Need>
  );
}