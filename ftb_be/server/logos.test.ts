import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTeamName, domesticLeagueFor, isPlaceholderLogo, vietnameseLeagueName } from './leagueLogos.js';
import { pickTeam, teamNameKey } from './teamLogos.js';
import { describeLeague } from './rapidApi.js';

// `npm test` — league names and logos, crest matching; no network.

test('Vietnamese league names become English, by division', () => {
  assert.equal(vietnameseLeagueName('Giải bóng đá Serie B Italia'), 'Italy Serie B');
  assert.equal(vietnameseLeagueName('Giải Ngoại hạng Thổ Nhĩ Kỳ'), 'Turkey Super Lig');
  assert.equal(vietnameseLeagueName('Giải vô địch quốc gia Ba Lan'), 'Poland Ekstraklasa');
  assert.equal(vietnameseLeagueName('Giải hạng nhất Ba Lan'), 'Poland I Liga');
  assert.equal(vietnameseLeagueName('Giải bóng đá Hạng nhất Bolivia'), 'Bolivia Division Profesional');
  assert.equal(vietnameseLeagueName('Giải bóng đá Hạng nhì Argentina'), 'Argentina Primera Nacional');
  assert.equal(vietnameseLeagueName('Giải bóng đá Hạng ba Đức'), 'Germany 3. Liga');
  // Not certain which league it is: translated, not guessed.
  assert.equal(vietnameseLeagueName('Giải Bóng đá Hạng Nhì Bồ Đào Nha'), 'Portugal Second Division');
  assert.equal(vietnameseLeagueName('Giải Bóng đá Vô địch Quốc gia Thổ Nhĩ Kỳ'), 'Turkey National League');
  assert.equal(vietnameseLeagueName('Spanish La Liga'), 'Spanish La Liga');
});

test('leagues get one English name, their logo, or their flag', () => {
  const vi = describeLeague('Giải vô địch quốc gia Bỉ');
  assert.equal(vi.id, 'belgian-pro-league');
  assert.match(vi.logo, /api-sports\.io\/football\/leagues\/144\.png$/);
  const dom = describeLeague('PKO Bank Polski EKSTRAKLASA');
  assert.equal(dom.name, 'Ekstraklasa');
  assert.equal(dom.country, 'Poland');
  assert.equal(describeLeague('Ligue 1 France').id, 'ligue-1');
  assert.equal(describeLeague('Saudi Premier League').id, 'saudi-pro-league');
  // No logo of its own: the flag, and the right country.
  const mau = describeLeague('Mauritania Ligue 1');
  assert.equal(mau.country, 'Mauritania');
  assert.equal(mau.logo, '');
  assert.match(mau.flagLogo, /flagcdn\.com\/w160\/mr\.png$/);
  assert.equal(domesticLeagueFor('Super League'), undefined);  // Greek only with the country
});

test('team names: Vietnamese and state suffixes cleaned; lookup keys ignore noise', () => {
  assert.equal(cleanTeamName('thành phố Manchester'), 'Manchester City');
  assert.equal(cleanTeamName('Grêmio - RS'), 'Grêmio');
  assert.equal(cleanTeamName('Paris Saint-Germain'), 'Paris Saint-Germain');
  assert.equal(teamNameKey('Hellas Verona F.C.'), 'hellas verona');
  assert.equal(teamNameKey('Dep. Riestra'), 'deportivo riestra');
  assert.ok(isPlaceholderLogo('https://cdn.1xapi.com/images/teams/nologoo.png'));
  assert.ok(isPlaceholderLogo(''));
  assert.ok(!isPlaceholderLogo('https://cdn.1xapi.com/images/teams/liverpool-d177b4.webp'));
});

test('a looked-up crest must be the same club in the same country', () => {
  const aris = [{ strTeam: 'Aris', strCountry: 'Greece', strSport: 'Soccer', strBadge: 'https://x/aris.png' }];
  assert.equal(pickTeam(aris, 'Aris', 'Cyprus'), null);
  assert.equal(pickTeam(aris, 'Aris', 'Greece'), 'https://x/aris.png/small');
  const women = [{ strTeam: 'Midtjylland Women', strTeamAlternate: 'Midtjylland', strCountry: 'Denmark', strSport: 'Soccer', strBadge: 'https://x/w.png' }];
  assert.equal(pickTeam(women, 'Midtjylland', 'Denmark'), null);
  const cph = [{ strTeam: 'FC Copenhagen', strCountry: 'Denmark', strSport: 'Soccer', strBadge: 'https://x/c.png' }];
  assert.equal(pickTeam(cph, 'FC Copenhagen', 'Denmark'), 'https://x/c.png/small');
});
