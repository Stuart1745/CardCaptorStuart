// What the other players may hold: a set's cards by what they do, for the primer of a pool's deck and for
// what to do about a card that was hard to beat. No network here.

import { COLORS } from "./pools";
import { removes, type Archetype, type Says } from "./poolWhy";
import type { Ratings } from "./poolAdvice";

/** One card of a set, as short as it goes */
export interface SetCard { id: string; n: string; cost: string; cmc: number; /** The colors in its cost */ c: string; r: string; type: string; text: string; /** Power and toughness */ pt?: [string, string] }
interface Raw { id: string; name: string; rarity: string; cmc?: number; mana_cost?: string; type_line?: string; oracle_text?: string; power?: string; toughness?: string; colors?: string[]; card_faces?: { mana_cost?: string; type_line?: string; oracle_text?: string; power?: string; toughness?: string }[] }
const front = (n: string) => n.split(" // ")[0];
export function setCardsFrom(raw: Raw[]): SetCard[] {
  const seen = new Set<string>();
  return raw.flatMap(k => {
    const f = k.card_faces?.[0], n = front(k.name), cost = (k.mana_cost || f?.mana_cost || "").split(" // ")[0], type = (k.type_line || f?.type_line || "").split(" // ")[0];
    if (seen.has(n) || /\bBasic\b/.test(type)) return []; seen.add(n);
    const p = k.power ?? f?.power, t = k.toughness ?? f?.toughness;
    return [{ id: k.id, n, cost, cmc: k.cmc ?? 0, c: COLORS.filter(x => cost.includes(x)).join(""), r: k.rarity[0].toUpperCase(), type, text: k.oracle_text || (k.card_faces ?? []).map(x => x.oracle_text ?? "").filter(Boolean).join("\n"), ...(p !== undefined && t !== undefined ? { pt: [p, t] as [string, string] } : {}) }];
  });
}

/** Rules text without the explanations in brackets */
const plain = (s: Pick<Says, "text">) => s.text.replace(/\([^)]*\)/g, "").toLowerCase();
const has = (s: Pick<Says, "text">, word: string) => new RegExp(`(^|\\n|, )${word}\\b`).test(plain(s));
const isCreature = (t: string) => /\bCreature\b/.test(t), size = (v: string | undefined) => (v && /^\d+$/.test(v) ? Number(v) : null);
/** Cast when you like, also in the other player's turn */
export const isFast = (s: Says) => /\bInstant\b/.test(s.type) || has(s, "flash");
const SWEEPS = /(destroy|exile) (all|each) (other )?(non\w+ |attacking |tapped )*(creatures?|nonland permanents?|permanents?)|damage to each (other )?(non\w+ )?creature|(all|each) (other )?creatures? (gets? [-−]|your opponents control)|creatures your opponents control get [-−]\d+\/[-−][1-9]|return (all|each) (nonland permanents?|creatures?)/;
const COUNTERS = /counter target (\w+ )*(spell|creature|activated)/;
const TRICKS = /target (attacking |blocking |legendary )*creatures?( you control)?( each)? (gets? \+|gains?|has)|creatures you control (get \+|gain)|(it|that creature|they) gets? \+|gets? [-−]\d|becomes? .*base power|return (up to \w+ )?target (nonland permanent|creature)s?[^.]* to (its|their) owners?'s?|put .{0,24}[+]1\/[+]1 counters? on (up to \w+ |another )?target creature|(prevent|redirect) .*damage|regenerate/;
export type Kind = "sweeper" | "counter" | "removal" | "trick" | "flash";
/** What it does to someone who didn't expect it. null: it is just played. */
export function kindOf(s: Says): Kind | null {
  if (/\bLand\b/.test(s.type)) return null;
  const t = plain(s);
  if (SWEEPS.test(t)) return "sweeper";
  if (COUNTERS.test(t) && isFast(s)) return "counter";
  if (removes(s)) return "removal";
  if (isFast(s)) return isCreature(s.type) ? "flash" : TRICKS.test(t) ? "trick" : null;
  return null;
}
const RANK: Record<string, number> = { C: 0, U: 1, R: 2, M: 3 };
const points = (r: Ratings | null, c: Pick<SetCard, "n">) => r?.cards[c.n]?.[0] ?? 0;
/** The ones you'll meet most first, then the better ones */
const often = (r: Ratings | null) => (a: SetCard, b: SetCard) => (RANK[a.r] ?? 2) - (RANK[b.r] ?? 2) || points(r, b) - points(r, a) || a.n.localeCompare(b.n);
/** Colors that can cast it: a symbol two colors can pay needs one of them */
export const castBy = (c: Pick<SetCard, "cost">, colors: string) => (c.cost.match(/\{[^}]+\}/g) ?? []).every(s => { const l = COLORS.filter(x => s.includes(x)); return !l.length || l.some(x => colors.includes(x)) || /2|P/.test(s); });
const colored = (c: SetCard) => c.c !== "";

