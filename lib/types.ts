export type Role = "admin" | "creator";

export type Asset = {
  id: string;
  kind: "image" | "video";
  origin: "original" | "ai";
  title: string;
  description: string;
  category: string | null;
  tags: string[];
  collection: string | null;
  favourite: boolean;
  high_performing: boolean;
  storage_path: string;
  thumb_path: string | null;
  frame_paths: string[];
  mime: string | null;
  size_bytes: number | null;
  duration_s: number | null;
  width: number | null;
  height: number | null;
  source_asset_ids: string[];
  concept_id: string | null;
  job_id: string | null;
  created_at: string;
};

export type GenModel = {
  id: string;
  name: string;
  endpoint: string;
  kind: "reference" | "image" | "text";
  durations: number[];
  aspect_ratios: string[];
  supports_negative: boolean;
  price_per_second: number | null;
  price_per_generation: number | null;
  extra: Record<string, unknown>;
  active: boolean;
  notes: string;
  sort: number;
};

export type Concept = {
  id: string;
  batch_id: string | null;
  status: "draft" | "approved" | "rejected";
  mode: string;
  title: string;
  rationale: string;
  pillar: string;
  visual: string;
  hook: string;
  shots: string;
  camera: string;
  lighting: string;
  environment: string;
  on_screen_text: string;
  caption: string;
  audio: string;
  prompt: string;
  negative_prompt: string;
  duration_s: number | null;
  aspect_ratio: string | null;
  product_visibility: string | null;
  model_id: string | null;
  reference_ids: string[];
  version: number;
  created_at: string;
};

export type JobStatus = "queued" | "processing" | "completed" | "failed" | "cancelled" | "nsfw";

export type Job = {
  id: string;
  concept_id: string;
  model_id: string | null;
  status: JobStatus;
  hf_request_id: string | null;
  est_cost: number | null;
  confirmed_cost: number | null;
  error: string | null;
  output_asset_id: string | null;
  expires_at: string | null;
  submitted_at: string;
  completed_at: string | null;
};

export type Reel = {
  id: string;
  asset_id: string;
  concept_id: string | null;
  job_id: string | null;
  status: "pending" | "approved" | "rejected";
  caption: string;
  hook: string;
  checks: Record<string, boolean>;
  reject_reasons: string[];
  reject_note: string;
  post_type: "trial" | "regular";
  publish_status: "not_published" | "scheduled" | "published";
  publish_date: string | null;
  suggested_audio: string;
  instagram_url: string;
  ai_label: boolean;
  created_at: string;
};

export type PerfWindow = "24h" | "72h" | "7d";
export type Performance = {
  id: string;
  reel_id: string;
  period: PerfWindow;
  views: number | null;
  reach: number | null;
  avg_watch_s: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
  follows: number | null;
};

export type Brand = {
  description: string;
  direction: string;
  audience: string;
  tone: string;
  pillars: string[];
  colours: string[];
  fragrances: string;
  restrictions: string;
  ai_rules: { text: string; on: boolean }[];
  logo_paths: string[];
  monthly_budget: number | null;
  batch_limit: number | null;
  currency: string;
};

export const CATEGORIES = [
  "Lifestyle", "Product", "Architecture", "Interiors", "Evening rituals",
  "Morning rituals", "Fragrance", "Fashion", "Travel", "Campaigns",
] as const;

export const MODES = [
  { id: "similar", label: "Similar content", help: "New videos inspired by the look, composition and story of the selected content, without copying it." },
  { id: "environment", label: "Environment variations", help: "The same idea reimagined in a new setting: luxury apartment, boutique hotel, European villa, architectural interior." },
  { id: "original", label: "Original concepts", help: "Entirely new lifestyle content built from the brand profile alone." },
  { id: "experimental", label: "Experimental Trial Reels", help: "Test new hooks, visual styles, storytelling and audience interests while staying on-brand." },
  { id: "high", label: "High-performing variations", help: "New takes on content that already performed well, using its results." },
] as const;
export type ModeId = (typeof MODES)[number]["id"];

export const REJECT_REASONS = [
  "Inconsistent brand identity", "Obvious AI appearance", "Distorted product",
  "Poor composition", "Unnatural movement", "Insufficient quality",
] as const;

export const REVIEW_CHECKS = [
  "A SOVA candle is shown and looks right",
  "No distorted hands, faces or text",
  "Quality matches a SOVA original",
  "Follows the AI usage rules",
] as const;
