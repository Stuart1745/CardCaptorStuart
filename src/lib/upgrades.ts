// "Upgrades" in the deck builder: for a deck that is full, which card to take out, which to put in, and
// why. The facts about cards come from public/build, as for the suggestions (lib/deckIdeas.ts), and like
// there what suits a deck is a guess from what the cards say. No network and no database here.

import { deckThemes, gateFor, hasTheme, heavy, leanOf, themeLeader, themeWord, type Aim, type Over } from "./aim";
import { JOBS, addCards, anyNumber, setCard, tally, type BrewCard } from "./brew";
import { cardKey } from "./cardName";
import { meets, plural, usable, type Fact, type Facts, type LandColors, type Leader } from "./deckIdeas";
import { isBasic } from "./deckCopies";
import { isGameChanger } from "./gameChangers";

export interface Upgrade { out: BrewCard; add: string; land: boolean; whyOut: string[]; whyAdd: string[]; /** How much better, for the order */ gain: number }
export interface UpgradeRules {
  /** Cards that may go in */
  from: Iterable<string>;
  /** Cards that stay in, and cards that aren't wanted, by `cardKey` */
  keep?: ReadonlySet<string>; no?: ReadonlySet<string>;
  /** Game Changers may go in. They can raise the deck's bracket. */
  changers?: boolean;
  /** The deck's themes and bracket. With a bracket, that says which Game Changers may go in, and `changers` doesn't count. */
  aim?: Aim;
  /** What puts the deck over its bracket (`aimCheck`): those cards go first, as many as have to */
  over?: Over[];
  /** Swaps at most, lands counted apart */
  most?: number;
}

/** The letter each job has in the facts, in the order of `JOBS` */
const LETTERS = ["R", "D", "K", "W"];
/** Which of its jobs a card is named for */
const NAMED = [3, 2, 0, 1];
/** A swap has to be this much better to be worth the trouble */
const WORTH = 0.45, LAND_WORTH = 0.2, BASIC_LAND = 0.45;
/** What getting a card out that puts the deck over its bracket is worth */
const TOO_MUCH = 1;
/** How much a card is played counts places on a log scale (lib/deckIdeas.ts): 0.13 is about the 8,000th most played, 0.55 the 100th */
const RARE = 0.13, SHOWN = 0.18, TOP = 0.55;
const first = (name: string) => name.split(" // ")[0].split(",")[0], isLand = (c: BrewCard) => /\bLand\b/.test(c.type);

/** What the deck is about by its own cards, so a card that goes with the rest isn't cut only because the commander doesn't ask for it */
function deckAsks(cards: Fact[], facts: Facts): Leader | null {
  const l = themeLeader(deckThemes(cards.map(f => f.name), facts).map(t => t.theme), facts);
  // It counts for less than what the commander asks for
  return l && { ...l, weight: new Map([...l.weight.keys()].map(k => [k, 0.6 * facts.weigh(k)])) };
}