/** What one color can do with so much mana open, and what else to expect of it */
export interface ColorWatch { color: string; open: { mana: number; cards: { card: SetCard; kind: Kind }[] }[]; sweepers: SetCard[]; /** The cards that win games by themselves */ threats: SetCard[] }
export function watchColor(color: string, set: SetCard[], r: Ratings | null): ColorWatch {
  const mine = set.filter(c => colored(c) && castBy(c, color)), by = often(r), open = new Map<number, { card: SetCard; kind: Kind }[]>();
  for (const card of [...mine].sort(by)) { const kind = isFast(card) ? kindOf(card) : null; if (kind && kind !== "sweeper") { const at = Math.min(5, Math.max(1, card.cmc)); open.set(at, [...open.get(at) ?? [], { card, kind }]); } }
  return {
    color, open: [...open].sort(([a], [b]) => a - b).map(([mana, cards]) => ({ mana, cards })),
    sweepers: mine.filter(c => kindOf(c) === "sweeper").sort(by),
    threats: mine.filter(c => !["Instant", "Sorcery", "Land"].some(t => c.type.includes(t)) && points(r, c) >= (r?.from === "guess" ? 2.5 : 3)).sort((a, b) => points(r, b) - points(r, a)).slice(0, 5),
  };
}

/** What a deck is out to do, and what to do about it. By the words its guide uses, then by what its cards are. */
export type Style = "wide" | "fast" | "fly" | "things" | "grave" | "grow" | "big" | "spells" | "life" | "dies";
const WORDS: [Style, RegExp][] = [
  ["wide", /\btokens?\b|go(es|ing)? wide|pump the team|swarm|recruit/], ["dies", /sacrific|dies\b|death trigger/], ["things", /artifact|equipment|\bauras?\b|enchantment|vehicle|\bsagas?\b|food\b|treasure/],
  ["fly", /\bfl(y|ying|yers?)\b|evasi|unblock/], ["grave", /graveyard|\bmill|reanimat|flashback|surveil/], ["grow", /\barmy\b|amass|\+1\/\+1|counters on|bigger and bigger|\bauras?\b/], ["big", /\bramp|landfall|power 4|power 5|expensive|big (creature|monster|mana|finisher|threat)|\blate game/],
  ["spells", /instants?\b|sorcer|noncreature|second spell|\bspells\b|tempo/], ["life", /gain(s|ing)? life|lifegain|lifelink/], ["fast", /aggro|aggressive|attack|\bhaste\b|early damage|\bfast\b/],
];
export const DO: Record<Style, string> = {
  wide: "Many small creatures: one removal spell each is a poor trade, so block well and save removal for what makes them all bigger.",
  fast: "It wants to win early. Keep a hand that does something by turn 2, trade creatures early, and use cheap removal right away.",
  fly: "It wins in the air. Save removal for what flies, and if you can't stop it, race on the ground.",
  things: "Artifacts and enchantments do the work. Cards that destroy those are good here, and killing the creature carrying one leaves it behind.",
  grave: "Its graveyard is a second hand. Exile beats destroy, and a dead creature may come back.",
  grow: "Its creatures get bigger every turn. Use removal early, and best while the trick or counter is still waiting to happen.",
  big: "It is slow to start and ends big. Attack early, and keep your best removal for the large creatures.",
  spells: "It keeps mana open. Attack and cast with that in mind, and play your second-best spell first.",
  life: "Racing it is hard. Get ahead with more cards on the table or in the air, and deal with what gains the life first.",
  dies: "Its creatures are worth more dead. Don't trade for the small ones; exile helps, and the card that pays it for dying is the one to remove.",
};
export interface Pairing { colors: string; theme: Archetype | null; /** Part of all decks of two colors that are this one */ share: number | null; /** Points of win rate beyond its cards */ lift: number; styles: Style[]; /** Its own two-color cards, the common ones first */ signs: SetCard[]; threats: SetCard[] }
/** The pairs of colors you'll sit across from, the most played first */
export function pairings(set: SetCard[], r: Ratings | null, themes: Archetype[]): Pairing[] {
  const games = Object.values(r?.met ?? {}).reduce((a, b) => a + b, 0), out: Pairing[] = [], flies = (l: SetCard[]) => l.filter(c => isCreature(c.type) && has(c, "flying")).length / (l.filter(c => isCreature(c.type)).length || 1), usual = flies(set.filter(c => (RANK[c.r] ?? 2) < 2));
  COLORS.forEach((x, i) => { for (const y of COLORS.slice(i + 1)) {
    const colors = x + y, theme = themes.find(a => a.colors.length === 2 && a.colors.includes(x) && a.colors.includes(y)) ?? null, met = r?.met?.[colors] ?? r?.met?.[y + x];
    const both = set.filter(c => c.c.length === 2 && c.c.includes(x) && c.c.includes(y) && !castBy(c, x)), says = `${theme?.name ?? ""} ${(theme?.desc ?? "").split(/Key cards?:/)[0]}`.toLowerCase();
    const styles = theme ? WORDS.filter(([, w]) => w.test(says)).map(([s]) => s) : [], own = set.filter(c => (RANK[c.r] ?? 2) < 2 && colored(c) && castBy(c, colors));
    if (!styles.includes("fly") && flies(own) > usual * 1.5 && flies(own) > 0.2) styles.push("fly");
    out.push({ colors, theme, share: games && met ? met / games : null, lift: r?.pairs?.[colors]?.[0] ?? r?.pairs?.[y + x]?.[0] ?? 0, styles: styles.slice(0, 3), signs: both.filter(c => (RANK[c.r] ?? 2) < 2).sort(often(r)), threats: both.filter(c => points(r, c) >= 2).sort((a, b) => points(r, b) - points(r, a)).slice(0, 4) });
  } });
  return out.sort((a, b) => (b.share ?? 0) - (a.share ?? 0) || Number(!!b.theme) - Number(!!a.theme));
}

