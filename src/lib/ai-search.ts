import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { aiProvider, GEMINI_MODEL } from "@/lib/ai-config";

/**
 * Appel d'un modèle d'IA AVEC recherche web (Anthropic : outil de recherche web ; Gemini : recherche Google).
 * Renvoie le texte, le modèle utilisé et un contrôle des sources : seules les pages réellement consultées par la recherche sont acceptées.
 */
export type SearchResult = { text: string; model: string; sourceOk: (url: string) => boolean; consulted: string[] };

export const VEILLE_MODEL = process.env.VEILLE_MODEL || "claude-sonnet-5-5";
const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
const sameSite = (hosts: Set<string>) => (url: string) => { const h = host(url); return Boolean(h) && [...hosts].some((x) => h === x || h.endsWith("." + x) || x.endsWith("." + h)); };

async function viaAnthropic(system: string, user: string, maxUses: number): Promise<SearchResult> {
  const client = new Anthropic();
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: user }];
  let final: Anthropic.Beta.BetaMessage | null = null;
  for (let i = 0; i < 4; i++) {
    const stream = client.beta.messages.stream({
      model: VEILLE_MODEL, max_tokens: 32000, system,
      tools: [{ type: "web_search_20260209", name: "web_search", max_uses: maxUses, user_location: { type: "approximate", country: "FR", city: "Paris", timezone: "Europe/Paris" } }],
      messages,
    });
    final = await stream.finalMessage();
    if (final.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: final.content });
  }
  if (!final) throw new Error("Aucune réponse de l'IA.");
  if (final.stop_reason === "refusal") throw new Error("L'IA a refusé la demande.");
  if (final.stop_reason === "max_tokens") throw new Error("Réponse de l'IA tronquée.");
  const text = final.content.filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text").map((b) => b.text).join("\n");
  const urls = new Set<string>();
  for (const b of final.content) {
    if (b.type === "web_search_tool_result" && Array.isArray(b.content)) for (const r of b.content) if ("url" in r) urls.add(r.url);
    if (b.type === "text" && b.citations) for (const c of b.citations) if ("url" in c && typeof c.url === "string") urls.add(c.url);
  }
  const hosts = new Set([...urls].map(host).filter(Boolean));
  return { text, model: final.model, consulted: [...urls], sourceOk: (u) => urls.has(u) || sameSite(hosts)(u) };
}

/** Plus récent modèle « flash » proposé par l'API (utilisé si le modèle configuré n'existe plus ou n'est plus offert). */
export async function listGeminiModel(): Promise<string | null> {
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": process.env.GEMINI_API_KEY! } });
  if (!r.ok) return null;
  const j = await r.json() as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  const ok = (j.models ?? []).filter((m) => m.supportedGenerationMethods?.includes("generateContent") && /flash/i.test(m.name) && !/(lite|image|tts|live|audio|thinking|exp|preview|latest)/i.test(m.name)).map((m) => m.name.replace(/^models\//, ""));
  const ver = (n: string) => Number((/(\d+(?:\.\d+)?)/.exec(n) ?? [])[1] ?? 0);
  return ok.sort((a, b) => ver(b) - ver(a))[0] ?? null;
}
let geminiModelCache: string | null = null;

async function viaGemini(system: string, user: string): Promise<SearchResult> {
  const call = (model: string) => fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST", headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
    body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }], tools: [{ google_search: {} }], generationConfig: { temperature: 0.3, maxOutputTokens: 16000 } }),
  });
  type Res = { error?: { message?: string }; candidates?: { finishReason?: string; content?: { parts?: { text?: string }[] }; groundingMetadata?: { groundingChunks?: { web?: { uri?: string; title?: string } }[] } }[] };
  let model = geminiModelCache ?? GEMINI_MODEL;
  let r = await call(model);
  if (r.status === 404) { const alt = await listGeminiModel(); if (alt && alt !== model) { model = alt; r = await call(model); } }
  if (r.ok) geminiModelCache = model;
  const j = await r.json().catch(() => ({})) as Res;
  if (!r.ok) throw new Error(r.status === 429 ? `Limite de l'API Gemini atteinte : ${(j.error?.message ?? "").slice(0, 160)}` : `Erreur de l'API Gemini (${r.status}) : ${(j.error?.message ?? "").slice(0, 160)}`);
  const c = j.candidates?.[0];
  if (!c || c.finishReason === "SAFETY") throw new Error("Gemini n'a pas renvoyé de réponse exploitable.");
  if (c.finishReason === "MAX_TOKENS") throw new Error("Réponse de l'IA tronquée.");
  const chunks = c.groundingMetadata?.groundingChunks ?? [];
  const domains = new Set(chunks.map((x) => (x.web?.title ?? "").toLowerCase()).filter(Boolean)); // le titre d'une source Gemini est son nom de domaine
  const text = (c.content?.parts ?? []).map((p) => p.text ?? "").join("\n");
  return { text, model, consulted: chunks.map((x) => x.web?.uri ?? "").filter(Boolean), sourceOk: sameSite(domains) };
}

export async function askWithSearch(system: string, user: string, opts: { maxSearches?: number } = {}): Promise<SearchResult> {
  const p = aiProvider();
  if (p === "anthropic") return viaAnthropic(system, user, opts.maxSearches ?? 12);
  if (p === "gemini") return viaGemini(system, user);
  throw new Error("Aucune clé d'API IA configurée (ANTHROPIC_API_KEY ou GEMINI_API_KEY).");
}
