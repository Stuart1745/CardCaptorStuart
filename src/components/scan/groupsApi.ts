import { Bytes, collection, deleteDoc, doc, getDoc, getDocs, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import type { SavedGroup } from "@/lib/scan/groups";
import type { Scanned } from "./ScanView";

/** Where groups that were put away are kept */
export interface GroupsApi {
  /** Newest first */
  load(): Promise<SavedGroup<Scanned>[]>;
  save(g: SavedGroup<Scanned>): Promise<void>;
  remove(id: string): Promise<void>;
  /** The photo of a scan (JPEG), or null when there is none */
  photo(key: string): Promise<Uint8Array | null>;
}

const through = async (b: Uint8Array, s: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(s)).arrayBuffer());

export function groupsApi(uid: string): GroupsApi {
  const at = (id: string) => doc(db!, "users", uid, "scanGroups", id);
  return {
    load: async () => (await Promise.all((await getDocs(collection(db!, "users", uid, "scanGroups"))).docs.map(async d => {
      const { cards, ...g } = d.data() as Omit<SavedGroup<Scanned>, "id" | "tray"> & { cards: Bytes };
      return { ...g, id: d.id, tray: JSON.parse(new TextDecoder().decode(await through(cards.toUint8Array(), new DecompressionStream("gzip")))) as Scanned[] };
    }))).sort((a, b) => b.at.localeCompare(a.at)),
    // Packed, because a document holds 1 MB and every scan keeps the printings it could be
    save: async ({ id, tray, ...g }) => setDoc(at(id), { ...g, cards: Bytes.fromUint8Array(await through(new TextEncoder().encode(JSON.stringify(tray)), new CompressionStream("gzip"))) }),
    remove: id => deleteDoc(at(id)),
    photo: async key => ((await getDoc(doc(db!, "users", uid, "scanPictures", key))).data()?.photo as Bytes | undefined)?.toUint8Array() ?? null,
  };
}
