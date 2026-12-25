import React from 'react';
import { Link, NavLink, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Mail } from 'lucide-react';
import { useAuth } from '../context/AuthContext.js';
import DeleteAccount from '../components/DeleteAccount.js';
import { usePageSeo, type StaticPage } from '../lib/seo.js';
import { LEGAL, LEGAL_LINKS } from '../lib/legal.js';

/**
 * The policy pages: About, Contact, Privacy, Terms, Cookies, Copyright,
 * Disclaimer and Delete account. One chunk for all of them.
 *
 * Written as short points. They state what the law and the app stores ask
 * for (what is collected, why, who receives it, how long, your rights) and
 * deliberately leave out implementation details that only help an attacker:
 * storage key names, hashing methods, server and vendor host names, admin
 * security measures, stream routing. The facts mirror the code — change them
 * together (ftb_be/database/schema.sql, server/db/stats.ts purge(),
 * RETENTION_DAYS, scripts/backup.mjs).
 */

const Email = ({ to }: { to: string }) => (
  <a href={`mailto:${to}`} className="text-brand-300 underline underline-offset-2 hover:no-underline break-words">{to}</a>
);

const A = ({ to, children }: { to: string; children: React.ReactNode }) => (
  <Link to={to} className="text-brand-300 underline underline-offset-2 hover:no-underline">{children}</Link>
);

