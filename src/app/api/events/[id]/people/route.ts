import { answer, bodyOf, newGuest, removeSignUp, signUp, updateSignUp, viewerOf } from "@/lib/server/events";

type Context = { params: Promise<{ id: string }> };

// Sign up. The first time in a browser, the answer carries the cookie that lets them change it later.
export async function POST(request: Request, { params }: Context) {
  const viewer = await viewerOf(request.headers);
  const fresh = viewer.isHost || viewer.guest ? null : newGuest();
  const { name } = await bodyOf(request);
  const { id } = await params;
  return answer(async () => ({ event: await signUp(fresh ? { ...viewer, guest: fresh.guest } : viewer, id, name) }), fresh ? { "Set-Cookie": fresh.cookie } : {});
}

// A name or payment, by the host or the person themselves
export async function PATCH(request: Request, { params }: Context) {
  return answer(async () => ({ event: await updateSignUp(await viewerOf(request.headers), (await params).id, await bodyOf(request)) }));
}

export async function DELETE(request: Request, { params }: Context) {
  return answer(async () => ({ event: await removeSignUp(await viewerOf(request.headers), (await params).id, new URL(request.url).searchParams.get("person")) }));
}
