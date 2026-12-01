/**
 * Schéma de la base de données — De l'Ombre à la Lumière (QG)
 * PostgreSQL. Les migrations SQL sont générées dans /drizzle via `npm run db:generate`.
 */
import { sql } from "drizzle-orm";
import {
  pgTable, pgEnum, uuid, text, varchar, timestamp, boolean, integer, bigint, jsonb,
  date, numeric, index, uniqueIndex, customType, check, smallint, type AnyPgColumn,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

/* ───────────── Enums ───────────── */
export const roleEnum = pgEnum("role", ["administrateur", "producteur", "collaborateur", "lecteur"]);
export const taskStatusEnum = pgEnum("task_status", ["a_faire", "en_cours", "en_attente", "termine"]);
export const priorityEnum = pgEnum("priority", ["basse", "normale", "haute", "urgente"]);
export const pipelineStatusEnum = pgEnum("pipeline_status", ["a_demarcher", "contact_envoye", "en_attente_reponse", "relance_a_effectuer", "reponse_positive", "interview_confirmee", "interview_realisee", "en_montage", "montage_finalise", "publiee", "diffusion_a_terminer"]);
export const contactCategoryEnum = pgEnum("contact_category", ["a_contacter", "mail_envoye", "a_relancer", "invite_recu"]);
export const interactionTypeEnum = pgEnum("interaction_type", ["mail_envoye", "relance", "reponse", "appel", "rendez_vous", "note", "changement_statut"]);
export const episodeStageEnum = pgEnum("episode_stage", [
  "identifie", "premier_contact", "interesse", "confirme", "preparation", "tournage_realise",
  "montage", "validation", "habillage", "programmation", "publication", "promotion_terminee",
]);
export const eventTypeEnum = pgEnum("event_type", [
  "prise_contact", "relance", "interview", "tournage", "montage", "validation",
  "pub_youtube", "pub_instagram", "pub_tiktok", "pub_podcast", "autre", "rappel", "rendez_vous", "echeance",
]);
export const contentKindEnum = pgEnum("content_kind", ["youtube_complet", "audio", "short", "reel", "tiktok", "teaser", "citation", "promo"]);
export const contentStatusEnum = pgEnum("content_status", ["a_produire", "en_montage", "a_valider", "a_publier", "programme", "publie"]);
export const guestDocKindEnum = pgEnum("guest_doc_kind", ["droit_image", "autorisation_diffusion", "production", "complementaire"]);
export const guestDocStatusEnum = pgEnum("guest_doc_status", ["manquant", "demande", "recu", "valide"]);
export const txTypeEnum = pgEnum("tx_type", ["depense", "recette", "remboursement"]);
export const txStatusEnum = pgEnum("tx_status", ["regle", "a_regler"]);
export const ideaStatusEnum = pgEnum("idea_status", ["nouvelle", "favori", "ignoree", "transformee"]);
export const resourceSectionEnum = pgEnum("resource_section", ["identite", "documents", "communication", "production", "idees", "miniatures", "financier"]);
export const metricSourceEnum = pgEnum("metric_source", ["api", "manuel"]);
export const authTokenTypeEnum = pgEnum("auth_token_type", ["invitation", "reinitialisation"]);

/* ───────────── Utilisateurs & sécurité ───────────── */
export const users = pgTable("users", {
  id: id(),
  email: varchar("email", { length: 320 }).notNull(),
  name: varchar("name", { length: 120 }).notNull(),
  title: varchar("title", { length: 120 }),
  role: roleEnum("role").notNull().default("collaborateur"),
  /** Ajustements de permissions par utilisateur : { "finances.voir": true, "coffre.voir": false } */
  permissionOverrides: jsonb("permission_overrides").$type<Record<string, boolean>>().notNull().default({}),
  passwordHash: text("password_hash"),
  active: boolean("active").notNull().default(true),
  lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("users_email_unique").on(sql`lower(${t.email})`)]);

export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  ip: varchar("ip", { length: 64 }),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [index("sessions_user_idx").on(t.userId)]);