function LegalLayout({ path, title, summary, children }: { path: StaticPage; title: string; summary: React.ReactNode[]; children: React.ReactNode }) {
  usePageSeo(path);
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10 lg:grid lg:grid-cols-[1fr_220px] lg:gap-10">
      <article className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-300">GoalStream</p>
        <h1 className="text-3xl sm:text-4xl font-extrabold mt-1">{title}</h1>
        <p className="text-sm text-white/55 mt-2">Last updated {LEGAL.effective}</p>
        <div className="mt-5 rounded-xl border border-brand-400/25 bg-brand-400/6 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-wider text-brand-300 mb-1.5">In short</p>
          <List items={summary} />
        </div>
        <div className="mt-7 space-y-7">{children}</div>
      </article>
      <nav aria-label="Policies" className="hidden lg:block">
        <div className="sticky top-6 card hover:border-white/5 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-white/50 mb-2">Policies</p>
          <ul className="space-y-1 text-sm">
            {LEGAL_LINKS.map(([to, label]) => (
              <li key={to}>
                <NavLink to={to} className={({ isActive }) => `block rounded-lg px-2.5 py-1.5 ${isActive ? 'bg-brand-400/12 text-brand-200 font-semibold' : 'text-white/65 hover:text-white'}`}>
                  {label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      </nav>
    </div>
  );
}

/** A heading and its points. */
function Section({ id, title, items, children }: { id?: string; title: string; items?: React.ReactNode[]; children?: React.ReactNode }) {
  return (
    <section id={id} className="scroll-mt-20">
      <h2 className="text-xl font-bold mb-2.5">{title}</h2>
      <div className="space-y-3 text-[15px] leading-relaxed text-white/75">
        {items && <List items={items} />}
        {children}
      </div>
    </section>
  );
}

function List({ items }: { items: React.ReactNode[] }) {
  return <ul className="list-disc pl-5 space-y-1.5 marker:text-brand-300 text-[15px] leading-relaxed text-white/75">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
}

/** "Label: point" — a bold lead-in for a list item. */
const P = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <><b className="text-white/90">{label}:</b> {children}</>
);

const operator = () => (
  <>
    {LEGAL.operator}{LEGAL.companyNumber && <>, company number {LEGAL.companyNumber}</>}{LEGAL.address && <>, {LEGAL.address}</>}
  </>
);

// ── About ───────────────────────────────────────────────────────────────────

export function About() {
  return (
    <LegalLayout path="/about" title="About GoalStream" summary={[
      'A free football companion: live scores, fixtures, results, highlights and news.',
      'On the web at goalstream.pro and in the GoalStream Android app.',
      'Independent — not affiliated with any league, club or broadcaster.',
    ]}>
      <Section title="What you can do" items={[
        'Follow live matches with the score and match minute, updated as they change.',
        'See upcoming fixtures in your own time zone, grouped by day and competition.',
        'Browse competitions and teams.',
        'Star your favourite matches; with a free account they sync between the website and the app.',
        'Watch official highlight videos and read headlines from established football outlets, each credited to its source.',
      ]} />
      <Section title="Where it works" items={[
        'Available worldwide, in English (UK).',
        'Kickoff times are shown in the time zone of your device.',
        'Some videos are limited by their owners to certain countries; they only appear where they are allowed to play.',
      ]} />
      <Section title="Where the information comes from" items={[
        'Scores and fixtures: licensed sports-data providers.',
        'News: the public feeds of established football outlets, always credited and linked.',
        'Highlights: the official channels of competitions and broadcasters.',
        <>Full details: <A to="/disclaimer">Disclaimer</A>.</>,
      ]} />
      <Section title="Who runs it" items={[
        <>Operated by {operator()}.</>,
        <>To reach us, see <A to="/contact">Contact</A>.</>,
      ]} />
    </LegalLayout>
  );
}

// ── Contact ─────────────────────────────────────────────────────────────────

export function Contact() {
  const { user } = useAuth();
  const rows: [string, string, string][] = [
    ['Help with the website or app, your account, or a problem', LEGAL.supportEmail, `We reply within ${LEGAL.supportReplyDays} working days.`],
    ['Privacy questions and requests about your data', LEGAL.privacyEmail, `We reply within ${LEGAL.privacyReplyDays} days.`],
    ['Copyright and takedown notices', LEGAL.copyrightEmail, `We act on valid notices within ${LEGAL.takedownHours} hours.`],
  ];
  return (
    <LegalLayout path="/contact" title="Contact us" summary={[
      'We read every message.',
      'Pick the address that fits, so it reaches the right person quickly.',
      'Never send us your password — we will never ask for it.',
    ]}>
      <div className="grid gap-3">
        {rows.map(([what, email, when]) => (
          <div key={email} className="card hover:border-white/5 p-4 flex items-start gap-3">
            <span className="w-9 h-9 rounded-lg bg-brand-400/12 ring-1 ring-brand-400/25 flex items-center justify-center text-brand-300 shrink-0"><Mail size={17} /></span>
            <ul className="min-w-0 space-y-0.5 text-[15px]">
              <li className="font-semibold">{what}</li>
              <li><Email to={email} /></li>
              <li className="text-xs text-white/55">{when}</li>
            </ul>
          </div>
        ))}
      </div>
      <Section title="If you have an account" items={[
        user
          ? <>Use <A to="/profile#support">Help &amp; support</A> on your profile — your messages and our replies stay together.</>
          : <>Sign in and use <b>Help &amp; support</b> on your profile (in the app: Me → Help &amp; support) to keep the whole conversation in one place.</>,
        'You get an email when we reply.',
      ]} />
      <Section title="Operator" items={[<>{operator()}.</>]} />
    </LegalLayout>
  );
}

// ── Privacy ─────────────────────────────────────────────────────────────────

export function Privacy() {
  return (
    <LegalLayout path="/privacy" title="Privacy Policy" summary={[
      'We collect only what is needed to run GoalStream and keep it safe.',
      'We do not sell your data, and we use no advertising or analytics trackers from other companies.',
      'You can delete your account yourself at any time.',
      'This policy covers the website (goalstream.pro) and the Android app.',
    ]}>
      <Section id="controller" title="1. Who is responsible" items={[
        <>The controller of your personal data is {operator()} ("GoalStream", "we").</>,
        <>For anything about your data, email <Email to={LEGAL.privacyEmail} />.</>,
        'This policy is written to meet the UK GDPR, the EU GDPR and Malaysia\'s Personal Data Protection Act 2010.',
      ]} />

      <Section id="collect" title="2. What we collect">
        <p className="font-semibold text-white/90">From everyone, with or without an account</p>
        <List items={[
          <P label="Connection details">your IP address and the type of browser or app, sent with every request.</P>,
          <P label="Approximate country">worked out from your IP address — never your precise location.</P>,
          <P label="Viewing activity">which match streams you open and for how long.</P>,
          <P label="Advertising counts">how often our own ads are shown or clicked, as totals only.</P>,
          <P label="Error reports">anonymous reports when the app or website crashes — they contain no name, email, account or device identifier.</P>,
        ]} />
        <p className="font-semibold text-white/90 pt-1">Only if you create an account</p>
        <List items={[
          <P label="Account details">username, email address and password. The password is stored in a scrambled (hashed) form that cannot be turned back into the password.</P>,
          <P label="Favourites">the matches you star, so they sync between the website and the app.</P>,
          <P label="Signed-in devices">device type, approximate country and when you signed in and were last active, so you can see and sign out your devices.</P>,
          <P label="Security history">sign-ins, sign-outs, failed attempts and account changes.</P>,
          <P label="Support messages">what you send us through Help & support, and our replies.</P>,
        ]} />
        <p className="font-semibold text-white/90 pt-1">What we never collect</p>
        <List items={[
          'Your precise (GPS) location, contacts, photos, microphone or camera.',
          'Payment details.',
          'Your phone\'s advertising ID.',
        ]} />
      </Section>

      <Section id="why" title="3. Why we use it (and the legal basis)" items={[
        <P label="Running your account and syncing favourites">to provide the service you signed up for (contract).</P>,
        <P label="Keeping accounts and the service safe">preventing abuse and protecting accounts (legitimate interests).</P>,
        <P label="The daily viewing allowance">fair use of a free service (legitimate interests).</P>,
        <P label="Showing only videos allowed in your country">respecting content owners' territory rules (legitimate interests).</P>,
        <P label="Answering support requests">to help you (contract / legitimate interests).</P>,
        <P label="Account emails">sign-up and sign-in codes, password and email changes, deletion confirmation (contract).</P>,
        <P label="Fixing crashes and bugs">keeping the service working (legitimate interests).</P>,
        <P label="Legal obligations">answering lawful requests where the law requires it.</P>,
        'We do not send marketing emails. If that ever changes, it will be only with your separate opt-in and a one-click unsubscribe.',
      ]} />

      <Section id="processors" title="4. Who else receives it" items={[
        <P label="Our hosting and email providers">store the data and send account emails on our behalf, under contract.</P>,
        <P label="A geolocation service">receives your IP address only, to tell us your approximate country.</P>,
        <P label="YouTube (Google)">only when you press play on a highlight; YouTube's own privacy policy then applies.</P>,
        <P label="Stream and image providers">your device connects to them directly when you play a stream or load a team badge or news picture, so they see your IP address.</P>,
        'Our sports-data provider receives no personal data.',
        'We never sell personal data, and we share it with authorities only when the law requires it.',
      ]} />

      <Section id="transfers" title="5. International transfers" items={[
        'Some providers are outside the UK, the EU or Malaysia.',
        'Where a country has no adequacy decision, we rely on the provider\'s standard contractual clauses (or the UK addendum).',
        'Some transfers are needed to give you what you asked for — for example, playing a video you chose.',
      ]} />

      <Section id="retention" title="6. How long we keep it" items={[
        <P label="Account, favourites and support messages">until you delete your account.</P>,
        <P label="Signed-in devices">until you sign out, or after 30 days without use.</P>,
        <P label="Security and viewing history">90 days, then deleted automatically.</P>,
        <P label="Error reports">30 days, then deleted automatically.</P>,
        <P label="Backups">overwritten within 14 days.</P>,
        <P label="Daily totals">(such as visitors per day) kept, but they contain no personal data.</P>,
      ]} />

      <Section id="rights" title="7. Your rights" items={[
        'Get a copy of your data, or have it sent to you in a portable format.',
        'Correct data that is wrong.',
        <>Delete your account — do it yourself on the <A to="/delete-account">Delete account</A> page.</>,
        'Restrict or object to how we use your data.',
        <>For anything else, email <Email to={LEGAL.privacyEmail} /> from the address on your account. We reply within {LEGAL.privacyReplyDays} days.</>,
        'You can complain to a data-protection authority: the ICO in the UK (ico.org.uk), your national authority in the EU, or the Personal Data Protection Commissioner in Malaysia (pdp.gov.my). We would appreciate the chance to help first.',
      ]} />

      <Section id="children" title="8. Children" items={[
        'GoalStream is a general-audience sports service and is not directed at children.',
        'You must be 16 or older to create an account.',
        <>If you believe a child under 16 has given us personal data, email <Email to={LEGAL.privacyEmail} /> and we will delete it.</>,
      ]} />

      <Section id="security" title="9. Security" items={[
        'All connections to GoalStream are encrypted (HTTPS).',
        'Passwords are never stored in readable form.',
        'Sign-in details on your phone are kept in its secure storage.',
        'Backups are encrypted, and access to our systems is limited to the people who run them.',
        'If a breach puts your data at risk, we tell the regulator within 72 hours where the law requires it, and tell you without undue delay.',
      ]} />

      <Section id="changes" title="10. Changes to this policy" items={[
        'When this policy changes, the date at the top changes.',
        'If a change affects how your data is used, we tell you by email or in the app before it takes effect.',
      ]} />
    </LegalLayout>
  );
}

// ── Terms ───────────────────────────────────────────────────────────────────

export function Terms() {
  const law = String(import.meta.env.VITE_LEGAL_GOVERNING_LAW || 'Malaysia');
  return (
    <LegalLayout path="/terms" title="Terms of Use" summary={[
      'These terms apply to the GoalStream website and Android app.',
      'By using GoalStream, or creating an account, you agree to them.',
      <>Please read them with the <A to="/privacy">Privacy Policy</A>.</>,
    ]}>
      <Section title="1. The service" items={[
        <>GoalStream is operated by {operator()}.</>,
        'It shows football scores, fixtures, results, news headlines and highlight videos, free of charge.',
        'Features may change, and parts of the service may sometimes be unavailable — for example during maintenance.',
      ]} />
      <Section title="2. Your account" items={[
        'You must be 16 or older and use a real email address you control.',
        'Keep your password to yourself; you are responsible for activity on your account.',
        'Tell us straight away if you think someone else has used your account.',
        'You can delete your account at any time: on your profile, in the app (Me → Delete account) or at goalstream.pro/delete-account.',
        'We may suspend or close an account that breaks these terms, and will tell you why first where we can.',
      ]} />
      <Section title="3. Acceptable use — please don't" items={[
        'Copy, scrape or resell our data or pages, or use automated tools to load GoalStream faster than a person would.',
        'Try to get around the daily viewing allowance, usage limits or any security measure.',
        'Attack, overload, probe or reverse-engineer the service, except where the law expressly allows it.',
        'Send abusive, unlawful or infringing content through Help & support.',
        'Use GoalStream in a way that breaks the law where you are, including laws on broadcast rights.',
      ]} />
      <Section title="4. Third-party content" items={[
        'News headlines, highlight videos, team names and badges, and video streams belong to their owners and come from third parties.',
        'Highlights play in their owners\' official players.',
        'GoalStream does not create, own or control third-party content; its availability, quality and accuracy are up to those third parties.',
        <>Rights holders: see <A to="/copyright">Copyright &amp; takedown</A> — we act on valid notices within {LEGAL.takedownHours} hours.</>,
      ]} />
      <Section title="5. Accuracy" items={[
        'Scores and kickoff times come from data providers and can be late or wrong.',
        'Do not rely on GoalStream where a mistake would cost you — for example, betting.',
        'GoalStream does not offer or promote betting.',
      ]} />
      <Section title="6. Advertising" items={[
        'GoalStream may show its own advertisements.',
        'Sponsored content is always labelled.',
        'Ads never use information about you from other websites or apps.',
      ]} />
      <Section title="7. Our rights" items={[
        'The GoalStream name, logo, design and software belong to the operator.',
        'You are welcome to share links to GoalStream pages.',
      ]} />
      <Section title="8. Liability" items={[
        'GoalStream is provided "as is", free of charge.',
        'As far as the law allows, we are not liable for indirect or consequential loss, or for loss caused by third-party content, outages or inaccurate data.',
        'Nothing in these terms limits liability that cannot be limited by law, or your statutory rights as a consumer.',
      ]} />
      <Section title="9. Changes and governing law" items={[
        'We may update these terms; the date at the top shows the current version.',
        'We will tell you about important changes in advance.',
        `These terms are governed by the laws of ${law}, without removing the protection of the mandatory consumer laws where you live.`,
      ]} />
      <Section title="10. Contact" items={[<>Questions about these terms: <Email to={LEGAL.supportEmail} />.</>]} />
    </LegalLayout>
  );
}

// ── Cookies ─────────────────────────────────────────────────────────────────

export function Cookies() {
  return (
    <LegalLayout path="/cookies" title="Cookie Policy" summary={[
      'GoalStream sets no cookies.',
      'It keeps a few small items in your browser, all needed for the site to work or to remember a choice you made.',
      'Nothing is used for advertising or tracking, so there is no cookie banner.',
    ]}>
      <Section title="What GoalStream stores in your browser" items={[
        <P label="Sign-in">keeps you signed in. Only present if you sign in; removed when you sign out, and expires after 30 days without use.</P>,
        <P label="Your account name">so the page shows you as signed in straight away. Removed when you sign out.</P>,
        <P label="Favourites">the matches you starred. Kept until you remove them or clear site data.</P>,
        <P label="Ad frequency">when our pop-up ad was last shown, and which one, so it does not appear too often. Kept until you clear site data.</P>,
        <P label="App banner choice">that you closed the "Get the app" strip. Kept for 30 days.</P>,
        <P label="Offline copy">a copy of the site's files so pages open fast and an offline page can show. Scores are never kept in it. Replaced with each new version of the site.</P>,
      ]} />
      <Section title="Third parties" items={[
        'Highlight videos play in YouTube\'s privacy-enhanced player, loaded only when you press play.',
        'Once a video plays, YouTube may store its own items in your browser — see Google\'s privacy policy.',
        'No other third-party cookies, analytics or advertising trackers are used.',
      ]} />
      <Section title="Removing them" items={[
        'Signing out removes the sign-in items.',
        'You can remove everything at any time in your browser settings (Site settings → goalstream.pro → Clear data).',
        'The site keeps working; you will simply be signed out and lose favourites saved without an account.',
      ]} />
    </LegalLayout>
  );
}

// ── Copyright ───────────────────────────────────────────────────────────────

export function Copyright() {
  return (
    <LegalLayout path="/copyright" title="Copyright & takedown notices" summary={[
      'We respect the rights of leagues, clubs, broadcasters, publishers and photographers.',
      <>If something on GoalStream infringes your rights, email <Email to={LEGAL.copyrightEmail} />.</>,
      `We act on valid notices within ${LEGAL.takedownHours} hours.`,
    ]}>
      <Section title="What to include in your notice" items={[
        'Your name, organisation and contact details — and, if you act for someone else, on whose behalf.',
        'The work or rights concerned (for example, the competition and territory of a broadcast licence).',
        'The exact GoalStream address(es) where the material appears (for example goalstream.pro/match/…), or a description of it in the app.',
        'A statement that you believe in good faith the use is not authorised by the owner, its agent or the law.',
        'A statement that the information is accurate and, under penalty of perjury, that you are the owner or authorised to act for the owner.',
        'Your physical or electronic signature.',
      ]} />
      <Section title="What happens next" items={[
        'We confirm we have received your notice within one working day.',
        `We remove or switch off the material on the website and in the app within ${LEGAL.takedownHours} hours of a valid notice — usually much faster.`,
        'We tell the provider of the material, where we know who that is.',
        'A source with repeated infringements is removed from GoalStream permanently.',
      ]} />
      <Section title="Counter-notice" items={[
        'If material you are responsible for was removed by mistake, send a counter-notice to the same address.',
        'Include the details above, the removed address, and a statement under penalty of perjury that it was removed by mistake.',
        'We may restore it unless the complainant tells us they have started legal action.',
      ]} />
      <Section title="Please note" items={[
        'A notice that is knowingly false can make the sender liable for damages.',
        'If you are unsure whether something infringes your rights, please take advice first.',
      ]} />
    </LegalLayout>
  );
}

// ── Disclaimer ──────────────────────────────────────────────────────────────

export function Disclaimer() {
  return (
    <LegalLayout path="/disclaimer" title="Disclaimer & data sources" summary={[
      'GoalStream is independent.',
      'Scores and times come from data providers and can occasionally be late or wrong.',
      'GoalStream has nothing to do with betting.',
    ]}>
      <Section title="Independence" items={[
        'GoalStream is not affiliated with, endorsed by or sponsored by FIFA, UEFA, any confederation, league, club, player, broadcaster or news publisher.',
        'Competition names, club names and badges are trademarks of their owners.',
        'They appear only to identify the matches and teams they refer to.',
      ]} />
      <Section title="Where our information comes from" items={[
        <P label="Fixtures, live scores, results and team badges">licensed sports-data providers.</P>,
        <P label="News headlines">the public feeds of established football outlets. We show the headline and a short summary, credit the source and link to the full story on the publisher's site.</P>,
        <P label="Highlight videos">the official channels of competitions and broadcasters, in their own player, and only where the owner allows it in your country.</P>,
        <P label="Video streams">third-party providers. GoalStream does not produce or store video, and removes links on a valid notice (see Copyright &amp; takedown).</P>,
      ]} />
      <Section title="Accuracy" items={[
        'Scores and times can be delayed or occasionally wrong.',
        'Official results are those published by the competition organisers.',
        'If our data provider is unavailable, GoalStream keeps showing the last update with the time it was received.',
      ]} />
      <Section title="No betting" items={[
        'GoalStream does not offer, promote or link to gambling or betting services.',
        'Nothing on GoalStream is betting advice.',
      ]} />
    </LegalLayout>
  );
}

// ── Delete account ──────────────────────────────────────────────────────────

export function DeleteAccountPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const done = params.get('done') === '1';
  return (
    <LegalLayout path="/delete-account" title="Delete your GoalStream account" summary={[
      'You can delete your account yourself, at any time.',
      'It works on the website and in the Android app.',
      'It takes effect immediately and cannot be undone.',
    ]}>
      {done && (
        <div role="status" className="rounded-xl border border-green-500/30 bg-green-500/10 p-4 flex gap-3 text-green-200">
          <CheckCircle2 className="shrink-0" />
          <ul className="space-y-0.5">
            <li><b>Your account has been deleted.</b></li>
            <li>We have emailed you a confirmation.</li>
            <li>Thank you for using GoalStream.</li>
          </ul>
        </div>
      )}
      {!done && (
        <Section title={user ? `Delete ${user.username}` : 'Delete it now'}>
          {user
            ? <DeleteAccount username={user.username} />
            : <p><Link to="/login" state={{ from: '/delete-account' }} className="btn-primary text-sm inline-block">Sign in to delete your account</Link></p>}
        </Section>
      )}
      <Section title="How to delete your account" items={[
        <P label="On the website">sign in, open your profile, scroll to Delete account, enter your password and confirm — or use the button on this page.</P>,
        <P label="In the Android app">open Me → Delete account, enter your password and confirm.</P>,
        <P label="Can't sign in?">email <Email to={LEGAL.privacyEmail} /> from the address on your account. We confirm it is you and delete it within {LEGAL.privacyReplyDays} days.</P>,
      ]} />
      <Section title="What is deleted" items={[
        'Your account: username, email address and password.',
        'Your favourites and your support conversations.',
        'Every signed-in device — the website and the app are signed out everywhere at once.',
      ]} />
      <Section title="What is kept, and for how long" items={[
        'Security and viewing history is no longer linked to you, and is deleted automatically within 90 days.',
        'Backups are overwritten within 14 days.',
        'Daily totals (such as visitors per day) contain no personal data and are kept.',
        'You can create a new account with the same email address at any time.',
      ]} />
    </LegalLayout>
  );
}
