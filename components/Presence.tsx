"use client";
import { useEffect } from "react";
import { doc, onSnapshot, serverTimestamp, updateDoc } from "firebase/firestore";
import { signOut } from "firebase/auth";
import { auth, db } from "@/lib/firebase";

// Use this instead of signOut(auth) in your logout button
export async function logout() {
  const uid = auth.currentUser?.uid;
  if (uid) {
    await updateDoc(doc(db, "users", uid), { last_logout: serverTimestamp(), last_seen: null }).catch(() => {});
  }
  await signOut(auth);
}

export default function Presence({ uid }: { uid: string }) {
  useEffect(() => {
    const ref = doc(db, "users", uid);

    // heartbeat: tells the admin this user is online
    const beat = () => updateDoc(ref, { last_seen: serverTimestamp() }).catch(() => {});
    beat();
    const timer = setInterval(beat, 60_000);

    // listen for a forced logout from an admin
    let ready = false;
    let first: unknown = null;
    const unsub = onSnapshot(ref, (s) => {
      const v = s.data()?.force_logout_at ?? null;
      if (!ready) { first = v; ready = true; return; }
      if (v !== first) { clearInterval(timer); signOut(auth); }
    });

    return () => { clearInterval(timer); unsub(); };
  }, [uid]);

  return null;
}