/** Whether a card of yours gets rid of one of theirs. Damage is held against its toughness; what a card asks of its target counts when it can be told. */
export function answers(mine: Says, t: Pick<SetCard, "type" | "text" | "cmc"> & Partial<Pick<SetCard, "pt">>): boolean {
  if (/\bLand\b/.test(mine.type)) return false;
  const creature = isCreature(t.type), artifact = /\bArtifact\b/.test(t.type), enchantment = /\bEnchantment\b/.test(t.type), spell = /\b(Instant|Sorcery)\b/.test(t.type), flies = has(t, "flying"), power = size(t.pt?.[0]), tough = size(t.pt?.[1]);
  const safe = /(^|\n|, )hexproof\b|(^|\n|, )shroud\b/.test(plain(t));
  return plain(mine).split(/\n|\. |•/).some(l => {
    if (isFast(mine) && COUNTERS.test(l)) return !/creature spell/.test(l) || /noncreature spell/.test(l) ? !(/noncreature spell/.test(l) && creature) && !(/instant or sorcery spell/.test(l) && !spell) : creature;
    if (spell) return false;
    const aims = /target/.test(l) && !/(each|all) creature/.test(l); if (aims && safe) return false;
    if (/you control/.test(l) && /(destroy|exile) target [^.]*you control/.test(l) && !/don't control/.test(l)) return false;
    if (/with flying/.test(l) && !flies) return false;
    const more = l.match(/with (power|toughness|mana value) (\d+) or (greater|less)/); if (more) { const v = more[1] === "power" ? power : more[1] === "toughness" ? tough : t.cmc; if (v !== null && (more[3] === "greater" ? v < Number(more[2]) : v > Number(more[2]))) return false; }
    if (/(destroy|exile)s? [^.]*\b(nonland permanents?|permanents?)\b/.test(l) && !/permanents? card/.test(l)) return true;
    if (/(destroy|exile)s? [^.]*\bartifacts?\b/.test(l) && artifact && !/nonartifact/.test(l) || /(destroy|exile)s? [^.]*\benchantments?\b/.test(l) && enchantment) return true;
    if (!creature || !removes({ type: mine.type, text: l })) return false;
    if (/nonartifact/.test(l) && artifact) return false;
    const hit = l.match(/deals? (\d+|x) damage/) ?? l.match(/[-−]\d+\/[-−](\d+)/); return !hit || hit[1] === "x" || tough === null || Number(hit[1]) >= tough;
  });
}
/** What to do about one card of theirs, whatever you hold */
export function tipFor(t: SetCard): string {
  const k = kindOf(t), x = plain(t), p = size(t.pt?.[0]) ?? 0;
  if (k === "sweeper") return `It takes the whole table at ${t.cmc} mana. Once you're ahead, keep two creatures in hand from then on.`;
  if (k === "counter") return `When they pass with ${t.cmc} mana open, cast your second-best spell first.`;
  if (!isCreature(t.type) && k === "removal") return isFast(t) ? `They need ${t.cmc} mana open. Don't put a trick or an Aura on a creature then, and lead with your second-best threat.` : "Lead with your second-best threat, and play the best one once this is gone.";
  if (k === "trick") return `They need ${t.cmc} mana open. Block so that you can live with it, and use removal when they are tapped out or in answer to it.`;
  if (/\bPlaneswalker\b/.test(t.type)) return "Attack it at once, with everything that can get there.";
  if (!isCreature(t.type)) return "Creatures alone don't stop it: win before it pays off, or bring in something that destroys it.";
  if (/(^|\n|, )hexproof\b/.test(x)) return "It can't be targeted. Block it with two creatures, or race it.";
  if (has(t, "flying")) return p >= 3 ? "Save removal for it. Without any, race: it can't block much while it attacks." : "A small flyer adds up. Use removal you can spare, or something with reach.";
  if (/can't be blocked|(^|\n|, )menace\b/.test(x)) return "Blocking won't stop it, so count it as damage every turn: remove it, or race.";
  if (has(t, "lifelink")) return "Don't race it. Keep a creature back that can block it well, or remove it first.";
  if (has(t, "deathtouch")) return "Trade your worst creature for it, and attack with many at once.";
  if (/(at the beginning of|whenever|\{t\}:)/.test(x) && p <= 3) return "It wins by staying around. Remove it the turn it lands, also with your cheaper removal.";
  if (p >= 5) return "Keep unconditional removal for it, or block with two creatures.";
  return "An even trade is fine here: use a creature for it and keep the removal.";
}
