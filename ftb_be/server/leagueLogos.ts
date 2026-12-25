/**
 * League logos and names the feed gets wrong.
 *
 * The feed's own league logos are mostly a "no logo" placeholder
 * (…/nologoo.png) or on a host that refuses every request, so competitions
 * GoalStream knows get a real logo from here instead:
 *
 * - every catalog competition (leagueCatalog.ts) — CATALOG_LOGOS;
 * - the common domestic leagues outside the catalog — DOMESTIC_LEAGUES, which
 *   also gives them one English name however the feed spells them.
 *
 * Logos are API-Sports' public league images (media.api-sports.io, about
 * 150–250px with transparency) or, for FIFA tournaments, Wikimedia Commons.
 * Each was checked by eye against its competition; where the only image
 * available was the wrong competition, just the national federation's crest,
 * or shared by two competitions (Botola Pro and Botola Pro 2), there is no
 * logo and the country flag is shown instead.
 *
 * Part of the feed names leagues in Vietnamese ("Giải bóng đá Serie B
 * Italia"); vietnameseLeagueName() turns those into English first.
 */

const api = (id: number) => `https://media.api-sports.io/football/leagues/${id}.png`;
const FIFA_LOGO = 'https://upload.wikimedia.org/wikipedia/commons/thumb/a/aa/FIFA_logo_without_slogan.svg/500px-FIFA_logo_without_slogan.svg.png';

/** Catalog id → logo. A catalog competition missing here shows its flag or region icon. */
export const CATALOG_LOGOS: Record<string, string> = {
  'uefa-womens-champions-league': api(525),
  'uefa-youth-league': api(14),
  'uefa-super-cup': api(531),
  'uefa-champions-league': api(2),
  'uefa-europa-league': api(3),
  'uefa-conference-league': api(848),
  'uefa-womens-euro': api(743),
  'uefa-euro': api(4),
  'uefa-nations-league': api(5),
  'premier-league': api(39),
  'la-liga': api(140),
  'serie-a': api(135),
  'bundesliga': api(78),
  'ligue-1': api(61),
  'eredivisie': api(88),
  'primeira-liga': api(94),
  'super-lig': api(203),
  'scottish-premiership': api(179),
  'belgian-pro-league': api(144),
  'copa-libertadores': api(13),
  'copa-sudamericana': api(11),
  'recopa-sudamericana': api(541),
  'copa-america': api(9),
  'brasileirao-serie-a': api(71),
  'argentine-primera-division': api(128),
  'chilean-primera-division': api(265),
  'categoria-primera-a': api(239),
  'uruguayan-primera-division': api(268),
  'concacaf-champions-cup': api(16),
  'concacaf-gold-cup': api(22),
  'concacaf-nations-league': api(536),
  'mls': api(253),
  'liga-mx': api(262),
  'costa-rican-primera-division': api(162),
  'afc-champions-league-elite': api(17),
  'afc-asian-cup-qualifiers': api(35),
  'afc-asian-cup': api(7),
  'saudi-pro-league': api(307),
  'j1-league': api(98),
  'k-league-1': api(292),
  'uae-pro-league': api(301),
  'qatar-stars-league': api(305),
  'chinese-super-league': api(169),
  'indian-super-league': api(323),
  'malaysia-super-league': api(278),
  'thai-league-1': api(296),
  'a-league-men': api(188),
  'caf-champions-league': api(12),
  'caf-confederation-cup': api(20),
  'caf-super-cup': api(533),
  'africa-cup-of-nations': api(6),
  'african-nations-championship': api(19),
  'egyptian-premier-league': api(233),
  'south-african-premiership': api(288),
  'algerian-ligue-1': api(186),
  'ofc-champions-league': api(27),
  'ofc-nations-cup': api(806),
  'fifa-club-world-cup': 'https://upload.wikimedia.org/wikipedia/commons/thumb/4/4e/FIFA_Club_World_Cup_logo.svg/500px-FIFA_Club_World_Cup_logo.svg.png',
  'fifa-futsal-world-cup': FIFA_LOGO,
  'fifa-womens-world-cup': FIFA_LOGO,
  'fifa-u20-world-cup': FIFA_LOGO,
  'fifa-u17-world-cup': FIFA_LOGO,
  'fifa-world-cup': FIFA_LOGO,
};