export const authTokens = pgTable("auth_tokens", {
  id: id(),
  type: authTokenTypeEnum("type").notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  name: varchar("name", { length: 120 }),
  role: roleEnum("role"),
  userId: uuid("user_id").references(() => users.id, { onDelete: "cascade" }),
  tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

/** Journal des connexions (réussies et échouées) — sert aussi à la limitation de tentatives. */
export const loginEvents = pgTable("login_events", {
  id: id(),
  email: varchar("email", { length: 320 }).notNull(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  success: boolean("success").notNull(),
  ip: varchar("ip", { length: 64 }),
  userAgent: text("user_agent"),
  reason: varchar("reason", { length: 80 }),
  createdAt: createdAt(),
}, (t) => [index("login_events_email_idx").on(t.email, t.createdAt), index("login_events_ip_idx").on(t.ip, t.createdAt)]);

/** Historique des actions (toutes les modifications + actions sensibles). */
export const auditLog = pgTable("audit_log", {
  id: id(),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  action: varchar("action", { length: 80 }).notNull(),
  entityType: varchar("entity_type", { length: 40 }),
  entityId: uuid("entity_id"),
  summary: text("summary").notNull(),
  sensitive: boolean("sensitive").notNull().default(false),
  metadata: jsonb("metadata").$type<Record<string, unknown>>(),
  createdAt: createdAt(),
}, (t) => [index("audit_created_idx").on(t.createdAt), index("audit_entity_idx").on(t.entityType, t.entityId)]);

/* ───────────── CRM ───────────── */
export type Socials = { instagram?: string; tiktok?: string; linkedin?: string; youtube?: string; x?: string; site?: string };

export const contacts = pgTable("contacts", {
  id: id(),
  firstName: varchar("first_name", { length: 120 }).notNull(),
  lastName: varchar("last_name", { length: 120 }).notNull().default(""),
  profession: varchar("profession", { length: 200 }),
  company: varchar("company", { length: 200 }),
  email: varchar("email", { length: 320 }),
  phone: varchar("phone", { length: 60 }),
  socials: jsonb("socials").$type<Socials>().notNull().default({}),
  category: contactCategoryEnum("category").notNull().default("a_contacter"),
  /** État d'avancement réel de l'invité (source de vérité) ; `category` en est dérivée. */
  pipelineStatus: pipelineStatusEnum("pipeline_status").notNull().default("a_demarcher"),
  priority: priorityEnum("priority").notNull().default("normale"),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  whyInteresting: text("why_interesting"),
  notes: text("notes"),
  lastContactAt: timestamp("last_contact_at", { withTimezone: true }),
  lastEmailSubject: varchar("last_email_subject", { length: 300 }),
  responseReceived: boolean("response_received").notNull().default(false),
  followupCount: integer("followup_count").notNull().default(0),
  nextAction: text("next_action"),
  nextFollowupAt: date("next_followup_at"),
  shootDate: date("shoot_date"),
  publishDate: date("publish_date"),
  episodeUrl: text("episode_url"),
  driveFolderId: varchar("drive_folder_id", { length: 200 }),
  driveFolderUrl: text("drive_folder_url"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex("contacts_email_unique").on(sql`lower(${t.email})`).where(sql`${t.email} is not null and ${t.email} <> ''`),
  index("contacts_category_idx").on(t.category),
]);

export const contactInteractions = pgTable("contact_interactions", {
  id: id(),
  contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  type: interactionTypeEnum("type").notNull(),
  subject: varchar("subject", { length: 300 }),
  body: text("body"),
  occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
}, (t) => [index("interactions_contact_idx").on(t.contactId, t.occurredAt)]);

/* ───────────── Production ───────────── */
export type PublicationLinks = { youtube?: string; spotify?: string; apple?: string; deezer?: string; instagram?: string; tiktok?: string; autre?: string };

export const episodes = pgTable("episodes", {
  id: id(),
  number: integer("number"),
  title: varchar("title", { length: 300 }).notNull(),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  stage: episodeStageEnum("stage").notNull().default("identifie"),
  producerId: uuid("producer_id").references(() => users.id, { onDelete: "set null" }),
  shootDate: timestamp("shoot_date", { withTimezone: true }),
  shootLocation: varchar("shoot_location", { length: 300 }),
  prepNotes: text("prep_notes"),
  interviewQuestions: text("interview_questions"),
  videoUrl: text("video_url"),
  audioUrl: text("audio_url"),
  graphicsUrl: text("graphics_url"),
  adminDocsUrl: text("admin_docs_url"),
  plannedPublishDate: date("planned_publish_date"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  publicationLinks: jsonb("publication_links").$type<PublicationLinks>().notNull().default({}),
  driveFolderId: varchar("drive_folder_id", { length: 200 }),
  driveFolderUrl: text("drive_folder_url"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("episodes_number_unique").on(t.number).where(sql`${t.number} is not null`)]);

/** Validation de chaque étape (qui / quand). */
export const episodeStages = pgTable("episode_stages", {
  id: id(),
  episodeId: uuid("episode_id").notNull().references(() => episodes.id, { onDelete: "cascade" }),
  stage: episodeStageEnum("stage").notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }).notNull().defaultNow(),
  completedBy: uuid("completed_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [uniqueIndex("episode_stage_unique").on(t.episodeId, t.stage)]);

export const contents = pgTable("contents", {
  id: id(),
  episodeId: uuid("episode_id").references(() => episodes.id, { onDelete: "cascade" }),
  kind: contentKindEnum("kind").notNull(),
  title: varchar("title", { length: 300 }).notNull(),
  platform: varchar("platform", { length: 40 }).notNull(),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  pendingOwnerEmail: varchar("pending_owner_email", { length: 320 }),
  status: contentStatusEnum("status").notNull().default("a_produire"),
  plannedDate: date("planned_date"),
  fileUrl: text("file_url"),
  publicationUrl: text("publication_url"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("contents_episode_idx").on(t.episodeId)]);

/* ───────────── Tâches ───────────── */
export const tasks = pgTable("tasks", {
  id: id(),
  title: varchar("title", { length: 300 }).notNull(),
  description: text("description"),
  /** null = tâche commune */
  assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  priority: priorityEnum("priority").notNull().default("normale"),
  status: taskStatusEnum("status").notNull().default("a_faire"),
  dueDate: date("due_date"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  episodeId: uuid("episode_id").references(() => episodes.id, { onDelete: "set null" }),
  /** Clé d'automatisation pour éviter les doublons (ex. "ep:<id>:prep:questions"). */
  automationKey: varchar("automation_key", { length: 200 }),
  /** tache | rappel (rappel : reste visible dans « À ne pas oublier » jusqu'à validation) */
  kind: varchar("kind", { length: 12 }).notNull().default("tache"),
  /** none | daily | weekdays | weekly | monthly : à la validation, l'occurrence suivante est créée. */
  recurrence: varchar("recurrence", { length: 12 }).notNull().default("none"),
  seriesId: uuid("series_id"),
  /** Étape d'un projet commun. */
  parentId: uuid("parent_id").references((): AnyPgColumn => tasks.id, { onDelete: "cascade" }),
  isProject: boolean("is_project").notNull().default(false),
  /** Personne dont le compte n'existe pas encore : la tâche lui sera attribuée à la création du compte. */
  pendingOwnerEmail: varchar("pending_owner_email", { length: 320 }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("tasks_assignee_idx").on(t.assigneeId, t.status),
  uniqueIndex("tasks_automation_unique").on(t.automationKey).where(sql`${t.automationKey} is not null`),
]);

export const taskComments = pgTable("task_comments", {
  id: id(),
  taskId: uuid("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
  userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

/* ───────────── Pièces jointes (stockage privé en base) ───────────── */
export const attachments = pgTable("attachments", {
  id: id(),
  entityType: varchar("entity_type", { length: 40 }).notNull(),
  entityId: uuid("entity_id").notNull(),
  filename: varchar("filename", { length: 300 }).notNull(),
  mimeType: varchar("mime_type", { length: 120 }),
  size: integer("size"),
  /** Fichier stocké (≤ 15 Mo) — sinon `url` pointe vers Drive ou un lien externe. */
  data: bytea("data"),
  url: text("url"),
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("attachments_entity_idx").on(t.entityType, t.entityId)]);

/* ───────────── Calendrier ───────────── */
export const events = pgTable("events", {
  id: id(),
  title: varchar("title", { length: 300 }).notNull(),
  type: eventTypeEnum("type").notNull().default("autre"),
  startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  allDay: boolean("all_day").notNull().default(false),
  assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
  contactId: uuid("contact_id").references(() => contacts.id, { onDelete: "set null" }),
  episodeId: uuid("episode_id").references(() => episodes.id, { onDelete: "cascade" }),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  location: varchar("location", { length: 300 }),
  notes: text("notes"),
  automationKey: varchar("automation_key", { length: 200 }),
  /** Règle de récurrence (ex. « FREQ=WEEKLY;BYDAY=SU »). */
  rrule: varchar("rrule", { length: 120 }),
  done: boolean("done").notNull().default(false),
  /** Visible dans l'agenda de chacun (rendez-vous commun). */
  shared: boolean("shared").notNull().default(false),
  pendingOwnerEmail: varchar("pending_owner_email", { length: 320 }),
  contentId: uuid("content_id").references(() => contents.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index("events_starts_idx").on(t.startsAt),
  uniqueIndex("events_automation_unique").on(t.automationKey).where(sql`${t.automationKey} is not null`),
]);

/* ───────────── Checklists ───────────── */
export const checklists = pgTable("checklists", {
  id: id(),
  name: varchar("name", { length: 200 }).notNull(),
  phase: varchar("phase", { length: 20 }).notNull().default("avant"), // avant | apres | autre
  isTemplate: boolean("is_template").notNull().default(false),
  episodeId: uuid("episode_id").references(() => episodes.id, { onDelete: "cascade" }),
  eventId: uuid("event_id").references(() => events.id, { onDelete: "set null" }),
  sourceTemplateId: uuid("source_template_id"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const checklistItems = pgTable("checklist_items", {
  id: id(),
  checklistId: uuid("checklist_id").notNull().references(() => checklists.id, { onDelete: "cascade" }),
  label: varchar("label", { length: 300 }).notNull(),
  position: integer("position").notNull().default(0),
  done: boolean("done").notNull().default(false),
  doneBy: uuid("done_by").references(() => users.id, { onDelete: "set null" }),
  doneAt: timestamp("done_at", { withTimezone: true }),
});

/* ───────────── Documents administratifs invités ───────────── */
export const guestDocuments = pgTable("guest_documents", {
  id: id(),
  contactId: uuid("contact_id").notNull().references(() => contacts.id, { onDelete: "cascade" }),
  episodeId: uuid("episode_id").references(() => episodes.id, { onDelete: "set null" }),
  kind: guestDocKindEnum("kind").notNull(),
  title: varchar("title", { length: 300 }).notNull(),
  status: guestDocStatusEnum("status").notNull().default("manquant"),
  proofAttachmentId: uuid("proof_attachment_id").references(() => attachments.id, { onDelete: "set null" }),
  proofUrl: text("proof_url"),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  validatedBy: uuid("validated_by").references(() => users.id, { onDelete: "set null" }),
  validatedAt: timestamp("validated_at", { withTimezone: true }),
  notes: text("notes"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  // Un document ne peut être « reçu » ou « validé » sans preuve.
  check("guest_doc_proof_required", sql`${t.status} not in ('recu','valide') or ${t.proofAttachmentId} is not null or (${t.proofUrl} is not null and ${t.proofUrl} <> '')`),
  check("guest_doc_validation_trace", sql`${t.status} <> 'valide' or (${t.validatedBy} is not null and ${t.validatedAt} is not null)`),
]);

/* ───────────── Finances ───────────── */
export const transactions = pgTable("transactions", {
  id: id(),
  type: txTypeEnum("type").notNull(),
  /** null tant que la date n'est pas renseignée (montant en attente). */
  date: date("date"),
  /** null tant que le montant n'est pas renseigné : jamais de montant fictif. */
  amountCents: bigint("amount_cents", { mode: "number" }),
  amountPending: boolean("amount_pending").notNull().default(false),
  /** eliott | arthur | commun (caisse de la société) ; null = payeur à renseigner. */
  paidBy: varchar("paid_by", { length: 10 }),
  /** Pour qui : commun | eliott | arthur. */
  forWhom: varchar("for_whom", { length: 10 }).notNull().default("commun"),
  /** Part d'Eliott (%) pour une dépense commune. */
  eliottSharePct: smallint("eliott_share_pct").notNull().default(50),
  category: varchar("category", { length: 40 }).notNull(),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  description: text("description").notNull(),
  episodeId: uuid("episode_id").references(() => episodes.id, { onDelete: "set null" }),
  status: txStatusEnum("status").notNull().default("regle"),
  dueDate: date("due_date"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [check("amount_positive", sql`${t.amountCents} > 0`), check("tx_amount_or_pending", sql`${t.amountCents} is not null or ${t.amountPending}`), index("tx_date_idx").on(t.date)]);

/* ───────────── Idées du jour ───────────── */
export type IdeaSource = { title: string; url: string };
export const ideas = pgTable("ideas", {
  id: id(),
  day: date("day").notNull(),
  title: varchar("title", { length: 300 }).notNull(),
  category: varchar("category", { length: 60 }),
  description: text("description").notNull(),
  relevance: text("relevance").notNull(),
  interest: text("interest").notNull(),
  actions: jsonb("actions").$type<string[]>().notNull().default([]),
  sources: jsonb("sources").$type<IdeaSource[]>().notNull().default([]),
  status: ideaStatusEnum("status").notNull().default("nouvelle"),
  taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
  model: varchar("model", { length: 80 }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("ideas_day_idx").on(t.day)]);

export const ideaRuns = pgTable("idea_runs", {
  id: id(),
  day: date("day").notNull(),
  status: varchar("status", { length: 20 }).notNull(), // succes | erreur | en_cours
  message: text("message"),
  triggeredBy: uuid("triggered_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

/* ───────────── Ressources ───────────── */
export const resources = pgTable("resources", {
  id: id(),
  section: resourceSectionEnum("section").notNull(),
  category: varchar("category", { length: 80 }),
  title: varchar("title", { length: 300 }).notNull(),
  description: text("description"),
  /** Contenu texte (modèles de mails, scripts…) */
  body: text("body"),
  url: text("url"),
  driveFileId: varchar("drive_file_id", { length: 200 }),
  restricted: boolean("restricted").notNull().default(false),
  /** Références et liens associés (idées, ressources). */
  links: jsonb("links").$type<{ label: string; url: string }[]>().notNull().default([]),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ───────────── Coffre-fort ───────────── */
export const vaultItems = pgTable("vault_items", {
  id: id(),
  service: varchar("service", { length: 120 }).notNull(),
  category: varchar("category", { length: 40 }).notNull().default("autre"),
  label: varchar("label", { length: 200 }),
  username: varchar("username", { length: 320 }),
  url: text("url"),
  /** Secret chiffré AES-256-GCM : iv.tag.ciphertext (base64) */
  secretEnc: text("secret_enc").notNull(),
  notesEnc: text("notes_enc"),
  keyVersion: integer("key_version").notNull().default(1),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/* ───────────── Intégrations & statistiques ───────────── */
export const integrations = pgTable("integrations", {
  id: id(),
  provider: varchar("provider", { length: 40 }).notNull().unique(), // google_drive | youtube | instagram | tiktok
  accountLabel: varchar("account_label", { length: 200 }),
  accessTokenEnc: text("access_token_enc"),
  refreshTokenEnc: text("refresh_token_enc"),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  scopes: text("scopes"),
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  connectedBy: uuid("connected_by").references(() => users.id, { onDelete: "set null" }),
  connectedAt: timestamp("connected_at", { withTimezone: true }),
  lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
  lastError: text("last_error"),
  updatedAt: updatedAt(),
});

export const oauthStates = pgTable("oauth_states", {
  state: varchar("state", { length: 64 }).primaryKey(),
  provider: varchar("provider", { length: 40 }).notNull(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  codeVerifier: varchar("code_verifier", { length: 128 }),
  createdAt: createdAt(),
});

/** Série temporelle des indicateurs de compte (abonnés, vues, écoutes…). */
export const metricSnapshots = pgTable("metric_snapshots", {
  id: id(),
  platform: varchar("platform", { length: 30 }).notNull(),
  metric: varchar("metric", { length: 60 }).notNull(),
  day: date("day").notNull(),
  value: numeric("value", { precision: 20, scale: 4, mode: "number" }).notNull(),
  source: metricSourceEnum("source").notNull(),
  note: text("note"),
  enteredBy: uuid("entered_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("metric_unique").on(t.platform, t.metric, t.day, t.source), index("metric_lookup_idx").on(t.platform, t.metric, t.day)]);

/** Performances par contenu publié (vidéo, Reel, TikTok, épisode podcast). */
export const contentStats = pgTable("content_stats", {
  id: id(),
  platform: varchar("platform", { length: 30 }).notNull(),
  externalId: varchar("external_id", { length: 200 }).notNull(),
  kind: varchar("kind", { length: 30 }).notNull(),
  title: text("title"),
  url: text("url"),
  publishedAt: timestamp("published_at", { withTimezone: true }),
  metrics: jsonb("metrics").$type<Record<string, number>>().notNull().default({}),
  source: metricSourceEnum("source").notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex("content_stats_unique").on(t.platform, t.externalId)]);

export const syncRuns = pgTable("sync_runs", {
  id: id(),
  provider: varchar("provider", { length: 40 }).notNull(),
  status: varchar("status", { length: 20 }).notNull(), // succes | erreur
  message: text("message"),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

/* ───────────── Notifications ───────────── */
export const notifications = pgTable("notifications", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: varchar("type", { length: 40 }).notNull(),
  title: varchar("title", { length: 300 }).notNull(),
  body: text("body"),
  link: text("link"),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  dedupeKey: varchar("dedupe_key", { length: 200 }),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  index("notif_user_idx").on(t.userId, t.readAt),
  uniqueIndex("notif_dedupe_unique").on(t.userId, t.dedupeKey).where(sql`${t.dedupeKey} is not null`),
]);

/** Paramètres applicatifs clé/valeur (ex. : identifiants publics des plateformes). */
export const appSettings = pgTable("app_settings", {
  key: varchar("key", { length: 80 }).primaryKey(),
  value: jsonb("value").$type<unknown>().notNull(),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});

/* ───────────── Objectifs quotidiens ───────────── */
export const objectives = pgTable("objectives", {
  id: id(),
  title: varchar("title", { length: 300 }).notNull(),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  pendingOwnerEmail: varchar("pending_owner_email", { length: 320 }),
  /** nouveaux_contacts : nombre de nouveaux invités démarchés (suivi automatique depuis le CRM). */
  metric: varchar("metric", { length: 30 }).notNull().default("nouveaux_contacts"),
  target: integer("target").notNull(),
  period: varchar("period", { length: 10 }).notNull().default("jour"),
  active: boolean("active").notNull().default(true),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  automationKey: varchar("automation_key", { length: 200 }),
}, (t) => [uniqueIndex("objectives_automation_unique").on(t.automationKey).where(sql`${t.automationKey} is not null`)]);

/** Données initiales déjà appliquées (une application = une ligne : jamais de doublon). */
export const dataImports = pgTable("data_imports", {
  key: varchar("key", { length: 120 }).primaryKey(),
  appliedAt: timestamp("applied_at", { withTimezone: true }).notNull().defaultNow(),
  report: jsonb("report").$type<Record<string, unknown>>().notNull().default({}),
});

/* ───────────── Veille & opportunités ───────────── */
export type WatchSource = { title: string; url: string };
export type WatchPerson = { name: string; role?: string | null; status: "confirme" | "probable" | "non_confirme"; sourceUrl?: string | null };
export type WatchScores = { editorial?: number; interview?: number; network?: number; partnership?: number; importance?: number; cost?: number; access?: number; timing?: number };

export const watchEvents = pgTable("watch_events", {
  id: id(),
  scope: varchar("scope", { length: 10 }).notNull().$type<"paris" | "europe">(),
  title: varchar("title", { length: 300 }).notNull(),
  description: text("description"),
  category: varchar("category", { length: 40 }).notNull().default("autre"),
  startsOn: date("starts_on").notNull(),
  startsTime: varchar("starts_time", { length: 5 }),
  endsOn: date("ends_on"),
  venue: varchar("venue", { length: 300 }),
  city: varchar("city", { length: 120 }),
  country: varchar("country", { length: 80 }),
  priceText: varchar("price_text", { length: 200 }),
  isFree: boolean("is_free"),
  accessConditions: text("access_conditions"),
  registrationRequired: boolean("registration_required"),
  registrationDeadline: date("registration_deadline"),
  websiteUrl: text("website_url"),
  ticketUrl: text("ticket_url"),
  sources: jsonb("sources").$type<WatchSource[]>().notNull().default([]),
  people: jsonb("people").$type<WatchPerson[]>().notNull().default([]),
  editorialInterest: text("editorial_interest"),
  interviewOpportunities: text("interview_opportunities"),
  networkingPotential: text("networking_potential"),
  partnershipPotential: text("partnership_potential"),
  scores: jsonb("scores").$type<WatchScores>().notNull().default({}),
  priority: smallint("priority"),
  priorityReason: text("priority_reason"),
  recommendation: text("recommendation"),
  opportunityTypes: text("opportunity_types").array().notNull().default(sql`'{}'`),
  status: varchar("status", { length: 10 }).notNull().default("actif").$type<"actif" | "annule" | "reporte" | "archive">(),
  statusNote: text("status_note"),
  dedupeKey: varchar("dedupe_key", { length: 400 }).notNull(),
  origin: varchar("origin", { length: 10 }).notNull().default("ia").$type<"ia" | "manuel" | "flux">(),
  linkOk: boolean("link_ok"),
  linkCheckedAt: timestamp("link_checked_at", { withTimezone: true }),
  firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
  lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }).notNull().defaultNow(),
  favorite: boolean("favorite").notNull().default(false),
  workflow: varchar("workflow", { length: 20 }).$type<"a_contacter" | "a_organiser" | "participation" | "participe" | null>(),
  attendees: varchar("attendees", { length: 10 }).$type<"eliott" | "arthur" | "both" | null>(),
  accreditationStatus: varchar("accreditation_status", { length: 12 }).$type<"ouvert" | "a_venir" | "ferme" | "indisponible" | null>(),
  pressContact: text("press_contact"),
  pressUrl: text("press_url"),
  pressDeadline: date("press_deadline"),
  pressConditions: text("press_conditions"),
  accreditationWorkflow: varchar("accreditation_workflow", { length: 20 }).$type<"a_contacter" | "demande_envoyee" | "en_attente" | "acceptee" | "refusee" | null>(),
  notes: text("notes"),
  calendarEventId: uuid("calendar_event_id").references(() => events.id, { onDelete: "set null" }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("watch_events_dedupe_unique").on(t.dedupeKey), index("watch_events_date_idx").on(t.startsOn)]);

export const watchLinks = pgTable("watch_links", {
  id: uuid("id").notNull().defaultRandom(),
  eventId: uuid("event_id").notNull().references(() => watchEvents.id, { onDelete: "cascade" }),
  kind: varchar("kind", { length: 20 }).notNull().$type<"tache" | "contact_rencontre" | "opportunite_crm">(),
  refId: uuid("ref_id").notNull(),
  label: varchar("label", { length: 300 }),
  createdAt: createdAt(),
}, (t) => [index("watch_links_event_idx").on(t.eventId)]);

export const watchRuns = pgTable("watch_runs", {
  id: id(),
  jobKey: varchar("job_key", { length: 60 }).notNull(),
  trigger: varchar("trigger", { length: 10 }).notNull().default("cron"),
  status: varchar("status", { length: 20 }).notNull(),
  message: text("message"),
  found: integer("found").notNull().default(0),
  added: integer("added").notNull().default(0),
  updated: integer("updated").notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

/* ───────────── Refonte : idées de l'équipe (100 % manuelles) ───────────── */
export const teamIdeas = pgTable("team_ideas", {
  id: id(),
  title: varchar("title", { length: 300 }).notNull(),
  description: text("description"),
  category: varchar("category", { length: 60 }),
  authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("team_ideas_created_idx").on(t.createdAt)]);

/* ───────────── Documents financiers à recevoir / intégrer ───────────── */
export const financeDocuments = pgTable("finance_documents", {
  id: id(),
  title: varchar("title", { length: 300 }).notNull(),
  kind: varchar("kind", { length: 30 }).notNull().default("facture"),
  status: varchar("status", { length: 12 }).$type<"a_recevoir" | "a_integrer" | "integree">().notNull().default("a_recevoir"),
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
  episodeId: uuid("episode_id").references(() => episodes.id, { onDelete: "set null" }),
  dueDate: date("due_date"),
  note: text("note"),
  automationKey: varchar("automation_key", { length: 120 }),
  addedBy: uuid("added_by").references(() => users.id, { onDelete: "set null" }),
  addedAt: timestamp("added_at", { withTimezone: true }),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("finance_documents_key_unique").on(t.automationKey).where(sql`${t.automationKey} is not null`)]);
