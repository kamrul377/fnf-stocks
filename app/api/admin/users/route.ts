import { NextResponse } from "next/server";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, FieldValue } from "firebase-admin/firestore";

export const runtime = "nodejs";

function getPrivateKey() {
  let key = process.env.FIREBASE_PRIVATE_KEY ?? "";
  key = key.trim().replace(/^["']|["']$/g, "");
  key = key.replace(/\\n/g, "\n");
  return key;
}

function admin() {
  const privateKey = getPrivateKey();
  if (!privateKey.includes("BEGIN PRIVATE KEY")) {
    throw new Error("FIREBASE_PRIVATE_KEY is missing or malformed.");
  }
  const app = getApps()[0] ?? initializeApp({
    credential: cert({
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey,
    }),
  });
  return { auth: getAuth(app), db: getFirestore(app) };
}

const ROLES = ["admin", "manager", "technician", "noc", "support"];
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

export async function POST(req: Request) {
  try {
    const { auth, db } = admin();
    const token = req.headers.get("authorization")?.replace("Bearer ", "");
    if (!token) return fail("Please sign in again.", 401);
    const caller = await auth.verifyIdToken(token, true);
    const me = (await db.doc(`users/${caller.uid}`).get()).data();
    if (me?.role !== "admin" || me.active !== true) return fail("Only an admin can do this.", 403);

    const { action, uid, password, profile } = await req.json();
    if (typeof uid !== "string" || !uid || uid.includes("/")) return fail("User is missing.");
    const ref = db.doc(`users/${uid}`);

    if (action === "password") {
      if (typeof password !== "string" || password.length < 6) return fail("Password needs at least 6 characters.");
      await auth.updateUser(uid, { password });
      if (uid !== caller.uid) await auth.revokeRefreshTokens(uid); // signs the user out
    } else if (action === "edit") {
      const name = String(profile?.name ?? "").trim();
      const email = String(profile?.email ?? "").trim().toLowerCase();
      if (!name || !email) return fail("Name and email are required.");
      if (!ROLES.includes(profile.role)) return fail("Unknown role.");
      if (uid === caller.uid && profile.role !== "admin") return fail("You cannot remove your own admin role.");
      await auth.updateUser(uid, { email, displayName: name });
      await ref.update({
        name, email, role: profile.role,
        phone: String(profile.phone ?? "").trim(),
        zone: String(profile.zone ?? "").trim() || null,
        staff_code: String(profile.staff_code ?? "").trim().toUpperCase() || null,
      });
    } else if (action === "logout") {
      if (uid === caller.uid) return fail("You cannot log yourself out here.");
      await auth.revokeRefreshTokens(uid);
      await ref.update({
        force_logout_at: Date.now(),
        last_logout: FieldValue.serverTimestamp(),
        last_seen: null,
      });
    } else if (action === "delete") {
      if (uid === caller.uid) return fail("You cannot delete your own account.");
      const held = await db.collection("serials").where("holder_ref", "==", uid).limit(1).get();
      if (!held.empty) return fail("This user still holds devices. Receive them first, or disable the account.");
      await auth.deleteUser(uid).catch((e) => { if (e.code !== "auth/user-not-found") throw e; });
      await ref.delete();
    } else return fail("Unknown action.");

    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Something went wrong.", 500);
  }
}