export interface DomesticLeague {
  name: string;
  code: string;
  country: string;
  flag: string;
  cc: string;
  logo?: string;
  match: RegExp;
}

const C = {
  ITA: { country: 'Italy', flag: '🇮🇹', cc: 'it' },
  ESP: { country: 'Spain', flag: '🇪🇸', cc: 'es' },
  GER: { country: 'Germany', flag: '🇩🇪', cc: 'de' },
  FRA: { country: 'France', flag: '🇫🇷', cc: 'fr' },
  ENG: { country: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cc: 'gb-eng' },
  NED: { country: 'Netherlands', flag: '🇳🇱', cc: 'nl' },
  POR: { country: 'Portugal', flag: '🇵🇹', cc: 'pt' },
  TUR: { country: 'Turkey', flag: '🇹🇷', cc: 'tr' },
  GRE: { country: 'Greece', flag: '🇬🇷', cc: 'gr' },
  BEL: { country: 'Belgium', flag: '🇧🇪', cc: 'be' },
  DEN: { country: 'Denmark', flag: '🇩🇰', cc: 'dk' },
  NOR: { country: 'Norway', flag: '🇳🇴', cc: 'no' },
  SWE: { country: 'Sweden', flag: '🇸🇪', cc: 'se' },
  SUI: { country: 'Switzerland', flag: '🇨🇭', cc: 'ch' },
  AUT: { country: 'Austria', flag: '🇦🇹', cc: 'at' },
  SCO: { country: 'Scotland', flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', cc: 'gb-sct' },
  POL: { country: 'Poland', flag: '🇵🇱', cc: 'pl' },
  CZE: { country: 'Czechia', flag: '🇨🇿', cc: 'cz' },
  SVK: { country: 'Slovakia', flag: '🇸🇰', cc: 'sk' },
  HUN: { country: 'Hungary', flag: '🇭🇺', cc: 'hu' },
  CRO: { country: 'Croatia', flag: '🇭🇷', cc: 'hr' },
  SRB: { country: 'Serbia', flag: '🇷🇸', cc: 'rs' },
  ROU: { country: 'Romania', flag: '🇷🇴', cc: 'ro' },
  BUL: { country: 'Bulgaria', flag: '🇧🇬', cc: 'bg' },
  UKR: { country: 'Ukraine', flag: '🇺🇦', cc: 'ua' },
  RUS: { country: 'Russia', flag: '🇷🇺', cc: 'ru' },
  CYP: { country: 'Cyprus', flag: '🇨🇾', cc: 'cy' },
  ISR: { country: 'Israel', flag: '🇮🇱', cc: 'il' },
  SVN: { country: 'Slovenia', flag: '🇸🇮', cc: 'si' },
  GEO: { country: 'Georgia', flag: '🇬🇪', cc: 'ge' },
  ISL: { country: 'Iceland', flag: '🇮🇸', cc: 'is' },
  BRA: { country: 'Brazil', flag: '🇧🇷', cc: 'br' },
  ARG: { country: 'Argentina', flag: '🇦🇷', cc: 'ar' },
  PER: { country: 'Peru', flag: '🇵🇪', cc: 'pe' },
  ECU: { country: 'Ecuador', flag: '🇪🇨', cc: 'ec' },
  BOL: { country: 'Bolivia', flag: '🇧🇴', cc: 'bo' },
  PAR: { country: 'Paraguay', flag: '🇵🇾', cc: 'py' },
  VEN: { country: 'Venezuela', flag: '🇻🇪', cc: 've' },
  URU: { country: 'Uruguay', flag: '🇺🇾', cc: 'uy' },
  CHI: { country: 'Chile', flag: '🇨🇱', cc: 'cl' },
  COL: { country: 'Colombia', flag: '🇨🇴', cc: 'co' },
  CRC: { country: 'Costa Rica', flag: '🇨🇷', cc: 'cr' },
  MEX: { country: 'Mexico', flag: '🇲🇽', cc: 'mx' },
  USA: { country: 'United States', flag: '🇺🇸', cc: 'us' },
  SLV: { country: 'El Salvador', flag: '🇸🇻', cc: 'sv' },
  MAR: { country: 'Morocco', flag: '🇲🇦', cc: 'ma' },
  KUW: { country: 'Kuwait', flag: '🇰🇼', cc: 'kw' },
  JAM: { country: 'Jamaica', flag: '🇯🇲', cc: 'jm' },
};

/**
 * Domestic leagues outside the catalog, matched against the feed's league name
 * (lower-cased, accents removed — see normalizeLeagueName). First match wins.
 */
export const DOMESTIC_LEAGUES: DomesticLeague[] = [
  { ...C.ITA, name: 'Serie B', code: 'SB', logo: api(136), match: /^(italian |italy |ita )?serie b( bkt)?$/ },
  { ...C.ITA, name: 'Serie C', code: 'SC', logo: api(138), match: /^(italian |italy |ita )?serie c\b/ },
  { ...C.ESP, name: 'Segunda División', code: 'LL2', logo: api(141), match: /^(spanish |spain |esp )?(segunda division|la ?liga 2|laliga hypermotion)$/ },
  { ...C.ESP, name: 'Primera Federación', code: 'RFEF1', logo: api(435), match: /primera (division )?rfef|primera federacion/ },
  { ...C.ESP, name: 'Segunda Federación', code: 'RFEF2', logo: api(875), match: /segunda (division )?rfef|segunda federacion/ },
  { ...C.ESP, name: 'Tercera Federación', code: 'RFEF3', match: /tercera (division )?rfef|tercera federacion/ },
  { ...C.GER, name: '2. Bundesliga', code: 'BL2', logo: api(79), match: /^(german |germany |ger )?2\.? ?bundesliga$/ },
  { ...C.GER, name: '3. Liga', code: '3L', logo: api(80), match: /^(german |germany |ger )?3\.? ?liga$/ },
  { ...C.FRA, name: 'Ligue 2', code: 'L2', logo: api(62), match: /^(french |france |fra )?ligue 2( bkt)?( france)?$/ },
  { ...C.ENG, name: 'Championship', code: 'ELC', logo: api(40), match: /^(english |england |eng )?(efl |sky bet )?championship$|english football league championship/ },
  { ...C.ENG, name: 'League One', code: 'EL1', logo: api(41), match: /^(english |england |eng )?(efl |sky bet )?league one$/ },
  { ...C.ENG, name: 'League Two', code: 'EL2', logo: api(42), match: /^(english |england |eng )?(efl |sky bet )?league two$/ },
  { ...C.NED, name: 'Eerste Divisie', code: 'ED', logo: api(89), match: /eerste divisie|keuken kampioen/ },
  { ...C.POR, name: 'Liga Portugal 2', code: 'LP2', logo: api(95), match: /liga portugal 2|^(portuguese |portugal )?segunda liga$/ },
  { ...C.TUR, name: '1. Lig', code: 'TL1', logo: api(204), match: /^(turkey |turkish |tur )?(tff |trendyol )?(1\.? ?lig|lig 1)$/ },
  { ...C.GRE, name: 'Super League Greece', code: 'GSL', logo: api(197), match: /^(greek|greece) super ?league( 1| greece)?$/ },
  { ...C.BEL, name: 'Challenger Pro League', code: 'BCPL', logo: api(145), match: /challenger pro league/ },
  { ...C.DEN, name: 'Superliga', code: 'DSL', logo: api(119), match: /^(danish|denmark) super ?liga(en)?$/ },
  { ...C.NOR, name: 'Eliteserien', code: 'ELI', logo: api(103), match: /eliteserien/ },
  { ...C.NOR, name: 'OBOS-ligaen', code: 'NO1', logo: api(104), match: /^(norwegian |norway )?(obos-?ligaen|1\.? ?divisjon)$/ },
  { ...C.SWE, name: 'Allsvenskan', code: 'ALL', logo: api(113), match: /allsvenskan/ },
  { ...C.SWE, name: 'Superettan', code: 'SUP', logo: api(114), match: /superettan/ },
  { ...C.SUI, name: 'Swiss Super League', code: 'SSL', logo: api(207), match: /^(swiss|switzerland) super league$/ },
  { ...C.AUT, name: 'Austrian Bundesliga', code: 'ABL', logo: api(218), match: /^(austrian|austria) bundesliga$/ },
  { ...C.SCO, name: 'Scottish Championship', code: 'SCH', logo: api(180), match: /^(scottish|scotland) championship$/ },
  { ...C.POL, name: 'Ekstraklasa', code: 'EKS', logo: api(106), match: /ekstraklasa/ },
  { ...C.POL, name: 'I Liga', code: 'PL1', logo: api(107), match: /^(poland|polish) (liga 1|i liga|1\.? ?liga)$/ },
  { ...C.POL, name: 'II Liga', code: 'PL2', match: /^(poland|polish) (liga 2|ii liga|2\.? ?liga)$/ },
  { ...C.CZE, name: 'Czech First League', code: 'CZ1', logo: api(345), match: /^(czech )?(chance liga|fortuna liga|first league)$/ },
  { ...C.SVK, name: 'Slovak Niké liga', code: 'SK1', logo: api(332), match: /^(slovak|slovakia) (super liga|nike liga|first league)$|^nike liga$/ },
  { ...C.HUN, name: 'NB I', code: 'NB1', logo: api(271), match: /^(hungary |hungarian )?(fizz liga|nb i|otp ?bank liga)$/ },
  { ...C.CRO, name: 'HNL', code: 'HNL', logo: api(210), match: /^(croatia |croatian )?(supersport )?(hnl|prva hnl)$/ },
  { ...C.SRB, name: 'Serbian SuperLiga', code: 'SRB', logo: api(286), match: /^(serbian|serbia) (mozzart bet )?super ?liga$|^mozzart bet super ?liga$/ },
  { ...C.ROU, name: 'Romanian SuperLiga', code: 'ROU', logo: api(283), match: /^(romanian|romania) (super ?liga|liga i)$/ },
  { ...C.BUL, name: 'Bulgarian First League', code: 'BUL', logo: api(172), match: /^(bulgaria|bulgarian) (first league|parva liga)$/ },
  { ...C.UKR, name: 'Ukrainian Premier League', code: 'UPL', logo: api(333), match: /^(ukraine|ukrainian) premier league$/ },
  { ...C.RUS, name: 'Russian Premier League', code: 'RPL', logo: api(235), match: /^(russia|russian) premier league$/ },
  { ...C.CYP, name: 'Cypriot First Division', code: 'CY1', match: /^(cyprus|cypriot) (league|first division)$/ },
  { ...C.ISR, name: 'Israeli Premier League', code: 'ISR', match: /^(israel|israeli) premier league$/ },
  { ...C.SVN, name: 'PrvaLiga', code: 'SVN', logo: api(373), match: /^(slovenia|slovenian) prva ?liga$/ },
  { ...C.GEO, name: 'Erovnuli Liga', code: 'GEO', logo: api(327), match: /erovnuli liga/ },
  { ...C.ISL, name: 'Besta deild', code: 'ISL', match: /^(iceland|icelandic) (besta deild|urvalsdeild)$/ },
  { ...C.BRA, name: 'Brasileirão Série B', code: 'BSB', logo: api(72), match: /^(bra|brazil|brazilian) serie b$/ },
  { ...C.BRA, name: 'Brasileirão Série C', code: 'BSC', logo: api(75), match: /^(bra|brazil|brazilian) serie c$/ },
  { ...C.ARG, name: 'Primera Nacional', code: 'APN', logo: api(129), match: /^(arg |argentina |argentine )?primera (b )?nacional$/ },
  { ...C.PER, name: 'Liga 1', code: 'PE1', logo: api(281), match: /^(peru|peruvian) liga 1$/ },
  { ...C.PER, name: 'Liga 2', code: 'PE2', logo: api(282), match: /^(peru|peruvian) liga 2$/ },
  { ...C.ECU, name: 'LigaPro Serie A', code: 'ECU', logo: api(242), match: /^ligapro( serie a)?$|^(ecuador|ecuadorian) (serie a|ligapro)$/ },
  { ...C.BOL, name: 'División Profesional', code: 'BOL', logo: api(344), match: /^(bolivia|bolivian) division profesional$/ },
  { ...C.PAR, name: 'Primera División', code: 'PAR', logo: api(250), match: /^(paraguay|paraguayan) primera division$/ },
  { ...C.VEN, name: 'Liga FUTVE', code: 'VEN', logo: api(299), match: /^(venezuela|venezuelan) primera division$|^liga futve$/ },
  { ...C.URU, name: 'Segunda División', code: 'UY2', logo: api(269), match: /^(uruguay|uruguayan) segunda (league|division)$/ },
  { ...C.CHI, name: 'Primera B', code: 'CH2', logo: api(266), match: /^(chi |chile |chilean )?(liga de ascenso|primera b)$/ },
  { ...C.COL, name: 'Copa Colombia', code: 'COP', logo: api(241), match: /copa betplay|^copa colombia$/ },
  { ...C.CRC, name: 'Liga de Ascenso', code: 'CR2', logo: api(163), match: /^costa rica (2\.? ?liga|liga de ascenso)$/ },
  { ...C.MEX, name: 'Liga de Expansión MX', code: 'LEX', logo: api(263), match: /liga de expansion/ },
  { ...C.USA, name: 'USL Championship', code: 'USLC', logo: api(255), match: /^usl championship$/ },
  { ...C.USA, name: 'USL League One', code: 'USL1', logo: api(489), match: /^usl league one$/ },
  { ...C.SLV, name: 'Primera División', code: 'SLV', logo: api(370), match: /^el salvador primera division$/ },
  { ...C.MAR, name: 'Botola Pro 2', code: 'BOT2', match: /^(morocco |moroccan )?botola (pro )?2$/ },
  { ...C.KUW, name: 'Kuwait Premier League', code: 'KUW', match: /^(kuwait|kuwaiti) premier league$/ },
  { ...C.JAM, name: 'Jamaica Premier League', code: 'JPL', logo: api(322), match: /^jamaica(n)? premier league$/ },
];

/** Lower-case, accents (and the Vietnamese đ) removed, curly apostrophes straightened. */
export function normalizeLeagueName(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd')
    .replace(/[’‘`]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim();
}

export function domesticLeagueFor(name: string): DomesticLeague | undefined {
  const n = normalizeLeagueName(name);
  return DOMESTIC_LEAGUES.find((l) => l.match.test(n));
}

// ── Vietnamese league names ───────────────────────────────────────────────

// Country names as the feed writes them, accents removed. Longer names first
// where one contains another ("bo dao nha" before "bi" would not matter, but
// "a rap xe ut" must not lose to nothing shorter).
const VI_COUNTRIES: [RegExp, string][] = [
  [/\bitalia\b/, 'Italy'], [/\bbo dao nha\b/, 'Portugal'], [/\btho nhi ky\b/, 'Turkey'], [/\bhy lap\b/, 'Greece'],
  [/\bbi\b/, 'Belgium'], [/\bna uy\b/, 'Norway'], [/\bduc\b/, 'Germany'], [/\bba lan\b/, 'Poland'],
  [/\btay ban nha\b/, 'Spain'], [/\bphap\b/, 'France'], [/\bha lan\b/, 'Netherlands'], [/\bthuy si\b/, 'Switzerland'],
  [/\bdan mach\b/, 'Denmark'], [/\bthuy dien\b/, 'Sweden'], [/\bnga\b/, 'Russia'], [/\bukraina\b/, 'Ukraine'],
  [/\bsec\b/, 'Czech'], [/\bnhat ban\b/, 'Japan'], [/\bhan quoc\b/, 'South Korea'], [/\btrung quoc\b/, 'China'],
  [/\ba rap xe ut\b/, 'Saudi'], [/\bai cap\b/, 'Egypt'], [/\bma ?roc\b/, 'Morocco'], [/\bsip\b/, 'Cyprus'],
  [/\bphan lan\b/, 'Finland'], [/\banh\b/, 'England'], [/\bao\b/, 'Austria'], [/\buc\b/, 'Australia'], [/\bmy\b/, 'USA'],
  [/\b(croatia|slovakia|ecuador|bulgaria|argentina|bolivia|iceland|paraguay|peru|scotland|hungary|romania|serbia|brazil|mexico|chile|colombia|uruguay|venezuela|israel|slovenia|ireland)\b/, ''],
];

// A top flight's own name, so "vô địch quốc gia Ba Lan" becomes "Poland Ekstraklasa".
const VI_TOP: Record<string, string> = {
  Portugal: 'Primeira Liga', Croatia: 'HNL', Slovakia: 'Nike Liga', Greece: 'Super League', Belgium: 'Pro League',
  Ecuador: 'LigaPro', Bulgaria: 'First League', Norway: 'Eliteserien', Argentina: 'Primera Division', Poland: 'Ekstraklasa',
  Iceland: 'Besta deild', Peru: 'Liga 1', Spain: 'La Liga', England: 'Premier League', Germany: 'Bundesliga',
  France: 'Ligue 1', Netherlands: 'Eredivisie', Italy: 'Serie A', Denmark: 'Superliga', Sweden: 'Allsvenskan',
  Paraguay: 'Primera Division', Bolivia: 'Division Profesional', Romania: 'Super Liga', Serbia: 'Super Liga',
};

// Divisions whose name in a given country is known. "Hạng nhất" (first
// division) is the top flight in Bolivia and Paraguay but the second tier in
// Poland; "hạng nhì" in Argentina is the Primera Nacional.
const VI_DIVISION: Record<string, Record<string, string>> = {
  first: { Poland: 'I Liga', Bolivia: 'Division Profesional', Paraguay: 'Primera Division' },
  second: { Argentina: 'Primera Nacional' },
  third: { Germany: '3. Liga' },
};

/**
 * "Giải bóng đá Serie B Italia" → "Italy Serie B". Anything not written in
 * Vietnamese comes back unchanged. A division whose English name is not
 * certain is translated literally ("Portugal Second Division") rather than
 * guessed. Turkey's "vô địch quốc gia" league holds lower-division clubs
 * (the Süper Lig is "ngoại hạng"), so it is not called the top flight.
 */
export function vietnameseLeagueName(name: string): string {
  const n = normalizeLeagueName(name);
  if (!/^giai\b|\b(vo dich|hang (nhat|nhi|hai|ba)|ngoai hang)\b/.test(n)) return name;
  let country = '';
  for (const [re, en] of VI_COUNTRIES) {
    const m = n.match(re);
    if (m) { country = en || m[1].replace(/^\w/, (c) => c.toUpperCase()); break; }
  }
  const serie = n.match(/\bserie ([abc])\b/);
  let division: string;
  if (serie) division = `Serie ${serie[1].toUpperCase()}`;
  else if (/\bngoai hang\b/.test(n)) division = country === 'Turkey' ? 'Super Lig' : VI_TOP[country] ?? 'Premier League';
  else if (/\bhang nhat\b/.test(n)) division = VI_DIVISION.first[country] ?? 'First Division';
  else if (/\bhang (nhi|hai)\b/.test(n)) division = VI_DIVISION.second[country] ?? 'Second Division';
  else if (/\bhang ba\b/.test(n)) division = VI_DIVISION.third[country] ?? 'Third Division';
  else if (country === 'Turkey') division = 'National League';
  else division = VI_TOP[country] ?? 'Top Division';
  return country ? `${country} ${division}` : division;
}

/** "thành phố Manchester" → "Manchester City"; "Grêmio - RS" → "Grêmio" (Brazilian state suffix). */
export function cleanTeamName(name: string): string {
  const city = name.match(/^th[àa]nh ph[ốo]\s+(.+)$/i);
  if (city) return `${city[1]} City`;
  return name.replace(/\s+-\s+[A-Z]{2}$/, '');
}

/** The feed's stand-in for a missing logo. */
export const isPlaceholderLogo = (url: string | undefined) => !url || /\/nologo+\.(png|webp|svg|jpe?g)$/i.test(url);
