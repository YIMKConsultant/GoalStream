/**
 * Every ad slot the clients know about, and the banner size each one takes.
 * The same ids are used by the website (components/AdSlot.tsx) and the app
 * (lib/shared/widgets/ad_slot.dart). No imports, so the settings store can
 * validate against it without a cycle.
 *
 * Every placement has exactly one format, so a banner fits every slot an ad
 * is booked into. A larger image in the same shape (e.g. 640×100 for a
 * 320×50 banner) is accepted and shown crisp on high-density screens.
 */

export const FORMATS = {
  banner:      { label: 'Banner',      width: 320, height: 50 },
  leaderboard: { label: 'Leaderboard', width: 728, height: 90 },
  rectangle:   { label: 'Rectangle',   width: 300, height: 250 },
  popup:       { label: 'Pop-up',      width: 320, height: 480 },
} as const;
export type Format = keyof typeof FORMATS;

export const PLACEMENTS = {
  page_banner:        { format: 'banner',      label: 'Every page — banner',                      where: 'web: top of every public page · app: above the bottom bar on every screen' },
  live_match:         { format: 'banner',      label: 'Live matches — inside every live match card', where: 'web, app: Live page and "Live now" on home' },
  home_top:           { format: 'banner',      label: 'Home — under the featured match',          where: 'web, app' },
  home_mid:           { format: 'rectangle',   label: 'Home — between sections',                  where: 'web, app' },
  match_above_player: { format: 'leaderboard', label: 'Match — between the scoreboard and Watch', where: 'web, screens 768px+ wide' },
  match_below_player: { format: 'rectangle',   label: 'Match — below the player / Watch section', where: 'web, app' },
  list_inline:        { format: 'banner',      label: 'Fixture lists — every 8 rows',             where: 'app: leagues, live, upcoming' },
  sidebar:            { format: 'rectangle',   label: 'Desktop sidebar',                          where: 'web (wide screens only)' },
  site_footer:        { format: 'leaderboard', label: 'Every public page — above the footer',     where: 'web, screens 768px+ wide' },
  popup:              { format: 'popup',       label: 'Pop-up — over the page, now and then',     where: 'web, app: at most once every few minutes (Settings), never over a playing video' },
} as const satisfies Record<string, { format: Format; label: string; where: string }>;

export type Placement = keyof typeof PLACEMENTS;
export const PLACEMENT_IDS = Object.keys(PLACEMENTS) as Placement[];
export const isPlacement = (p: unknown): p is Placement => typeof p === 'string' && Object.hasOwn(PLACEMENTS, p);
export const formatOf = (p: Placement): Format => PLACEMENTS[p].format;

/** The catalog as the admin console and the clients receive it. */
export const placementCatalog = () => PLACEMENT_IDS.map((id) => {
  const f = FORMATS[formatOf(id)];
  return { id, label: PLACEMENTS[id].label, where: PLACEMENTS[id].where, format: formatOf(id), width: f.width, height: f.height };
});
