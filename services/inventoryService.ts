import { doc, collection, runTransaction, Transaction } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { ClientFiber, DeviceSerial, DeviceStatus, InventoryItem, Requisition, StockTransaction, UserProfile } from "@/types/inventory";

const itemRef = (id: string) => doc(db, "items", id);
const serialRef = (sn: string) => doc(db, "serials", sn.trim().toUpperCase());
const drumRef = (id: string) => doc(db, "drums", id);
const cfRef = (client: string, itemId: string) => doc(db, "client_fiber", `${client.trim().replace(/\//g, "_")}__${itemId}`);
const clean = <T,>(o: T) => JSON.parse(JSON.stringify(o)) as T; // strips undefined
const IN_STORE = ["IN_STOCK", "RETURNED_USED"];

function logTx(t: Transaction, u: UserProfile, p: Omit<StockTransaction, "by" | "by_name" | "at">) {
  t.set(doc(collection(db, "transactions")), clean({ ...p, by: u.uid, by_name: u.name, at: Date.now() }));
}

/* ---------- PURCHASE / STOCK-IN ---------- */
export interface PurchaseInput {
  item_id: string; invoice_no: string; supplier?: string; unit_cost: number;
  qty?: number;                                              // quantity, or total fiber length
  units?: { serial_number: string; mac_address?: string }[]; // SERIALIZED
}
export async function recordPurchase(u: UserProfile, p: PurchaseInput) {
  return runTransaction(db, async t => {
    const item = (await t.get(itemRef(p.item_id))).data() as InventoryItem | undefined;
    if (!item) throw new Error("Item not found");
    let added = 0; const serials: string[] = [];

    if (item.tracking === "SERIALIZED") {
      const units = p.units ?? [];
      if (!units.length) throw new Error("Add at least one serial");
      const norm = units.map(x => x.serial_number.trim().toUpperCase());
      if (new Set(norm).size !== norm.length) throw new Error("Duplicate serial in input");
      const snaps = await Promise.all(norm.map(s => t.get(serialRef(s))));
      snaps.forEach((s, i) => { if (s.exists()) throw new Error(`Serial already exists: ${norm[i]}`); });
      units.forEach((x, i) => {
        const d: DeviceSerial = { serial_number: norm[i], mac_address: x.mac_address?.trim().toUpperCase() || undefined,
          item_id: item.id, status: "IN_STOCK", history: [{ at: Date.now(), status: "IN_STOCK", by: u.uid }] };
        t.set(serialRef(norm[i]), clean(d)); serials.push(norm[i]);
      });
      added = units.length;
    } else {
      if (!p.qty || p.qty <= 0) throw new Error("Quantity must be > 0");
      added = p.qty;
    }
    const newStock = item.current_stock + added; // weighted-average cost
    const avg = newStock ? (item.avg_unit_cost * item.current_stock + p.unit_cost * added) / newStock : p.unit_cost;
    t.update(itemRef(item.id), { current_stock: newStock, avg_unit_cost: avg });
    logTx(t, u, { type: "PURCHASE", item_id: item.id, item_name: item.name, qty: added,
      serials: serials.length ? serials : undefined, invoice_no: p.invoice_no, unit_cost: p.unit_cost });
  });
}

/* ---------- ISSUE (shared by direct withdraw + requisition fulfilment) ---------- */
export interface IssueLine { item_id: string; qty: number; serials?: string[]; drum_id?: string; } // drum_id: unused, old UI compile er jonno
export interface IssueTarget { status: DeviceStatus; reference: string; note?: string; }

