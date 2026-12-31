import { answer, menuItems } from "@/lib/server/events";

// The decks or boxes friends choose from. All of it is on the site already, so anyone with the link may see it.
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return answer(async () => ({ items: await menuItems((await params).id) }));
}
