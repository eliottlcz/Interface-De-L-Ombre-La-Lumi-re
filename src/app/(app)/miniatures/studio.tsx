"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, ImagePlus, Type } from "lucide-react";
import { Button, Card, Field, Input, PageHeader, Select } from "@/components/ui";

/** Studio de miniatures : tout se passe dans le navigateur (canvas) ; aucune image n'est envoyée au serveur. */
const W = 1280, H = 720;
const COLORS: [string, string][] = [["Or", "#DFC662"], ["Crème", "#F5F4F0"], ["Noir", "#000000"], ["Gris", "#8F8A80"], ["Olive", "#594F27"]];
const FONTS: [string, string][] = [["Titre (grotesque large)", "800 {s}px Archivo Variable, Archivo, system-ui, sans-serif"], ["Texte (Instrument Sans)", "600 {s}px Instrument Sans Variable, Instrument Sans, system-ui, sans-serif"], ["Citation (serif italique)", "italic 400 {s}px Instrument Serif, Georgia, serif"]];
const LOGOS: [string, string][] = [["Aucun", ""], ["Logo doré", "/brand/logo-tile.png"], ["Logo sur fond noir", "/brand/logo-stacked.png"], ["Signature horizontale", "/brand/logo-inline.png"], ["Texte noir / crème", "/brand/logo-text-black-cream.png"]];
const TEMPLATES = {
  interview: { label: "Interview — texte en bas", pos: "bas", shade: true },
  titre: { label: "Titre centré sur fond sombre", pos: "centre", shade: true },
  haut: { label: "Titre en haut", pos: "haut", shade: true },
} as const;
type TplKey = keyof typeof TEMPLATES;

const load = (src: string) => new Promise<HTMLImageElement>((res, rej) => { const i = new window.Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("Image illisible")); i.src = src; });

