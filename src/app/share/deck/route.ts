import { asList, MOST_FILES, MOST_TEXT, SHARED_KEY, nameFrom, type Incoming } from '@/lib/deckImport';

// Where a phone sends what is shared with the installed site (share_target in app/manifest.ts): a deck's
// text or file from ManaBox, or a deck's link. Nothing is kept or saved here. It is handed to the page that
// imports decks, in that browser only, and becomes a deck when the owner says so there.

const page = (decks: Incoming[], to: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Opening…</title><p>Opening the deck builder…</p><script>
try { sessionStorage.setItem(${JSON.stringify(SHARED_KEY)}, JSON.stringify(${JSON.stringify(decks).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')})); } catch {}
location.replace(${JSON.stringify(to)});
</script></html>`;

export async function POST(request: Request) {
  const decks: Incoming[] = [];
  try {
    const form = await request.formData(), said = (k: string) => String(form.get(k) ?? '').trim();
    for (const f of form.getAll('decks').slice(0, MOST_FILES)) if (f instanceof File && f.size && f.size <= MOST_TEXT) decks.push({ name: nameFrom(f.name), text: asList(await f.text()) });
    const text = [said('text'), said('url')].filter(Boolean).join('\n').slice(0, MOST_TEXT);
    if (!decks.length && text) decks.push({ name: said('title').slice(0, 80), text });
  } catch { /* the page opens without it */ }
  return new Response(page(decks, `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/decks/brew?shared=1`), { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

// Opened by hand, with nothing shared
export const GET = () => new Response(null, { status: 303, headers: { Location: `${process.env.NEXT_PUBLIC_BASE_PATH || ''}/decks/brew` } });
