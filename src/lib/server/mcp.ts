// The MCP server's tools. A fresh server is built for each request; an app connected as "view
// only" never sees the tools that change things.
import { McpServer, type AuthInfo } from "@modelcontextprotocol/server";
import { registerBoxTools, registerBoxEdits } from "./mcp/boxes";
import { registerCardTools } from "./mcp/cards";
import { registerDeckTools, registerDeckEdits } from "./mcp/decks";
import { registerCollectionEdits } from "./mcp/collection";
import { registerTrackingEdits, registerTrackingTools } from "./mcp/tracking";
import type { Caller } from "./mcp/shared";

const INSTRUCTIONS = `Cardcaptor Stuart is the owner's Magic: The Gathering site: Commander decks, sealed play boxes, the card collection, a want list, a game log and play nights.
- Start with list_decks or list_play_boxes to get IDs.
- Check what is owned (check_collection, or search_cards with owned_only) before suggesting cards to buy. When they want one, offer to put it on the want list (set_wants): they get an alert when the price is right.
- Commander brackets follow Wizards' December 14, 2026 update: 1 Exhibition, 2 Battlecruiser, 3 Clash, 4 High-Power, 5 Unlimited. list_game_changers has the current Game Changers list; don't rely on memory for it. Run check_bracket and check_deck after changing a deck.
- The site is public: anything written to a deck can be read by anyone.
- The collection is what the owner really holds. Change it only as they ask, name printings by set and collector number, and say what was changed. Every change can be taken back with undo_collection_change.
- Every deck change keeps the version before it; restore_deck brings one back.`;

export function createServer(auth?: AuthInfo): McpServer {
  const { uid, app } = (auth?.extra ?? {}) as Partial<Caller>;
  if (!uid) throw new Error("No signed-in owner"); // the route's gate already refuses this
  const caller: Caller = { uid, app: app ?? "an app" };
  const server = new McpServer({ name: "cardcaptor-stuart", title: "Cardcaptor Stuart", version: "1.0.0" }, { instructions: INSTRUCTIONS });
  registerDeckTools(server);
  registerCardTools(server, caller);
  registerBoxTools(server);
  registerTrackingTools(server, caller);
  if (auth?.scopes.includes("write")) {
    registerDeckEdits(server, caller);
    registerBoxEdits(server);
    registerCollectionEdits(server, caller);
    registerTrackingEdits(server, caller);
  }
  return server;
}
