export const PROVIDER_TYPES = ["individual", "business"] as const;
export type ProviderType = (typeof PROVIDER_TYPES)[number];
export const PROVIDER_STATUSES = ["draft", "pending", "approved", "rejected", "suspended"] as const;
export type ProviderStatus = (typeof PROVIDER_STATUSES)[number];
export const DOCUMENT_KINDS = ["government_id", "cac_certificate", "utility_bill", "proof_of_address", "other"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_LABELS: Record<DocumentKind, string> = {
  government_id: "Government-issued ID (NIN slip, passport, driver's licence)",
  cac_certificate: "CAC certificate",
  utility_bill: "Utility bill",
  proof_of_address: "Proof of address / tenancy",
  other: "Other supporting document",
};
/** Documents required before a provider can submit for verification. */
export function requiredDocuments(type: ProviderType): DocumentKind[] {
  return type === "business" ? ["government_id", "cac_certificate", "proof_of_address"] : ["government_id", "proof_of_address"];
}
