import { LEAGUE_CATALOG } from './leagueCatalog.js';

/**
 * How much interest a match has, for "most popular first" on the Live and
 * Scores pages (website and app). Two signals:
 *
 * - viewers: people on that match's page right now (presence.ts) — the
 *   strongest signal, so a match drawing a crowd rises whatever its league;
 * - the competition: the big five, the Champions League and the major
 *   national-team tournaments first, then other well-followed leagues, then
 *   every other catalog competition, then the rest of the feed.
 *
 * Higher is more popular. The number is only for ordering.
 */

const TOP = new Set([
  'uefa-champions-league', 'premier-league', 'la-liga', 'serie-a', 'bundesliga', 'ligue-1',
  'fifa-world-cup', 'uefa-euro', 'copa-america', 'fifa-club-world-cup', 'uefa-super-cup',
  'uefa-europa-league', 'uefa-nations-league', 'copa-libertadores',
]);

const HIGH = new Set([
  'uefa-conference-league', 'eredivisie', 'primeira-liga', 'super-lig', 'scottish-premiership',
  'belgian-pro-league', 'saudi-pro-league', 'mls', 'liga-mx', 'brasileirao-serie-a',
  'argentine-primera-division', 'copa-sudamericana', 'concacaf-champions-cup', 'concacaf-gold-cup',
  'afc-champions-league-elite', 'afc-asian-cup', 'caf-champions-league', 'africa-cup-of-nations',
]);

const CATALOG = new Set(LEAGUE_CATALOG.map((c) => c.id));

// Well-followed competitions the catalog does not list: second tiers and cups
// of the big countries.
const KNOWN_SECOND_TIER = /championship|league one|league two|national league|fa cup|efl|carabao|2\.? ?bundesliga|dfb|segunda|copa del rey|serie b|coppa italia|ligue 2|coupe de france|keuken|eerste divisie|liga 2|liga portugal 2|taca de portugal|j\.? ?league|k league/i;
// Vietnamese-translated names mark women's sides with "Nữ" / "phụ nữ".
const WOMEN_OR_YOUTH = /\bwom[ae]n|\(w\)|\bw\b|femen|ladies|\bu-?\d{2}\b|youth|reserve|(^|\s)(phụ )?nữ(?=\s|$)/i;

export function leagueWeight(league: { id: string; name: string }): number {
  if (TOP.has(league.id)) return 100;
  if (HIGH.has(league.id)) return 60;
  if (CATALOG.has(league.id)) return 30;
  if (KNOWN_SECOND_TIER.test(league.name)) return 25;
  return 0;
}

export function popularity(
  m: { league: { id: string; name: string }; homeTeam: { name: string }; awayTeam: { name: string } },
  viewers: number,
  streams: number,
): number {
  // The feed often files a women's or youth match under the senior league's
  // name ("Premier League: Aston Villa Nữ v Crystal Palace Nữ"), so the teams
  // are checked too; those matches get a fraction of the league's weight.
  const womenOrYouth = WOMEN_OR_YOUTH.test(`${m.homeTeam.name} ${m.awayTeam.name} ${m.league.name}`);
  const weight = leagueWeight(m.league);
  return (
    Math.min(viewers, 100) * 5 +
    (womenOrYouth ? Math.round(weight * 0.4) - 5 : weight) +
    (streams > 0 ? 5 : 0)
  );
}
