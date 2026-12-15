import type { Metadata } from "next";
import { authorizeParams, checkAuthorize, redirectBack } from "@/lib/server/oauth";
import { ApproveApp } from "./ApproveApp";

export const metadata: Metadata = { title: "Connect an app · Cardcaptor Stuart", robots: { index: false } };

/** Where Claude, Gemini or Antigravity sends the owner to allow the connection. */
export default async function AuthorizePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const query = await searchParams;
  const params = authorizeParams(f => query[f]);
  const request = checkAuthorize(params);
  return (
    <main className="flex-1 bg-transparent p-4 md:p-8">
      <div className="max-w-lg mx-auto bg-white dark:bg-paper-900 rounded-2xl border border-paper-200 dark:border-paper-800 shadow-sm p-6 sm:p-8">
        {"error" in request ? (
          <>
            <h1 className="text-2xl font-brand font-bold text-paper-900 dark:text-paper-50 text-balance">This app can&apos;t be connected</h1>
            <p className="mt-3 text-paper-700 dark:text-paper-200">{request.error}</p>
          </>
        ) : (
          <ApproveApp app={request.app} params={params} canAskToEdit={request.maxScope === "write"} cancelUrl={redirectBack(request, { error: "access_denied" })} />
        )}
      </div>
    </main>
  );
}