/** Phase 1: every read. Phase 2: every write (Firestore requires reads first). */
async function issueLines(t: Transaction, u: UserProfile, lines: IssueLine[], tg: IssueTarget, type: "WITHDRAW" | "REQUEST_FULFILLED") {
  const loaded: { item: InventoryItem; sn?: string[]; cur?: DeviceSerial[] }[] = [];
  const stock: Record<string, number> = {};          // same item er ekadhik line er jonno
  const fiber: Record<string, ClientFiber> = {};
  const used = new Set<string>();

  for (const l of lines) {
    const item = (await t.get(itemRef(l.item_id))).data() as InventoryItem | undefined;
    if (!item) throw new Error("Item not found");
    if (!(l.qty > 0)) throw new Error(`${item.name}: quantity must be > 0`);
    stock[item.id] ??= item.current_stock;
    if (stock[item.id] < l.qty) throw new Error(`${item.name}: insufficient stock (${stock[item.id]})`);
    stock[item.id] -= l.qty;

    if (item.tracking === "SERIALIZED") {
      const sn = (l.serials ?? []).map(s => s.trim().toUpperCase());
      if (sn.length !== l.qty) throw new Error(`${item.name}: select exactly ${l.qty} serial(s)`);
      sn.forEach(s => { if (used.has(s)) throw new Error(`Serial selected twice: ${s}`); used.add(s); });
      const cur = (await Promise.all(sn.map(s => t.get(serialRef(s))))).map(s => s.data() as DeviceSerial | undefined);
      cur.forEach((d, k) => {
        if (!d || d.item_id !== item.id || !IN_STORE.includes(d.status)) throw new Error(`Serial unavailable: ${sn[k]}`);
      });
      loaded.push({ item, sn, cur: cur as DeviceSerial[] });
      continue;
    }
    if (item.tracking === "LENGTH_BASED" && tg.status === "ASSIGNED_CLIENT") {
      const old = fiber[item.id] ?? (await t.get(cfRef(tg.reference, item.id))).data() as ClientFiber | undefined;
      fiber[item.id] = { client_id: tg.reference.trim(), item_id: item.id, item_name: item.name,
        issued: (old?.issued ?? 0) + l.qty, recovered: old?.recovered ?? 0, lost: old?.lost ?? 0, updated_at: Date.now() } as ClientFiber;
    }
    loaded.push({ item });
  }

  lines.forEach((l, i) => {
    const { item, sn, cur } = loaded[i];
    sn?.forEach((s, k) => t.update(serialRef(s), { status: tg.status, holder_ref: tg.reference,
      history: [...cur![k].history, { at: Date.now(), status: tg.status, ref: tg.reference, by: u.uid }] }));
    logTx(t, u, { type, item_id: item.id, item_name: item.name, qty: -l.qty, serials: sn, reference: tg.reference, note: tg.note });
  });
  Object.entries(stock).forEach(([id, current_stock]) => t.update(itemRef(id), { current_stock }));
  Object.entries(fiber).forEach(([id, cf]) => t.set(cfRef(tg.reference, id), clean(cf)));
}

export const directWithdraw = (u: UserProfile, lines: IssueLine[], tg: IssueTarget) =>
  runTransaction(db, t => issueLines(t, u, lines, tg, "WITHDRAW"));

/* ---------- REQUISITIONS ---------- */
export async function submitRequisition(u: UserProfile,
  r: Omit<Requisition, "id" | "status" | "created_at" | "requested_by" | "requested_by_name">) {
  const ref = doc(collection(db, "requisitions"));
  await runTransaction(db, async t => {
    t.set(ref, clean({ ...r, id: ref.id, requested_by: u.uid, requested_by_name: u.name, status: "PENDING", created_at: Date.now() }));
  });
  return ref.id;
}

export async function fulfillRequisition(u: UserProfile, reqId: string, lines: IssueLine[]) {
  return runTransaction(db, async t => {
    const rRef = doc(db, "requisitions", reqId);
    const req = (await t.get(rRef)).data() as Requisition | undefined;
    if (!req || req.status !== "PENDING") throw new Error("Requisition is not pending");
    const target: IssueTarget = req.purpose === "Personal Field Stock"
      ? { status: "WITH_TECHNICIAN", reference: req.requested_by }
      : req.purpose === "POP Setup" ? { status: "ASSIGNED_POP", reference: req.reference }
      : { status: "ASSIGNED_CLIENT", reference: req.reference };
    await issueLines(t, u, lines, target, "REQUEST_FULFILLED");
    t.update(rRef, clean({ status: "APPROVED_ISSUED", processed_by: u.uid, processed_at: Date.now(),
      lines: req.lines.map((l, i) => ({ ...l, serials: lines[i]?.serials })) }));
  });
}

export async function rejectRequisition(u: UserProfile, reqId: string, reason: string) {
  return runTransaction(db, async t => {
    const rRef = doc(db, "requisitions", reqId);
    const req = (await t.get(rRef)).data() as Requisition | undefined;
    if (!req || req.status !== "PENDING") throw new Error("Requisition is not pending");
    t.update(rRef, { status: "REJECTED", rejection_reason: reason, processed_by: u.uid, processed_at: Date.now() });
  });
}

/* ---------- RETURN / RMA (serialized devices) ---------- */
export async function returnDevice(u: UserProfile, serial: string, as: "RETURNED_USED" | "FAULTY_RMA", note = "") {
  return runTransaction(db, async t => {
    const sRef = serialRef(serial), d = (await t.get(sRef)).data() as DeviceSerial | undefined;
    if (!d) throw new Error("Serial not found");
    const item = (await t.get(itemRef(d.item_id))).data() as InventoryItem;
    // stock e age chilo kina dekhe hisab, jate duibar jog na hoy
    const delta = Number(as === "RETURNED_USED") - Number(IN_STORE.includes(d.status));
    t.update(sRef, { status: as, history: [...d.history, { at: Date.now(), status: as, ref: note, by: u.uid }] });
    if (delta) t.update(itemRef(item.id), { current_stock: item.current_stock + delta });
    logTx(t, u, { type: "RETURN", item_id: item.id, item_name: item.name, qty: delta,
      serials: [d.serial_number], reference: d.holder_ref, note: `${as} ${note}` });
  });
}

