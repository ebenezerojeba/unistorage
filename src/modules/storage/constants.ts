export const STORAGE_CATEGORIES = [
  "bags_suitcases",
  "boxes_cartons",
  "furniture",
  "household",
  "electronics",
  "documents",
  "student_belongings",
  "mixed",
] as const;
export type StorageCategory = (typeof STORAGE_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<StorageCategory, string> = {
  bags_suitcases: "Bags & suitcases",
  boxes_cartons: "Boxes & cartons",
  furniture: "Furniture",
  household: "Household items",
  electronics: "Electronics & appliances",
  documents: "Documents & files",
  student_belongings: "Student belongings",
  mixed: "Mixed belongings",
};
export const PRICING_MODELS = ["item", "space"] as const;
export type PricingModel = (typeof PRICING_MODELS)[number];
export const SPACE_TYPES = ["shared", "private"] as const;
export const LISTING_STATUSES = ["draft", "pending_review", "approved", "rejected", "suspended", "archived"] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];
export const DURATION_UNITS = ["daily", "weekly", "monthly"] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];
export const DURATION_LABELS: Record<DurationUnit, { unit: string; plural: string; per: string }> = {
  daily: { unit: "day", plural: "days", per: "/day" },
  weekly: { unit: "week", plural: "weeks", per: "/week" },
  monthly: { unit: "month", plural: "months", per: "/month" },
};
export const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const SECURITY_FEATURES = ["CCTV", "24/7 security guard", "Gated compound", "Fire extinguishers", "Alarm system", "Climate controlled", "Pest control", "Insured"];
export const NIGERIAN_STATES = [
  "Abia", "Adamawa", "Akwa Ibom", "Anambra", "Bauchi", "Bayelsa", "Benue", "Borno", "Cross River", "Delta", "Ebonyi", "Edo", "Ekiti", "Enugu",
  "FCT", "Gombe", "Imo", "Jigawa", "Kaduna", "Kano", "Katsina", "Kebbi", "Kogi", "Kwara", "Lagos", "Nasarawa", "Niger", "Ogun", "Ondo", "Osun",
  "Oyo", "Plateau", "Rivers", "Sokoto", "Taraba", "Yobe", "Zamfara",
];
