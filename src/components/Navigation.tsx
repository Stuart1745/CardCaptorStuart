"use client";

import Link from "next/link";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "./ThemeToggle";
import { LoginButton } from "./LoginButton";
import { useOwnerSpot } from "./AuthProvider";
import { Layers, Box, CalendarDays, Package, Plug, ScanLine, Search } from "lucide-react";

export function Navigation() {
  const pathname = usePathname();
  const owner = useOwnerSpot();

  const links = [
    { href: "/play-box", label: "Play Box", icon: Package, requiresAdmin: false },
    { href: "/decks", label: "Decks", icon: Layers, requiresAdmin: false },
    { href: "/events", label: "Events", icon: CalendarDays, requiresAdmin: false },
    { href: "/cards", label: "Cards", icon: Search, requiresAdmin: false },
    { href: "/collection", label: "Collection", icon: Box, requiresAdmin: true },
    { href: "/connect", label: "Connect", icon: Plug, requiresAdmin: true },
  ].filter(link => !link.requiresAdmin || owner !== null);
  // On phones there is no room for these: Cards is the magnifier up top, Connect is in the footer
  const wide = new Set(["/cards", "/connect"]), crowded = links.filter(l => !wide.has(l.href)).length > 3;

  return (
    // Phones: two rows (logo and account on top, page links below) that scroll away with the
    // page; from md: one sticky row.
    <nav className="letterhead relative md:sticky md:top-0 z-50">
      <div className="max-w-[84rem] mx-auto px-4 md:px-8">
        <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-x-2 md:gap-x-6 pt-2.5 md:pt-0 md:h-16">
          <Link href="/" aria-label="Cardcaptor Stuart home" className="order-1 shrink-0 rounded-md">
            <Image src="/brand/banner.png" alt="" width={1336} height={200} priority className="h-8 md:h-9 lg:h-10 w-auto sticker rounded-md" />
          </Link>
          <div className="order-3 md:order-2 w-full md:w-auto md:flex-1 flex items-center gap-0.5 sm:gap-1 -mx-2 md:mx-0 py-1.5 md:py-0 min-w-0 overflow-x-auto">
            {/* Phones only: the scanner is used there, and it is a tap away from every page */}
            {owner !== null && (
              <Link href="/scan" aria-current={pathname === "/scan" ? "page" : undefined} className={`${owner} md:hidden flex items-center gap-1.5 ml-2 mr-0.5 px-2.5 py-2 rounded-md text-sm font-semibold whitespace-nowrap bg-sakura-700 text-white hover:bg-sakura-800`}>
                <ScanLine className="w-4 h-4 hidden min-[380px]:block" aria-hidden /> Scan
              </Link>
            )}
            {links.map((link) => {
              const Icon = link.icon;
              const isActive = pathname === link.href || pathname.startsWith(link.href + "/");
              return (
                <Link
                  key={link.href}
                  aria-current={isActive ? "page" : undefined}
                  href={link.href}
                  className={`${link.requiresAdmin ? owner : ""} ${wide.has(link.href) ? "hidden md:flex" : "flex"} items-center gap-1.5 sm:gap-2 px-1.5 sm:px-3 py-2 rounded-md text-sm font-medium whitespace-nowrap transition-colors ${
                    isActive
                      ? "gel-underline text-paper-900 dark:text-paper-50"
                      : "text-paper-600 dark:text-paper-300 hover:bg-paper-100 dark:hover:bg-paper-900 hover:text-paper-900 dark:hover:text-paper-50"
                  }`}
                >
                  {/* More than three links only fit a phone without their icons */}
                  <Icon className={`w-4 h-4 ${!crowded ? "" : owner ? "owner-away" : "hidden sm:block"}`} />
                  {link.label}
                </Link>
              );
            })}
          </div>
          <div className="order-2 md:order-3 flex items-center gap-2 sm:gap-4 shrink-0">
            <LoginButton />
            <Link href="/cards" aria-label="Look up a card" aria-current={pathname === "/cards" ? "page" : undefined} className="md:hidden p-2 rounded-full text-paper-600 dark:text-paper-300 hover:bg-paper-100 dark:hover:bg-paper-800"><Search className="w-5 h-5" aria-hidden /></Link>
            <ThemeToggle />
          </div>
        </div>
      </div>
    </nav>
  );
}

/** The owner's Connect page, in the footer on phones, where the menu has no room for it. */
export function ConnectLink({ className }: { className?: string }) {
  const owner = useOwnerSpot();
  return owner !== null ? <Link href="/connect" className={`${owner} md:hidden ${className ?? ""}`}>Connect</Link> : null;
}
