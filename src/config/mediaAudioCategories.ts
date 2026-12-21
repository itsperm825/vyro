import type { LicenseStatus } from "../types/editor";

export const STOCK_VIDEO_CATEGORIES = [
  "Trending / Featured",
  "Seasonal",
  "Green Screen",
  "Background",
  "Intro & End",
  "Transitions",
  "Scenery",
  "Atmosphere",
  "Life",
  "Business",
  "Technology",
  "Nature",
  "Urban",
  "Abstract",
] as const;

export const DEFAULT_MUSIC_CATEGORIES = [
  "Vlog",
  "Marketing",
  "Cute",
  "Dreamy",
  "Travel",
  "Beauty",
  "Fitness",
  "Party",
  "Phonk",
  "Hip-Hop",
  "Reggaeton",
  "EDM",
  "Disco",
  "Asian Music",
  "Peace",
  "Afrobeats",
  "Birthday",
  "Funk",
  "Sorrow",
  "Epic",
  "Classical",
  "Piano",
  "Jazz",
  "Romantic",
  "Rock",
  "Healing",
] as const;

export const DEFAULT_SFX_CATEGORIES = [
  "Trending / Featured",
  "ASMR",
  "Swooshes",
  "Variety Show",
  "Vlog",
  "Comedy",
  "Gaming",
  "Machines",
  "Ding",
  "Cartoon",
  "Cheers",
  "Funny",
  "Tense",
  "City",
  "Ambience",
  "Stings",
] as const;

export const LICENSE_STATUS_LABEL: Record<LicenseStatus, string> = {
  verified: "License Verified",
  unknown: "Unknown License",
  potential_match: "Potential Copyright Match",
  not_checked: "Not Checked",
};

/**
 * Enforces honest license reporting: an asset can only be marked "verified"
 * when both a license name and a source reference are provided.
 */
export function resolveLicenseStatus(
  requested: LicenseStatus,
  licenseName?: string,
  source?: string
): LicenseStatus {
  if (requested === "verified") {
    const hasLicense = Boolean(licenseName?.trim());
    const hasSource = Boolean(source?.trim());
    if (!hasLicense || !hasSource) {
      return "unknown";
    }
  }
  return requested;
}
