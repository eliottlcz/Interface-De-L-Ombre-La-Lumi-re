import { pipelineIndex, stageIndex, type EpisodeStage, type PipelineStatus } from "@/lib/labels";

/** Fonctions pures de correspondance entre l'état d'un invité, son épisode et ses contenus (aucun accès base). */

export type Category = "a_contacter" | "mail_envoye" | "a_relancer" | "invite_recu";

/** Catégorie historique dérivée de l'état d'avancement. */
export function categoryOfPipeline(p: PipelineStatus): Category {
  switch (p) {
    case "a_demarcher": return "a_contacter";
    case "contact_envoye": case "en_attente_reponse": case "reponse_positive": return "mail_envoye";
    case "relance_a_effectuer": return "a_relancer";
    default: return "invite_recu";
  }
}

/** Étape minimale de l'épisode correspondant à un état d'invité (null : pas encore d'épisode nécessaire). */
export function episodeStageFor(p: PipelineStatus): EpisodeStage | null {
  switch (p) {
    case "interview_confirmee": return "confirme";
    case "interview_realisee": return "tournage_realise";
    case "en_montage": return "montage";
    case "montage_finalise": return "programmation";
    case "publiee": case "diffusion_a_terminer": return "publication";
    default: return null;
  }
}

/** État d'invité déduit de l'avancement de son épisode et de la diffusion de ses contenus. */
export function pipelineOfEpisode(stage: EpisodeStage, contents: { status: string }[]): PipelineStatus | null {
  const i = stageIndex(stage);
  if (i < stageIndex("confirme")) return null;
  if (i <= stageIndex("preparation")) return "interview_confirmee";
  if (stage === "tournage_realise") return "interview_realisee";
  if (i <= stageIndex("habillage")) return "en_montage";
  if (stage === "programmation") return "montage_finalise";
  // publication / promotion terminée : « publiée » seulement si rien n'attend d'être diffusé ailleurs
  const enAttente = contents.some((c) => c.status !== "publie");
  return enAttente ? "diffusion_a_terminer" : "publiee";
}

/** Vrai si passer de `from` à `to` fait avancer l'invité. */
export const isForward = (from: PipelineStatus, to: PipelineStatus) => pipelineIndex(to) > pipelineIndex(from);
