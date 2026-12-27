import type { Metadata } from "next";
import { MCP_URL } from "@/lib/server/oauth";
import { Connections } from "./Connections";
import { CopyText } from "./CopyText";

export const metadata: Metadata = { title: "Connect Claude or Gemini · Cardcaptor Stuart" };

const code = "font-mono text-[0.9em] break-all";
const APPS: { name: string; steps: React.ReactNode[] }[] = [
  { name: "Claude (web, desktop and phone)", steps: [
    <>On claude.ai, open Customize, then Connectors, and choose Add custom connector.</>,
    <>Paste the address above, then choose Add and Connect. It works on your phone once it&apos;s added.</>,
    <>On a work or team plan, an owner of the plan has to add it first, under Organization settings, Connectors.</>,
  ] },
  { name: "Gemini (web and phone)", steps: [
    <>On a computer, sign in to gemini.google.com with a personal Google account. Custom apps aren&apos;t offered on work accounts yet.</>,
    <>Open Settings, then Connected Apps (it may be under Personal Intelligence), and choose Add a custom app.</>,
    <>Paste the address above and follow the steps. In a chat, type @ to pick it.</>,
  ] },
  { name: "Claude Code", steps: [
    <>Run <span className={code}>claude mcp add --transport http --scope user cardcaptor {MCP_URL}</span></>,
    <>Then type <span className={code}>/mcp</span>, pick cardcaptor and sign in.</>,
  ] },
  { name: "Antigravity", steps: [
    <>In the agent panel, open the … menu, then MCP Servers, Manage MCP Servers, View raw config.</>,
    <>Add <span className={code}>{`"cardcaptor": { "serverUrl": "${MCP_URL}" }`}</span> under mcpServers, save, then choose Authenticate.</>,
  ] },
];

export default function ConnectPage() {
  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-3xl mx-auto">
        <h1 className="text-3xl font-brand font-bold text-paper-900 dark:text-paper-50"><span className="washi">Connect Claude or Gemini</span></h1>
        <p className="mt-2 max-w-prose text-paper-700 dark:text-paper-200">
          Claude, Gemini and Antigravity can work with this site directly: read and edit decks, check brackets, look up and
          sort the collection, watch prices for the want list, and keep play boxes up to date. Only the site&apos;s owner can connect one.
        </p>

        <section aria-labelledby="address" className="mt-8">
          <h2 id="address" className="font-brand font-bold text-xl text-paper-900 dark:text-paper-100 mb-2">Server address</h2>
          <CopyText value={MCP_URL} />
        </section>

        <Connections />

        <section aria-labelledby="how" className="mt-10">
          <h2 id="how" className="font-brand font-bold text-xl text-paper-900 dark:text-paper-100">How to connect</h2>
          {APPS.map(a => (
            <div key={a.name} className="mt-5">
              <h3 className="font-semibold text-paper-900 dark:text-paper-100">{a.name}</h3>
              <ol className="mt-1 list-decimal pl-5 space-y-1 max-w-prose text-paper-700 dark:text-paper-200">
                {a.steps.map((s, i) => <li key={i}>{s}</li>)}
              </ol>
            </div>
          ))}
          <p className="mt-6 max-w-prose text-paper-700 dark:text-paper-200">
            Each one sends you back here to sign in with Google and choose whether it can edit or only view.
          </p>
        </section>
      </div>
    </main>
  );
}
