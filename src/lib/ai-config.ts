import "server-only";
/** Fournisseur d'IA : Anthropic si ANTHROPIC_API_KEY est présente, sinon Gemini (clé gratuite) si GEMINI_API_KEY est présente. */
export type AiProvider = "anthropic" | "gemini";
export function aiProvider(): AiProvider | null {
  if (process.env.ANTHROPIC_API_KEY) return "anthropic";
  if (process.env.GEMINI_API_KEY) return "gemini";
  return null;
}
export function isAiConfigured() { return aiProvider() !== null; }
export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
export const AI_MODEL = aiProvider() === "gemini" ? GEMINI_MODEL : process.env.AI_MODEL || "claude-opus-5-5";
