import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { BRACKETS, BRACKET_SUMMARY } from "@/lib/decks";
import { CATEGORY_INFO, GAME_CHANGERS, GAME_CHANGERS_BY_CATEGORY, GAME_CHANGERS_UPDATED, type GameChangerCategory } from "@/lib/gameChangers";

export const metadata: Metadata = { title: "Commander Brackets and Game Changers · Cardcaptor Stuart" };

const SOURCE = "https://magic.wizards.com/en/news/announcements/commander-brackets-beta-update-december-14-2026";
const scryfall = (name: string) => `https://scryfall.com/search?q=${encodeURIComponent(`!"${name}"`)}`;

export default function BracketsPage() {
  const categories = Object.keys(GAME_CHANGERS_BY_CATEGORY) as GameChangerCategory[];
  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-5xl mx-auto">
        <Link href="/decks" className="inline-flex items-center gap-2 text-sm text-paper-500 dark:text-paper-400 hover:text-sakura-600 dark:hover:text-sakura-400 mb-6 transition-colors">
          <ArrowLeft className="w-4 h-4" /> Back to Deck Hub
        </Link>
        <h1 className="text-3xl font-brand font-bold text-paper-900 dark:text-paper-50"><span className="washi">Commander Brackets</span></h1>
        <p className="text-paper-500 dark:text-paper-400 mt-1 max-w-prose">
          Wizards&apos; brackets and Game Changers list as of the{" "}
          <a href={SOURCE} target="_blank" rel="noopener noreferrer" className="underline decoration-dotted underline-offset-2 hover:text-sakura-700 dark:hover:text-sakura-300">{GAME_CHANGERS_UPDATED} update</a>.
          They describe what a table can expect, not hard rules: a group can agree to play differently.
        </p>

        <section aria-labelledby="brackets-heading" className="mt-8">
          <h2 id="brackets-heading" className="font-brand font-bold text-xl text-paper-900 dark:text-paper-100 mb-3">The five brackets</h2>
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(BRACKETS).map(([n, name]) => (
              <li key={n} className="bg-white dark:bg-paper-900 rounded-xl border border-paper-200 dark:border-paper-800 shadow-sm p-4">
                <p className="sticker inline-block text-xs font-bold px-2 py-1 rounded-md bg-butter text-amber-950">Bracket {n} · {name}</p>
                <p className="mt-2 text-sm text-paper-700 dark:text-paper-200">{BRACKET_SUMMARY[Number(n)][0].toUpperCase() + BRACKET_SUMMARY[Number(n)].slice(1)}.</p>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-sm text-paper-600 dark:text-paper-300 max-w-prose">
            Every Commander deck gets a Sol Ring; it isn&apos;t a Game Changer. One extra-turn card is fine through Bracket 3; a second,
            or a plan to recur one, is Bracket 4. A two-card combo you didn&apos;t build around doesn&apos;t raise a deck, but don&apos;t win with it below Bracket 4.
          </p>
        </section>

        <section aria-labelledby="gc-heading" className="mt-10">
          <h2 id="gc-heading" className="font-brand font-bold text-xl text-paper-900 dark:text-paper-100">Game Changers ({GAME_CHANGERS.length})</h2>
          <p className="mt-1 text-sm text-paper-600 dark:text-paper-300 max-w-prose">
            None in Brackets 1 and 2. Up to three in Bracket 3, but no Permanent Fast Mana. Up to six in Bracket 4, three of them fast mana. No limit in Bracket 5.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map(cat => (
              <section key={cat} aria-label={cat} className="bg-white dark:bg-paper-900 rounded-xl border border-paper-200 dark:border-paper-800 shadow-sm p-4">
                <h3 className="font-semibold text-paper-900 dark:text-paper-100">{cat} <span className="font-normal text-paper-500 dark:text-paper-400">({GAME_CHANGERS_BY_CATEGORY[cat].length})</span></h3>
                <p className="text-xs text-paper-500 dark:text-paper-400 mt-0.5">{CATEGORY_INFO[cat]}</p>
                <ul className="mt-2 space-y-0.5 text-sm">
                  {[...GAME_CHANGERS_BY_CATEGORY[cat]].sort().map(n => (
                    <li key={n}>
                      <a href={scryfall(n)} target="_blank" rel="noopener noreferrer" className="text-paper-700 dark:text-paper-200 hover:text-sakura-700 dark:hover:text-sakura-300 hover:underline underline-offset-2">{n}</a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <p className="mt-4 text-sm text-paper-600 dark:text-paper-300 max-w-prose">
            New on {GAME_CHANGERS_UPDATED}: Griselbrand, Sylvan Primordial, Entomb, Demonic Consultation, Tainted Pact, Displacer Kitten, Mana Drain,
            Mox Opal, Mox Amber and Gemstone Caverns. No longer Game Changers: Biorhythm, Coalition Victory, Consecrated Sphinx and Panoptic Mirror.
          </p>
        </section>
      </div>
    </main>
  );
}