interface Spell { f: Fact; jobs: number[]; v: number }
/** What is needed to weigh cards for this deck; null without a commander it knows */
function weighing(deck: BrewCard[], facts: Facts, lands: LandColors, aim: Aim = {}) {
  const boss = deck.filter(c => c.board === "commander"), us = boss.flatMap(c => facts.card(c.name) ?? []);
  if (!us.length) return null;
  const colors = [...new Set(us.flatMap(f => [...f.colors]))].join(""), me: Fact = { ...us[0], colors }, main = deck.filter(c => c.board === "main"), there = new Set(deck.filter(c => c.board !== "sideboard").map(c => cardKey(c.name)));
  const asks = boss.flatMap(c => facts.leader(c.name) ?? []), own = deckAsks(main.filter(c => !isLand(c)).flatMap(c => facts.card(c.name) ?? []), facts), themes = themeLeader(aim.themes, facts), lean = leanOf(aim.bracket);
  // With themes picked for the deck, what else it asks for counts for half
  const less = (l: Leader): Leader => (themes ? { ...l, weight: new Map([...l.weight].map(([k, w]) => [k, w / 2])) } : l), all = [...(themes ? [themes] : []), ...asks.map(less), ...(own ? [less(own)] : [])];
  /** How well it goes with what is asked for, 0 to 1. A card for any creature type counts for half: some are just any creature. */
  const fit = (f: Fact) => Math.max(0, ...all.map(l => {
    const m = meets(l, f), w = [...m.kinds.map(k => l.weight.get(k)!), ...m.types.slice(0, 1).map(t => l.weight.get(t)! * (f.types === "every" ? 0.5 : 1))], top = Math.max(0, ...w);
    return Math.min(1, top + 0.25 * (w.reduce((n, x) => n + x, 0) - top));
  }));
  /** For ramp, draw and removal, being good at it matters more than going with the rest */
  const worth = (f: Fact, jobs: number[]) => { const s = fit(f); return Math.max(lean.fit * s + lean.played * f.played, jobs.length ? 0.4 * s + 1.5 * f.played : 0) - heavy(f, lean); };
  /** What a card goes with, in words: the commander's asks first */
  const goes = (f: Fact): string[] => {
    const on = (aim.themes ?? []).filter(t => hasTheme(f, t, facts));
    if (on.length) return [`Fits your theme${on.length > 1 ? "s" : ""}: ${on.map(t => themeWord(t, facts)).join(", ")}`];
    for (const l of all) {
      const m = meets(l, f), w = (k: string) => l.weight.get(k)!, small = (s: string) => (s.includes("Aura") ? s : s[0].toLowerCase() + s.slice(1));
      const what = [...m.types.map(t => ({ v: w(t), s: plural(facts.types[Number(t)]) })), ...m.kinds.map(k => ({ v: w(k), s: small(facts.kinds[k]) }))].sort((a, b) => b.v - a.v).slice(0, 2).map(x => x.s);
      if (what.length) return [`Goes with ${l.name ? first(l.name) : "the deck"}: ${what.join(", ")}`];
    }
    return [];
  };
  /** The cards that may go in, apart from the lands */
  const open = ({ from, no, changers, over }: UpgradeRules) => {
    // What is over the line can be swapped for something within it, so it doesn't take up room
    const out = new Set(over?.flatMap(o => o.cards.map(cardKey))), gate = gateFor(aim.bracket, [...boss, ...main].filter(c => !out.has(cardKey(c.name))).map(c => c.name)), seen = new Set<string>(), spells: Spell[] = [], ground: Fact[] = [];
    for (const n of from) {
      const f = facts.card(n), k = f && cardKey(f.name);
      if (!f || !k || seen.has(k) || there.has(k) || no?.has(k) || f.kind === "B" || us.includes(f) || !usable(f, me, lands) || !gate.ok(f) || (!changers && !aim.bracket && isGameChanger(f.name))) continue;
      seen.add(k);
      // A land for one creature type is no good without one
      if (f.kind === "L") { if (f.does.includes("P") && (f.types !== "every" || all.some(l => l.types.length))) ground.push(f); }
      // What hardly anyone plays isn't worth making room for on a guess
      else if (f.played >= SHOWN) { const jobs = LETTERS.flatMap((l, i) => (f.does.includes(l) ? [i] : [])); spells.push({ f, jobs, v: worth(f, jobs) }); }
    }
    return { spells: spells.sort((a, b) => b.v - a.v || a.f.name.localeCompare(b.f.name)), ground: ground.sort((a, b) => b.played - a.played || a.name.localeCompare(b.name)) };
  };
  return { boss, colors, main, worth, goes, open, themed: !!themes };
}

/** The cards that would do most for the deck, to look up prices for: too many to look up all of them */
export function bestFor(deck: BrewCard[], facts: Facts, lands: LandColors, rules: UpgradeRules): string[] {
  const w = weighing(deck, facts, lands, rules.aim);
  if (!w) return [];
  const { spells, ground } = w.open(rules);
  return [...new Set([...spells.slice(0, 80), ...LETTERS.flatMap((_, j) => spells.filter(s => s.jobs.includes(j)).slice(0, 15))].map(s => s.f.name)), ...(w.colors.length > 1 ? ground.slice(0, 25).map(f => f.name) : [])];
}