export function ThumbnailStudio() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [err, setErr] = useState("");
  const [v, setV] = useState({ title: "TITRE DE L'ÉPISODE", sub: "", tpl: "interview" as TplKey, color: "#F5F4F0", accent: "#DFC662", font: 0, size: 96, logo: "/brand/logo-tile.png", logoPos: "droite", dim: 45 });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.type === "range" ? Number(e.target.value) : e.target.value });

  const draw = useCallback(async () => {
    const c = ref.current; if (!c) return;
    const g = c.getContext("2d")!;
    g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
    if (photo) { const r = Math.max(W / photo.width, H / photo.height); const w = photo.width * r, h = photo.height * r; g.drawImage(photo, (W - w) / 2, (H - h) / 2, w, h); }
    const t = TEMPLATES[v.tpl];
    if (t.shade) { const gr = g.createLinearGradient(0, t.pos === "haut" ? 0 : H, 0, t.pos === "haut" ? H * 0.7 : H * 0.25); gr.addColorStop(0, `rgba(0,0,0,${v.dim / 100 + 0.35})`); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = t.pos === "centre" ? `rgba(0,0,0,${v.dim / 100})` : gr; g.fillRect(0, 0, W, H); }
    g.fillStyle = v.accent; g.fillRect(60, t.pos === "haut" ? 60 : t.pos === "centre" ? H / 2 - v.size - 40 : H - 60 - v.size * 2.4, 120, 8);
    const font = FONTS[v.font][1].replace("{s}", String(v.size));
    g.font = font; g.fillStyle = v.color; g.textBaseline = "top";
    const words = v.title.toUpperCase().split(/\s+/); const lines: string[] = []; let cur = "";
    for (const w of words) { const test = cur ? cur + " " + w : w; if (g.measureText(test).width > W - 160 && cur) { lines.push(cur); cur = w; } else cur = test; }
    if (cur) lines.push(cur);
    const lh = v.size * 1.08, total = lines.length * lh + (v.sub ? v.size * 0.6 : 0);
    let y = t.pos === "haut" ? 90 : t.pos === "centre" ? (H - total) / 2 : H - 70 - total;
    for (const l of lines) { g.fillText(l, 60, y); y += lh; }
    if (v.sub) { g.font = FONTS[1][1].replace("{s}", String(Math.round(v.size * 0.42))); g.fillStyle = v.accent; g.fillText(v.sub, 60, y + 6); }
    if (v.logo) { try { const l = await load(v.logo); const lw = 150, lhh = (l.height / l.width) * lw; g.drawImage(l, v.logoPos === "gauche" ? 40 : W - lw - 40, t.pos === "haut" ? H - lhh - 40 : 40, lw, lhh); } catch { /* logo indisponible */ } }
  }, [photo, v]);
  useEffect(() => { void document.fonts?.ready.then(draw); void draw(); }, [draw]);

  const onFile = async (f: File | undefined) => {
    setErr(""); if (!f) return;
    if (!f.type.startsWith("image/")) { setErr("Ce fichier n'est pas une image."); return; }
    try { const url = URL.createObjectURL(f); setPhoto(await load(url)); } catch { setErr("Image illisible (format non pris en charge par ce navigateur)."); }
  };
  const download = () => ref.current?.toBlob((b) => { if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = "miniature.png"; a.click(); }, "image/png");

  return (
    <div>
      <PageHeader eyebrow="Miniatures" title="Studio de miniatures" description="Importez une photo (photothèque de l'iPhone ou de l'iPad, ordinateur), ajoutez le titre, les couleurs et le logo du média, puis téléchargez la miniature en 1280 × 720." />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="p-3"><canvas ref={ref} width={W} height={H} className="h-auto w-full rounded-lg bg-black" aria-label="Aperçu de la miniature" /></Card>
        <Card className="flex flex-col gap-3 p-4">
          <label className="inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full border border-gold px-4 text-sm text-gold"><ImagePlus className="size-4" />Importer une photo
            <input type="file" accept="image/*" className="sr-only" aria-label="Importer une photo" onChange={(e) => void onFile(e.target.files?.[0])} /></label>
          {err && <p role="alert" className="text-xs text-danger">{err}</p>}
          <Field label="Titre"><Input value={v.title} onChange={set("title")} /></Field>
          <Field label="Sous-titre"><Input value={v.sub} onChange={set("sub")} /></Field>
          <Field label="Modèle"><Select value={v.tpl} onChange={set("tpl")}>{Object.entries(TEMPLATES).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</Select></Field>
          <Field label="Police"><Select value={String(v.font)} onChange={(e) => setV({ ...v, font: Number(e.target.value) })}>{FONTS.map(([n], i) => <option key={n} value={i}>{n}</option>)}</Select></Field>
          <Field label={`Taille du titre : ${v.size}`}><input type="range" min={48} max={160} value={v.size} onChange={set("size")} className="w-full" /></Field>
          <Field label={`Assombrissement : ${v.dim}%`}><input type="range" min={0} max={70} value={v.dim} onChange={set("dim")} className="w-full" /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Couleur du titre"><Select value={v.color} onChange={set("color")}>{COLORS.map(([n, h]) => <option key={h} value={h}>{n}</option>)}</Select></Field>
            <Field label="Couleur d'accent"><Select value={v.accent} onChange={set("accent")}>{COLORS.map(([n, h]) => <option key={h} value={h}>{n}</option>)}</Select></Field>
          </div>
          <Field label="Logo"><Select value={v.logo} onChange={set("logo")}>{LOGOS.map(([n, s]) => <option key={n} value={s}>{n}</option>)}</Select></Field>
          <Field label="Position du logo"><Select value={v.logoPos} onChange={set("logoPos")}><option value="droite">À droite</option><option value="gauche">À gauche</option></Select></Field>
          <Button variant="gold" onClick={download}><Download className="size-4" />Télécharger (PNG)</Button>
          <p className="flex items-start gap-1 text-[11px] text-muted"><Type className="mt-0.5 size-3 shrink-0" />Le traitement se fait sur votre appareil : la photo n&apos;est envoyée nulle part.</p>
        </Card>
      </div>
    </div>
  );
}
