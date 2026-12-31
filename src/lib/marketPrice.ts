// Current TCGplayer market price for one sealed box, read from tcgcsv.com (see lib/tcgcsv.ts).
import { NotFound } from "@/lib/notFound";
import { tcgGroupFor, tcgPrices, tcgProducts } from "@/lib/tcgcsv";

export interface MarketPrice {
  set: string;
  productId: number;
  productName: string;
  marketPrice: number;
  url: string;
  source: "TCGplayer (via tcgcsv.com)";
  fetchedAt: string;
}

/** Which TCGplayer product kinds stand for a box type, best first. */
function kindsFor(type: string): string[] {
  const t = type.toLowerCase();
  if (t.includes("collector")) return ["Collector Booster"];
  if (t.includes("set booster")) return ["Set Booster"];
  if (t.includes("jumpstart")) return ["Jumpstart Booster"];
  if (t.includes("beginner")) return ["Beginner"];
  if (t.includes("draft booster")) return ["Draft Booster", "Play Booster"];
  return ["Play Booster", "Draft Booster"];
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export async function marketPrice(set: string, type: string): Promise<MarketPrice> {
  const group = await tcgGroupFor(set);
  if (!group) throw new NotFound(`TCGplayer has no set ${set}`);
  const [allProducts, prices] = await Promise.all([tcgProducts(String(group.groupId)), tcgPrices(String(group.groupId))]);
  // Only sealed boxes and displays; a set's products also include every single card.
  const products = allProducts.filter(p => /\b(display|box)\b/i.test(p.name));
  for (const kind of kindsFor(type)) {
    const re = new RegExp(`${escapeRe(kind)} (Display|Box)\\b`, "i");
    const product = products.find(p => re.test(p.name) && !/case|bundle|master|sample/i.test(p.name) && prices.normal.has(p.productId));
    if (product) {
      return {
        set,
        productId: product.productId,
        productName: product.name,
        marketPrice: prices.normal.get(product.productId)!,
        url: product.url ?? `https://www.tcgplayer.com/product/${product.productId}`,
        source: "TCGplayer (via tcgcsv.com)",
        fetchedAt: new Date().toISOString(),
      };
    }
  }
  throw new NotFound(`No market price for a ${type} of ${set}`);
}