/** The swaps that would help most, best first and lands last. Each card is in one at most. A swap never leaves the deck shorter on ramp, draw, removal or board wipes than decks usually are, and lands are only swapped for lands. */
export function upgradesFor(deck: BrewCard[], facts: Facts, lands: LandColors, rules: UpgradeRules): Upgrade[] {
  const w = weighing(deck, facts, lands, rules.aim), { keep, over, most = 12 } = rules, bracket = rules.aim?.bracket;
  if (!w) return [];
  const { boss, main, goes } = w, { spells, ground } = w.open(rules), stays = (c: BrewCard) => !!c.key || !!keep?.has(cardKey(c.name)), out: Upgrade[] = [];
  // As the deck is now, and with the swaps so far. A swap has to be right by both: they can be made in any order, or not at all.
  const now = tally(deck).jobs.map(j => j.n), have = [...now], few = (j: number) => Math.min(now[j], have[j]), about = JOBS.map(j => j.about), bosses = boss.map(b => first(b.name)).join(" or ");
  const cuts = main.filter(c => !isLand(c) && !stays(c) && !anyNumber(c.name)).flatMap(c => { const f = facts.card(c.name), jobs = JOBS.flatMap((j, i) => (c.tags?.some(t => j.test.test(t)) ? [i] : [])); return f ? [{ c, f, jobs, v: w.worth(f, jobs) }] : []; });
  // Room for Game Changers, as the swaps use it up
  const gate = gateFor(bracket, [...boss, ...main].map(c => c.name)), lines = (over ?? []).map(o => ({ cards: new Set(o.cards.map(cardKey)), least: o.least })), crossed = (c: BrewCard) => lines.filter(l => l.least > 0 && l.cards.has(cardKey(c.name)));
  while (out.length < most) {
    let best: { a: Spell; c: (typeof cuts)[number]; gain: number; fills?: number; spare?: number } | undefined;
    for (const a of spells) {
      const fills = a.jobs.find(j => Math.max(now[j], have[j]) < about[j]), up = a.v + (fills === undefined ? 0 : 0.15 + 0.35 * (1 - now[fills] / about[fills]));
      for (const c of cuts) {
        gate.drop(c.f.name); const room = gate.ok(a.f); gate.take(c.f.name);
        if (!room) continue;
        if (c.jobs.some(j => few(j) <= about[j] && !a.jobs.includes(j))) continue;
        const spare = c.jobs.find(j => few(j) > about[j] + 2 && !a.jobs.includes(j)), gain = up - c.v + (spare === undefined ? 0 : 0.2) + TOO_MUCH * crossed(c.c).length;
        if (gain >= WORTH && (!best || gain > best.gain)) best = { a, c, gain, fills, spare };
      }
    }
    if (!best) break;
    const { a, c, gain, fills, spare } = best, job = fills ?? NAMED.find(j => a.jobs.includes(j));
    const whyOut = [
      ...(crossed(c.c).length ? [`Part of what puts the deck over Bracket ${bracket}`] : []),
      ...(spare !== undefined ? [`${JOBS[spare].label}: the deck has ${now[spare]}, most have about ${about[spare]}`] : []), ...(goes(c.f).length ? [] : [`No clear link to ${w.themed ? "your themes, " : ""}${bosses} or the rest of the deck`]),
      ...(c.f.mv >= 6 ? [`Costs ${c.f.mv} mana`] : []), ...(c.f.played < RARE ? ["Played in few decks"] : []),
    ];
    out.push({
      out: c.c, add: a.f.name, land: false, gain, whyOut: whyOut.length ? whyOut : ["The other card does more here"],
      whyAdd: [...(job !== undefined ? [JOBS[job].label + (fills !== undefined ? `: the deck has ${now[fills]}, most have about ${about[fills]}` : "")] : []), ...goes(a.f), ...(a.f.played >= TOP ? ["One of the most played cards in Commander"] : a.f.played - c.f.played > 0.12 ? ["Played in more decks"] : [])],
    });
    gate.drop(c.f.name); gate.take(a.f.name);
    for (const l of crossed(c.c)) l.least--;
    for (const j of c.jobs) have[j]--;
    for (const j of a.jobs) have[j]++;
    spells.splice(spells.indexOf(a), 1); cuts.splice(cuts.indexOf(c), 1);
  }
  if (w.colors.length < 2) return out;

  const basics = main.filter(c => isBasic(c.name) && !stays(c)).map(c => ({ c, left: c.qty })), old = main.filter(c => isLand(c) && !isBasic(c.name) && !stays(c)).flatMap(c => { const f = facts.card(c.name); return f ? [{ c, f }] : []; }).sort((a, b) => a.f.played - b.f.played);
  for (const f of ground.slice(0, most / 2)) {
    const worst = old[0], basic = basics.filter(b => b.left > 3).sort((a, b) => b.left - a.left)[0];
    if (worst && f.played - worst.f.played >= LAND_WORTH) { old.shift(); out.push({ out: worst.c, add: f.name, land: true, gain: f.played - worst.f.played, whyAdd: ["A land for your colors that more decks play"], whyOut: [worst.f.does.includes("P") ? "Played in fewer decks" : "Played in fewer decks, and makes one color at most"] }); }
    else if (basic && f.played >= BASIC_LAND) { out.push({ out: basic.c, add: f.name, land: true, gain: f.played - BASIC_LAND, whyAdd: ["Helps with more than one of your colors"], whyOut: [`One of ${basic.left} in the deck`] }); basic.left--; }
    else break;
  }
  return out;
}

/** The deck with one swap made */
export const swapped = (cards: BrewCard[], out: BrewCard, add: BrewCard, format: string): BrewCard[] => addCards(setCard(cards, out, { qty: (cards.find(c => c.board === out.board && cardKey(c.name) === cardKey(out.name))?.qty ?? 1) - 1 }), [add], format).cards;
