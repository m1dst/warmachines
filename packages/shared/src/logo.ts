/**
 * Club logo (setting `club.logo`) and address checks (`club.url`, `pskreporter.contact`): radio-kit's
 * `branding` module since kit v0.2.0, which moved them here from this file so both sites share one
 * copy (constitution VI). The owner accepted the kit's wording for two refusals on 2026-12-08: an
 * SVG gets its own message, and an oversized logo is reported in bytes rather than KB. Raster
 * formats only (no SVG), so the stored image can never carry script.
 */
export {
  CLUB_LOGO_MAX_BYTES,
  CLUB_LOGO_TYPES,
  checkLogoBytes,
  isValidClubUrl,
  isValidContactEmail,
  logoDataUri,
  parseLogoDataUri,
  sniffImageType,
  type ClubLogoType,
  type LogoCheck,
} from '@sdarc/radio-kit/branding';
