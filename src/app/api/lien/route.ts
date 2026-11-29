import { NextResponse, type NextRequest } from "next/server";
import { consumeToken } from "@/lib/auth/consume-token";

export const dynamic = "force-dynamic";

/** Activation d'un lien (création de compte ou nouveau mot de passe) par formulaire classique : fonctionne sans JavaScript, sur tout réseau. */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && new URL(origin).host !== req.headers.get("host")) return new NextResponse("Origine refusée", { status: 403 });
  const form = await req.formData();
  const token = String(form.get("token") ?? "");
  const name = String(form.get("name") ?? "");
  const r = await consumeToken(token, name, String(form.get("password") ?? ""), String(form.get("confirm") ?? ""));
  if (r.ok) return NextResponse.redirect(new URL("/", req.url), 303);
  const back = NextResponse.redirect(new URL(`/lien/${encodeURIComponent(token)}`, req.url), 303);
  back.cookies.set("dlal_flash", JSON.stringify({ error: r.error, name: name.slice(0, 200) }), { httpOnly: true, sameSite: "lax", path: "/lien", maxAge: 60, secure: process.env.NODE_ENV === "production" });
  return back;
}
