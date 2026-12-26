"use client";

import { useMemo } from "react";
import type { User } from "firebase/auth";
import { collection, deleteDoc, doc, getDocs, writeBatch } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import { db } from "@/lib/firebase";
import type { Want } from "@/lib/wants";
import type { DeviceDoc, DevicesApi } from "./usePush";

/** Where the want list is kept, and the devices that hear about it */
export interface WantsApi {
  load(): Promise<Want[]>;
  save(wants: Want[]): Promise<void>;
  remove(id: string): Promise<void>;
  devices: DevicesApi;
}

function wantsApi(user: User): WantsApi {
  const at = (what: "wants" | "devices", id: string) => doc(db!, "users", user.uid, what, id);
  const all = async <T,>(what: "wants" | "devices") => (await getDocs(collection(db!, "users", user.uid, what))).docs.map(d => ({ ...d.data(), id: d.id }) as T);
  // The database refuses undefined, so what isn't there is left out
  const put = async (what: "wants" | "devices", docs: { id: string }[]) => {
    const b = writeBatch(db!);
    for (const { id, ...d } of docs) b.set(at(what, id), JSON.parse(JSON.stringify(d)));
    await b.commit();
  };
  return {
    load: () => all<Want>("wants"),
    save: wants => put("wants", wants),
    remove: id => deleteDoc(at("wants", id)),
    devices: {
      load: () => all<DeviceDoc>("devices"),
      save: d => put("devices", [d]),
      remove: id => deleteDoc(at("devices", id)),
      test: async device => {
        const res = await fetch("/api/alerts/test", { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" }, body: JSON.stringify({ device }) });
        if (!res.ok) throw new Error((await res.json().catch(() => null) as { error?: string } | null)?.error ?? "The test alert couldn't be sent. Try again in a minute.");
      },
    },
  };
}

/** The owner's want list, or null for anyone else */
export function useWantsApi(): WantsApi | null {
  const { user } = useAuth(), admin = isAdminUser(user);
  return useMemo(() => (user && admin && db ? wantsApi(user) : null), [user, admin]);
}
