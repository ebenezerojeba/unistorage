/** AI enums, safe to import from client components. */
export const AI_FEATURES = ["storage_assistant", "item_recognition", "provider_assistant", "listing_description", "admin_insights"] as const;
export type AiFeature = (typeof AI_FEATURES)[number];

export const AI_FEATURE_LABELS: Record<AiFeature, string> = {
  storage_assistant: "Storage assistant",
  item_recognition: "Item recognition",
  provider_assistant: "Provider assistant",
  listing_description: "Listing descriptions",
  admin_insights: "Admin insights",
};

export const AI_OUTCOMES = ["ok", "invalid_output", "refused", "error"] as const;
export type AiOutcome = (typeof AI_OUTCOMES)[number];

/** Limits on what a client may send to a chat endpoint. */
export const MAX_CHAT_MESSAGES = 16;
export const MAX_CHAT_MESSAGE_CHARS = 1500;
export const MAX_RECOGNITION_PHOTOS = 3;
