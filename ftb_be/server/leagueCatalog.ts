import { normalizeLeagueName } from './leagueLogos.js';

/**
 * The competitions GoalStream always lists on the Leagues page, grouped by
 * confederation — whether or not the feed has a fixture for them right now.
 *
 * The feed spells competitions many ways ("UEFA Nations League B", "CON NL",
 * "ENG Premier League"…), so each entry has a `match` pattern tested against
 * the feed's league name (lower-cased, accents removed). A fixture whose
 * league matches is filed under the catalog entry; anything else keeps its
 * feed name and is listed under "Other competitions".
 *
 * Order matters: the first match wins, so specific entries (women's, youth,
 * qualifiers, club world cup…) sit before the general one.
 *
 * Feed codes checked against real fixtures and deliberately NOT mapped:
 * CHL1 (Chilean lower division), JLC (J.League Cup), CHA D1 (China League
 * One), MEX WD1 (Liga MX Femenil).
 */

export type Region = 'UEFA' | 'CONMEBOL' | 'CONCACAF' | 'AFC' | 'CAF' | 'OFC' | 'FIFA';
export type LeagueGroup = 'Club competitions' | 'National teams' | 'Domestic leagues';

export interface CatalogLeague {
  id: string;
  name: string;
  code: string;
  region: Region;
  group: LeagueGroup;
  country: string;
  flag: string;
  /** flagcdn.com country code for the badge image (Windows has no emoji flags). */
  cc?: string;
  match: RegExp;
  /** Names that match `match` but are a different competition. */
  not?: RegExp;
}

const WOMEN = /wom[ae]n|femen|feminin|ladies/;
const YOUTH = /\bu-?\d{2}\b|under-?\d{2}|youth|junior/;
const QUALI = /qualif|\bwcq\b/;
const not = (...r: RegExp[]) => new RegExp(r.map((x) => x.source).join('|'));

const CLUB = 'Club competitions' as const;
const NATIONAL = 'National teams' as const;
const DOMESTIC = 'Domestic leagues' as const;

const EU = { region: 'UEFA' as const, country: 'Europe', flag: '🇪🇺', cc: 'eu' };
const SA = { region: 'CONMEBOL' as const, country: 'South America', flag: '🌎' };
const NA = { region: 'CONCACAF' as const, country: 'North America', flag: '🌎' };
const AS = { region: 'AFC' as const, country: 'Asia', flag: '🌏' };
const AF = { region: 'CAF' as const, country: 'Africa', flag: '🌍' };
const OC = { region: 'OFC' as const, country: 'Oceania', flag: '🌊' };
const WO = { region: 'FIFA' as const, country: 'World', flag: '🌐' };

