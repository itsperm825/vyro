import vyroLogoMark from "../assets/vyro-logo-mark.png";

/**
 * Centralized VYRO brand identity.
 * Uses the official user-provided VYRO logo asset.
 */
export const BRAND = {
  name: "VYRO",
  tagline: "Create Without Limits.",
  version: "0.2.0-alpha.1",
  phaseLabel: "Phase 1D — Preview & Playback Engine",
  offlineStatusLabel: "100% Local & Offline",
  logoAssetPath: vyroLogoMark,
  logoPlaceholderNotice: "",
  trademarkNotice:
    "Trademark and domain availability for VYRO have not been legally verified.",
} as const;