/* ---------- FIBER RECOVERY (client disconnect) ---------- */
export async function recoverFiber(u: UserProfile, client: string, itemId: string, length: number, note = "") {
  if (!(length >= 0)) throw new Error("Enter a valid length");
  return runTransaction(db, async t => {
    const cRef = cfRef(client, itemId);
    const cf = (await t.get(cRef)).data() as ClientFiber | undefined;
    if (!cf) throw new Error("No fiber was issued to this client");
    const outstanding = cf.issued - cf.recovered - cf.lost;
    if (outstanding <= 0) throw new Error("Nothing outstanding for this client");
    if (length > outstanding) throw new Error(`Cannot recover more than ${outstanding} m`);
    const item = (await t.get(itemRef(itemId))).data() as InventoryItem;
    const loss = outstanding - length;
    if (length > 0) t.update(itemRef(itemId), { current_stock: item.current_stock + length });
    t.update(cRef, { recovered: cf.recovered + length, lost: cf.lost + loss, updated_at: Date.now(), last_note: note });
    logTx(t, u, { type: "RETURN", item_id: itemId, item_name: item.name, qty: length,
      reference: client.trim(), note: `Fiber recovered ${length} m of ${outstanding} m, loss ${loss} m. ${note}` });
  });
}

/* ---------- RECEIVE UNUSED FIBER / MATERIAL FROM STAFF OR POP ---------- */
export async function receiveStock(u: UserProfile, itemId: string, qty: number, from: string, note = "") {
  if (!(qty > 0)) throw new Error("Quantity must be > 0");
  if (!from.trim()) throw new Error("Enter who returned it");
  return runTransaction(db, async t => {
    const item = (await t.get(itemRef(itemId))).data() as InventoryItem | undefined;
    if (!item) throw new Error("Item not found");
    if (item.tracking === "SERIALIZED") throw new Error("Use serial receive for devices");
    t.update(itemRef(itemId), { current_stock: item.current_stock + qty });
    logTx(t, u, { type: "RETURN", item_id: itemId, item_name: item.name, qty,
      reference: from.trim(), note: `Received from ${from.trim()}${note ? `. ${note}` : ""}` });
  });
}

/* ---------- ADMIN DELETE ---------- */
export async function deleteSerial(sn: string) {
  return runTransaction(db, async t => {
    const sRef = serialRef(sn), d = (await t.get(sRef)).data() as DeviceSerial | undefined;
    if (!d) return;
    const item = (await t.get(itemRef(d.item_id))).data() as InventoryItem | undefined;
    if (item && IN_STORE.includes(d.status))
      t.update(itemRef(item.id), { current_stock: Math.max(0, item.current_stock - 1) });
    t.delete(sRef);
  });
}
// Purono drum record muchle stock kombe na: stock ekhon sudhu item er total
export async function deleteDrum(id: string) {
  return runTransaction(db, async t => { t.delete(drumRef(id)); });
}

/* ---------- RECEIVE DEVICE FROM FIELD ---------- */
export async function receiveDevice(u: UserProfile, serial: string, condition: "GOOD" | "FAULTY", fromLabel = "", note = "") {
  return runTransaction(db, async t => {
    const sRef = serialRef(serial), d = (await t.get(sRef)).data() as DeviceSerial | undefined;
    if (!d) throw new Error(`Serial not found: ${serial}`);
    if (!["ASSIGNED_CLIENT", "ASSIGNED_POP", "WITH_TECHNICIAN"].includes(d.status))
      throw new Error(`${d.serial_number} is not in the field (status: ${d.status})`);
    const item = (await t.get(itemRef(d.item_id))).data() as InventoryItem;
    const from = fromLabel || d.holder_ref || "";
    const where = d.status === "ASSIGNED_CLIENT" ? "client" : d.status === "ASSIGNED_POP" ? "POP" : "staff";
    const next: DeviceStatus = condition === "GOOD" ? "RETURNED_USED" : "FAULTY_RMA";
    t.update(sRef, { status: next, holder_ref: "",
      history: [...d.history, { at: Date.now(), status: next, ref: `Received from ${where} ${from}${note ? ` · ${note}` : ""}`, by: u.uid }] });
    if (condition === "GOOD") t.update(itemRef(item.id), { current_stock: item.current_stock + 1 });
    logTx(t, u, { type: "RETURN", item_id: item.id, item_name: item.name, qty: condition === "GOOD" ? 1 : 0,
      serials: [d.serial_number], reference: from,
      note: `Received from ${where} ${from}: ${condition === "GOOD" ? "good, back in stock" : "faulty, sent to RMA"}${note ? `. ${note}` : ""}` });
  });
}