export const LEAGUE_CATALOG: CatalogLeague[] = [
  // ── UEFA ──────────────────────────────────────────────────────────────────
  { ...EU, group: CLUB, id: 'uefa-womens-champions-league', name: "UEFA Women's Champions League", code: 'UWCL',
    match: /(uefa )?(wom[ae]n'?s? champions league|champions league wom[ae]n)|^uwcl\b/ },
  { ...EU, group: CLUB, id: 'uefa-youth-league', name: 'UEFA Youth League', code: 'UYL', match: /uefa youth league|^uyl\b/ },
  { ...EU, group: CLUB, id: 'uefa-super-cup', name: 'UEFA Super Cup', code: 'USC', match: /uefa super ?cup/ },
  { ...EU, group: CLUB, id: 'uefa-champions-league', name: 'UEFA Champions League', code: 'UCL',
    match: /^(uefa )?champions league\b|^ucl\b/, not: not(WOMEN, YOUTH) },
  { ...EU, group: CLUB, id: 'uefa-europa-league', name: 'UEFA Europa League', code: 'UEL', match: /^(uefa )?europa league\b|^uel\b/ },
  { ...EU, group: CLUB, id: 'uefa-conference-league', name: 'UEFA Conference League', code: 'UECL',
    match: /^(uefa )?(europa )?conference league\b|^uecl\b/ },
  { ...EU, group: NATIONAL, id: 'uefa-womens-euro', name: "UEFA Women's European Championship", code: 'WEURO',
    match: /wom[ae]n'?s? (euro|european championship)|(euro|european championship).*wom[ae]n|^weuro\b/, not: QUALI },
  { ...EU, group: NATIONAL, id: 'uefa-euro', name: 'UEFA European Championship (EURO)', code: 'EURO',
    match: /^uefa euro(pean championship)?( \d{4})?$|^euro( \d{4})?$|^european championship$/, not: not(WOMEN, YOUTH, QUALI) },
  { ...EU, group: NATIONAL, id: 'uefa-nations-league', name: 'UEFA Nations League', code: 'UNL',
    match: /^uefa nations league\b|^unl\b/, not: WOMEN },
  { region: 'UEFA', group: DOMESTIC, id: 'premier-league', name: 'Premier League', code: 'EPL', country: 'England', flag: '🏴󠁧󠁢󠁥󠁮󠁧󠁿', cc: 'gb-eng',
    match: /^(english |england |eng )?premier league$|^epl$/ },
  { region: 'UEFA', group: DOMESTIC, id: 'la-liga', name: 'La Liga', code: 'LAL', country: 'Spain', flag: '🇪🇸', cc: 'es',
    match: /^(spanish |spain |spa |esp )?la ?liga( ea sports)?$|^(spa|esp) primera( division)?$/ },
  { region: 'UEFA', group: DOMESTIC, id: 'serie-a', name: 'Serie A', code: 'SA', country: 'Italy', flag: '🇮🇹', cc: 'it',
    match: /^(italian |italy |ita )?serie a( tim| enilive)?$/ },
  { region: 'UEFA', group: DOMESTIC, id: 'bundesliga', name: 'Bundesliga', code: 'BUN', country: 'Germany', flag: '🇩🇪', cc: 'de',
    match: /^(german |germany |ger )?bundesliga$/ },
  { region: 'UEFA', group: DOMESTIC, id: 'ligue-1', name: 'Ligue 1', code: 'L1', country: 'France', flag: '🇫🇷', cc: 'fr',
    match: /^(french |france |fra )?ligue 1( mcdonald'?s| uber eats)?( france)?$/ },
  { region: 'UEFA', group: DOMESTIC, id: 'eredivisie', name: 'Eredivisie', code: 'ERE', country: 'Netherlands', flag: '🇳🇱', cc: 'nl',
    match: /^(dutch |netherlands |ned )?eredivisie$/ },
  { region: 'UEFA', group: DOMESTIC, id: 'primeira-liga', name: 'Primeira Liga', code: 'PPL', country: 'Portugal', flag: '🇵🇹', cc: 'pt',
    match: /^(portuguese |portugal |por )?primeira liga$|^liga portugal( betclic)?$/ },
  { region: 'UEFA', group: DOMESTIC, id: 'super-lig', name: 'Süper Lig', code: 'TSL', country: 'Turkey', flag: '🇹🇷', cc: 'tr',
    match: /^(turkish |turkey |tur )?(trendyol )?super lig$/ },
  { region: 'UEFA', group: DOMESTIC, id: 'scottish-premiership', name: 'Scottish Premiership', code: 'SPFL', country: 'Scotland', flag: '🏴󠁧󠁢󠁳󠁣󠁴󠁿', cc: 'gb-sct',
    match: /^(scottish|scotland|sco|spfl) premiership$|^scottish premier league$/ },
  { region: 'UEFA', group: DOMESTIC, id: 'belgian-pro-league', name: 'Belgian Pro League', code: 'BPL', country: 'Belgium', flag: '🇧🇪', cc: 'be',
    match: /^(belgian|belgium|bel) (jupiler )?pro league$|^jupiler pro league$|^(belgian|belgium) first division a$/ },

  // ── CONMEBOL ──────────────────────────────────────────────────────────────
  { ...SA, group: CLUB, id: 'copa-libertadores', name: 'Copa Libertadores', code: 'LIB', match: /copa libertadores|^libertadores$/, not: WOMEN },
  { ...SA, group: CLUB, id: 'copa-sudamericana', name: 'Copa Sudamericana', code: 'SUD', match: /^(conmebol )?copa sudamericana|^sudamericana$/ },
  { ...SA, group: CLUB, id: 'recopa-sudamericana', name: 'Recopa Sudamericana', code: 'REC', match: /recopa sudamericana/ },
  { ...SA, group: NATIONAL, id: 'copa-america', name: 'Copa América', code: 'CA', match: /^(conmebol )?copa america( \d{4})?$/, not: WOMEN },
  { region: 'CONMEBOL', group: DOMESTIC, id: 'brasileirao-serie-a', name: 'Brasileirão Série A', code: 'BSA', country: 'Brazil', flag: '🇧🇷', cc: 'br',
    match: /^brasileirao( serie a| betano)?$|^(bra|brazil|brazilian) (serie a|d1)$|^campeonato brasileiro( serie a)?$/ },
  // "ARG BL" in the feed carries top-flight clubs (Lanús, Gimnasia).
  { region: 'CONMEBOL', group: DOMESTIC, id: 'argentine-primera-division', name: 'Argentine Primera División', code: 'APD', country: 'Argentina', flag: '🇦🇷', cc: 'ar',
    match: /^(arg|argentina|argentine) (primera division|liga profesional|bl|d1|division 1)$|^liga profesional( argentina| de futbol)?$/ },
  { region: 'CONMEBOL', group: DOMESTIC, id: 'chilean-primera-division', name: 'Primera División', code: 'CPD', country: 'Chile', flag: '🇨🇱', cc: 'cl',
    match: /^(chl|chi|chile|chilean) (primera division|d1)$|^campeonato nacional( chile)?$/ },
  { region: 'CONMEBOL', group: DOMESTIC, id: 'categoria-primera-a', name: 'Categoría Primera A', code: 'CPA', country: 'Colombia', flag: '🇨🇴', cc: 'co',
    match: /categoria primera a|^liga betplay|^(colombian )?torneo betplay|^(col|colombia|colombian) (primera a|d1)$/ },
  { region: 'CONMEBOL', group: DOMESTIC, id: 'uruguayan-primera-division', name: 'Primera División', code: 'UPD', country: 'Uruguay', flag: '🇺🇾', cc: 'uy',
    match: /^(uru|uruguay|uruguayan) (primera division|d1)$|^campeonato uruguayo/ },

  // ── CONCACAF ──────────────────────────────────────────────────────────────
  { ...NA, group: CLUB, id: 'concacaf-champions-cup', name: 'CONCACAF Champions Cup', code: 'CCC', match: /concacaf champions (cup|league)/, not: WOMEN },
  { ...NA, group: NATIONAL, id: 'concacaf-gold-cup', name: 'CONCACAF Gold Cup', code: 'GC', match: /^(concacaf )?gold cup/, not: not(WOMEN, QUALI) },
  { ...NA, group: NATIONAL, id: 'concacaf-nations-league', name: 'CONCACAF Nations League', code: 'CNL', match: /^concacaf nations league\b|^con nl$/, not: WOMEN },
  { region: 'CONCACAF', group: DOMESTIC, id: 'mls', name: 'MLS', code: 'MLS', country: 'United States & Canada', flag: '🇺🇸', cc: 'us',
    match: /^(usa |us )?(mls|major league soccer)$/ },
  { region: 'CONCACAF', group: DOMESTIC, id: 'liga-mx', name: 'Liga MX', code: 'LMX', country: 'Mexico', flag: '🇲🇽', cc: 'mx',
    match: /^(mex |mexico |mexican )?liga mx( apertura| clausura)?$|^(mex|mexico) d1$/, not: WOMEN },
  { region: 'CONCACAF', group: DOMESTIC, id: 'costa-rican-primera-division', name: 'Costa Rican Primera División', code: 'CRPD', country: 'Costa Rica', flag: '🇨🇷', cc: 'cr',
    match: /^(cr|crc|costa rica|costa rican) (primera division|d1)$|^liga promerica/ },

  // ── AFC ───────────────────────────────────────────────────────────────────
  { ...AS, group: CLUB, id: 'afc-champions-league-elite', name: 'AFC Champions League Elite', code: 'ACLE', match: /afc champions league elite|^acle?$|^acl elite$/ },
  { ...AS, group: CLUB, id: 'afc-champions-league-two', name: 'AFC Champions League Two', code: 'ACL2', match: /afc champions league (two|2)\b|^acl ?2$/ },
  { ...AS, group: NATIONAL, id: 'afc-asian-cup-qualifiers', name: 'AFC Asian Cup Qualifiers', code: 'ACQ', match: /asian cup.*qualif/, not: WOMEN },
  { ...AS, group: NATIONAL, id: 'afc-asian-cup', name: 'AFC Asian Cup', code: 'AAC', match: /^(afc )?asian cup( \d{4})?$/, not: not(WOMEN, YOUTH, QUALI) },
  { region: 'AFC', group: DOMESTIC, id: 'saudi-pro-league', name: 'Saudi Pro League', code: 'SPL', country: 'Saudi Arabia', flag: '🇸🇦', cc: 'sa',
    match: /^(saudi|ksa|sau) (pro league|professional league|premier league|d1)$|^roshn saudi league$/ },
  { region: 'AFC', group: DOMESTIC, id: 'j1-league', name: 'J1 League', code: 'J1', country: 'Japan', flag: '🇯🇵', cc: 'jp',
    match: /^(jpn |japan |japanese )?(j1|j1 league|j\.? ?league 1|meiji yasuda j1 league)$|^jpn d1$/ },
  { region: 'AFC', group: DOMESTIC, id: 'k-league-1', name: 'K League 1', code: 'K1', country: 'South Korea', flag: '🇰🇷', cc: 'kr',
    match: /^(kor |korea |south korea |korean )?k ?league 1$|^kor d1$/ },
  { region: 'AFC', group: DOMESTIC, id: 'uae-pro-league', name: 'UAE Pro League', code: 'UAE', country: 'United Arab Emirates', flag: '🇦🇪', cc: 'ae',
    match: /^(uae|u\.a\.e\.) (pro league|d1|arabian gulf league)$|^adnoc pro league$/ },
  { region: 'AFC', group: DOMESTIC, id: 'qatar-stars-league', name: 'Qatar Stars League', code: 'QSL', country: 'Qatar', flag: '🇶🇦', cc: 'qa',
    match: /^(qatar|qat|qatari) (stars league|qsl|d1)$|^qsl$/ },
  { region: 'AFC', group: DOMESTIC, id: 'chinese-super-league', name: 'Chinese Super League', code: 'CSL', country: 'China', flag: '🇨🇳', cc: 'cn',
    match: /^(chinese|china|chn) super league$|^csl$/ },
  { region: 'AFC', group: DOMESTIC, id: 'indian-super-league', name: 'Indian Super League', code: 'ISL', country: 'India', flag: '🇮🇳', cc: 'in',
    match: /^(indian|india|ind) super league$/ },
  { region: 'AFC', group: DOMESTIC, id: 'malaysia-super-league', name: 'Malaysia Super League', code: 'MSL', country: 'Malaysia', flag: '🇲🇾', cc: 'my',
    match: /^(malaysia|malaysian|mys|mas) super league$/ },
  { region: 'AFC', group: DOMESTIC, id: 'thai-league-1', name: 'Thai League 1', code: 'TL1', country: 'Thailand', flag: '🇹🇭', cc: 'th',
    match: /^(thai|thailand|tha) (league 1|premier league|d1)$/ },
  { region: 'AFC', group: DOMESTIC, id: 'a-league-men', name: 'A-League Men', code: 'ALM', country: 'Australia', flag: '🇦🇺', cc: 'au',
    match: /^(aus |australia |australian )?(isuzu ute )?a-? ?league( men)?$/, not: WOMEN },

  // ── CAF ───────────────────────────────────────────────────────────────────
  { ...AF, group: CLUB, id: 'caf-champions-league', name: 'CAF Champions League', code: 'CAFCL', match: /caf champions league/, not: WOMEN },
  { ...AF, group: CLUB, id: 'caf-confederation-cup', name: 'CAF Confederation Cup', code: 'CAFCC', match: /caf confederations? cup/ },
  { ...AF, group: CLUB, id: 'caf-super-cup', name: 'CAF Super Cup', code: 'CAFSC', match: /caf super ?cup/ },
  { ...AF, group: NATIONAL, id: 'africa-cup-of-nations', name: 'Africa Cup of Nations (AFCON)', code: 'AFCON',
    match: /^(caf )?(africa(n)? cup of nations|afcon)( \d{4})?$/, not: not(WOMEN, QUALI) },
  { ...AF, group: NATIONAL, id: 'african-nations-championship', name: 'African Nations Championship (CHAN)', code: 'CHAN',
    match: /african nations championship|^(caf )?chan( \d{4})?$/, not: QUALI },
  { region: 'CAF', group: DOMESTIC, id: 'egyptian-premier-league', name: 'Egyptian Premier League', code: 'EPL-EG', country: 'Egypt', flag: '🇪🇬', cc: 'eg',
    match: /^(egyptian|egypt|egy) (premier league|d1)$/ },
  { region: 'CAF', group: DOMESTIC, id: 'botola-pro', name: 'Botola Pro', code: 'BOT', country: 'Morocco', flag: '🇲🇦', cc: 'ma',
    match: /^(the |mar |morocco |moroccan )?botola( pro)?( inwi)?$|^(mar|morocco) d1$/ },
  { region: 'CAF', group: DOMESTIC, id: 'south-african-premiership', name: 'South African Premiership', code: 'PSL', country: 'South Africa', flag: '🇿🇦', cc: 'za',
    match: /^(south african|south africa|rsa|zaf) (premiership|premier (division|soccer league)|psl|d1)$|^(betway|dstv) premiership$/ },
  { region: 'CAF', group: DOMESTIC, id: 'algerian-ligue-1', name: 'Algerian Ligue 1', code: 'ALG1', country: 'Algeria', flag: '🇩🇿', cc: 'dz',
    match: /^(algerian|algeria|alg|dza) (ligue( professionnelle)? 1|d1)$/ },

  // ── OFC ───────────────────────────────────────────────────────────────────
  { ...OC, group: CLUB, id: 'ofc-champions-league', name: 'OFC Champions League', code: 'OFCCL', match: /ofc champions league/ },
  { ...OC, group: NATIONAL, id: 'ofc-nations-cup', name: 'OFC Nations Cup', code: 'OFCNC', match: /ofc nations cup/, not: WOMEN },
  { region: 'OFC', group: DOMESTIC, id: 'new-zealand-national-league', name: 'New Zealand National League', code: 'NZNL', country: 'New Zealand', flag: '🇳🇿', cc: 'nz',
    match: /^(new zealand|nz|nzl) national league$|^national league.*new zealand/ },

  // ── FIFA ──────────────────────────────────────────────────────────────────
  { ...WO, group: CLUB, id: 'fifa-club-world-cup', name: 'FIFA Club World Cup', code: 'CWC', match: /club world cup/ },
  { ...WO, group: NATIONAL, id: 'fifa-futsal-world-cup', name: 'FIFA Futsal World Cup', code: 'FWC', match: /futsal world cup/ },
  { ...WO, group: NATIONAL, id: 'fifa-womens-world-cup', name: "FIFA Women's World Cup", code: 'WWC',
    match: /wom[ae]n'?s? world cup|world cup wom[ae]n/, not: not(QUALI, YOUTH) },
  { ...WO, group: NATIONAL, id: 'fifa-u20-world-cup', name: 'FIFA U-20 World Cup', code: 'U20WC', match: /u-?20 world cup|world cup u-?20/, not: WOMEN },
  { ...WO, group: NATIONAL, id: 'fifa-u17-world-cup', name: 'FIFA U-17 World Cup', code: 'U17WC', match: /u-?17 world cup|world cup u-?17/, not: WOMEN },
  { ...WO, group: NATIONAL, id: 'fifa-world-cup', name: 'FIFA World Cup', code: 'WC', match: /^(fifa )?world cup( \d{4})?$/ },
];

const normalize = normalizeLeagueName;

/** The catalog entry a feed league name belongs to, if any. */
export function catalogLeagueFor(feedName: string): CatalogLeague | undefined {
  const n = normalize(feedName);
  return LEAGUE_CATALOG.find((l) => l.match.test(n) && !l.not?.test(n));
}
