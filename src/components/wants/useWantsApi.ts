"use client";

import { useMemo } from "react";
import type { User } from "firebase/auth";
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, writeBatch } from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { isAdminUser } from "@/lib/admin";
import { db } from "@/lib/firebase";
import type { JumpRule } from "@/lib/jumps";
import type { Shop } from "@/lib/storeStock";
import type { Want } from "@/lib/wants";
import type { DeviceDoc, DevicesApi } from "./usePush";

/** The store that is watched for wanted cards */
export interface ShopApi {
  load(): Promise<Shop | null>;
  save(shop: Shop | null): Promise<void>;
  /** Look now, instead of at the next time of the day */
  look(): Promise<{ looked: number; left: number }>;
}

/** Where the want list is kept, and the devices that hear about it */
export interface WantsApi {
  load(): Promise<Want[]>;
  save(wants: Want[]): Promise<void>;
  remove(id: string): Promise<void>;
  devices: DevicesApi;
  shop: ShopApi;
  /** The alert for owned cards that go up a lot; null is off */
  jumps: { load(): Promise<JumpRule | null>; save(rule: JumpRule | null): Promise<void> };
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
  const post = async (path: string, body: object, failed: string) => {
    const res = await fetch(path, { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const said = await res.json().catch(() => null) as { error?: string } | null;
    if (!res.ok) throw new Error(said?.error ?? failed);
    return said;
  };
  const shopAt = doc(db!, "users", user.uid, "settings", "shop"), jumpsAt = doc(db!, "users", user.uid, "settings", "jumps");
  return {
    load: () => all<Want>("wants"),
    save: wants => put("wants", wants),
    remove: id => deleteDoc(at("wants", id)),
    devices: {
      load: () => all<DeviceDoc>("devices"),
      save: d => put("devices", [d]),
      remove: id => deleteDoc(at("devices", id)),
      test: async device => { await post("/api/alerts/test", { device }, "The test alert couldn't be sent. Try again in a minute."); },
    },
    shop: {
      load: async () => ((await getDoc(shopAt)).data() as Shop | undefined) ?? null,
      save: s => (s ? setDoc(shopAt, s) : deleteDoc(shopAt)),
      look: async () => await post("/api/alerts/stock", {}, "The store couldn't be checked. Try again later.") as { looked: number; left: number },
    },
    jumps: {
      load: async () => ((await getDoc(jumpsAt)).data() as JumpRule | undefined) ?? null,
      save: r => (r ? setDoc(jumpsAt, r) : deleteDoc(jumpsAt)),
    },
  };
}

/** The owner's want list, or null for anyone else */
export function useWantsApi(): WantsApi | null {
  const { user } = useAuth(), admin = isAdminUser(user);
  return useMemo(() => (user && admin && db ? wantsApi(user) : null), [user, admin]);
}
