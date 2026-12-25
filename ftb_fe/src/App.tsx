import React, { Suspense, lazy, useEffect } from 'react';
import { Link, Routes, Route, Outlet, useLocation } from 'react-router-dom';
import Sidebar, { MobileHeader } from './components/Sidebar.js';
import Footer from './components/Footer.js';
import NewsTicker from './components/NewsTicker.js';
import { useData } from './context/DataContext.js';
import { AdsProvider } from './context/AdsContext.js';
import AdPopup from './components/AdPopup.js';
import AdSlot from './components/AdSlot.js';
import AppBanner from './components/AppBanner.js';
import MaintenancePage from './components/MaintenancePage.js';
import { useMaintenance } from './context/MaintenanceContext.js';
import { useAuth } from './context/AuthContext.js';
import Dashboard from './pages/Dashboard.js';
import { LEGAL_PATHS } from './lib/legal.js';

// Every other page is its own chunk, fetched when it is first opened, so the
// first visit downloads only the shell and the page it landed on. The
// dashboard, where most visits start, stays in the main bundle.
const Live = lazy(() => import('./pages/Live.js'));
const Scores = lazy(() => import('./pages/Scores.js'));
const News = lazy(() => import('./pages/News.js'));
const NewsStory = lazy(() => import('./pages/NewsStory.js'));
const Highlights = lazy(() => import('./pages/Highlights.js'));
const Upcoming = lazy(() => import('./pages/Upcoming.js'));
const Leagues = lazy(() => import('./pages/Leagues.js'));
const League = lazy(() => import('./pages/League.js'));
const Match = lazy(() => import('./pages/Match.js'));
const Teams = lazy(() => import('./pages/Teams.js'));
const Favorites = lazy(() => import('./pages/Favorites.js'));
const Search = lazy(() => import('./pages/Search.js'));
const Login = lazy(() => import('./pages/Login.js'));
const Signup = lazy(() => import('./pages/Signup.js'));
const ForgotPassword = lazy(() => import('./pages/ForgotPassword.js'));
const GetApp = lazy(() => import('./pages/GetApp.js'));
const Profile = lazy(() => import('./pages/Profile.js'));
const NotFound = lazy(() => import('./pages/NotFound.js'));
// The policy pages share one chunk (pages/Legal.tsx).
const legal = (name: keyof typeof import('./pages/Legal.js')) =>
  lazy(() => import('./pages/Legal.js').then((m) => ({ default: m[name] as React.ComponentType })));
const About = legal('About');
const Contact = legal('Contact');
const Privacy = legal('Privacy');
const Terms = legal('Terms');
const Cookies = legal('Cookies');
const Copyright = legal('Copyright');
const Disclaimer = legal('Disclaimer');
const DeleteAccountPage = legal('DeleteAccountPage');

// The admin console is its own chunk too, never downloaded by public visitors.
const AdminApp = lazy(() => import('./pages/admin/AdminApp.js'));

/** A route change scrolls to the top — the natural expectation for a new page. */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { window.scrollTo({ top: 0 }); }, [pathname]);
  return null;
}

/**
 * Shown once, above every page, only when fixtures cannot load at all: the
 * server has no feed, or it is unreachable. Messages stay visitor-friendly —
 * setup details belong in the admin console. An upstream hiccup is not announced here
 * — the last good feed keeps showing and the sidebar status line carries the
 * detail.
 */
function FeedBanner() {
  const { failed, loading, connected, apiStatus } = useData();
  if (loading && !failed) return null;

  let message: string | null = null;
  if (failed) {
    message = 'Can’t connect right now. Reconnecting…';
  } else if (!connected) {
    message = 'Connection lost — showing the last update while we reconnect.';
  } else if (apiStatus && !apiStatus.available) {
    message = 'Matches are temporarily unavailable. Please check back soon.';
  }
  if (!message) return null;

  return (
    <div className="mx-4 sm:mx-6 lg:mx-8 mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 px-4 py-3 text-sm text-amber-200/90">
      {message}
    </div>
  );
}

/**
 * Maintenance mode (Admin → Settings): everyone sees the maintenance page,
 * except on the sign-in page and the admin console. A signed-in admin keeps
 * the site — the server lets admins through too — with a reminder bar.
 */
function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const view = useMaintenance();
  const { user } = useAuth();
  const { pathname } = useLocation();
  // Sign-in, the console and the policy pages (store reviewers, takedown notices) stay reachable.
  const open = pathname === '/login' || pathname === '/admin' || pathname.startsWith('/admin/') || LEGAL_PATHS.includes(pathname);
  if (!view?.enabled || open || user?.role === 'admin') return <>{children}</>;
  return <MaintenancePage view={view} />;
}

/** For admins only, while maintenance mode is on. */
function MaintenanceBanner() {
  const view = useMaintenance();
  const { user } = useAuth();
  if (!view?.enabled || user?.role !== 'admin') return null;
  return (
    <div className="bg-red-600 text-white text-sm font-semibold px-4 sm:px-6 lg:px-8 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="flex-1 min-w-0">Maintenance mode is on — visitors see the maintenance page. You see the site because you are an admin.</span>
      <Link to="/admin/settings" className="underline underline-offset-2 hover:no-underline shrink-0">Maintenance settings</Link>
    </div>
  );
}

// App shell: a rail on desktop, a header + drawer below `lg`. `min-w-0` on the
// content column is what stops a wide table from forcing the page sideways.
// Ads exist only inside this shell — never on sign-in pages or in /admin.
function Shell() {
  // Keyed by page, so every page view is its own impression of the banner.
  const { pathname } = useLocation();
  return (
    <AdsProvider>
      {/* First tab stop: jump past the navigation (WCAG 2.4.1). */}
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-lg focus:bg-brand-400 focus:px-4 focus:py-2 focus:font-bold focus:text-ink-950">
        Skip to content
      </a>
      <div className="lg:flex min-h-screen bg-pitch-900">
        <Sidebar />
        <div className="flex-1 min-w-0 flex flex-col">
          <AppBanner />
          <MobileHeader />
          <MaintenanceBanner />
          <NewsTicker />
          <FeedBanner />
          <AdSlot key={pathname} placement="page_banner" className="px-4 sm:px-6 lg:px-8 pt-4" />
          <main id="main" tabIndex={-1} className="flex-1 min-w-0 focus:outline-none">
            {/* Holds the footer down while a page's chunk arrives. */}
            <Suspense fallback={<div className="min-h-[70vh]" />}>
              <Outlet />
            </Suspense>
          </main>
          <AdSlot placement="site_footer" className="px-4 sm:px-6 lg:px-8 pt-2 pb-6" />
          <Footer />
        </div>
      </div>
      <AdPopup />
    </AdsProvider>
  );
}

export default function App() {
  return (
    <MaintenanceGate>
      <ScrollToTop />
      <Routes>
        <Route element={<Shell />}>
          <Route path="/"           element={<Dashboard />} />
          <Route path="/live"       element={<Live />} />
          <Route path="/scores"     element={<Scores />} />
          <Route path="/news"       element={<News />} />
          <Route path="/news/:id"   element={<NewsStory />} />
          <Route path="/highlights" element={<Highlights />} />
          <Route path="/upcoming"   element={<Upcoming />} />
          <Route path="/leagues"    element={<Leagues />} />
          <Route path="/league/:id" element={<League />} />
          <Route path="/match/:id"  element={<Match />} />
          <Route path="/teams"      element={<Teams />} />
          <Route path="/favorites"  element={<Favorites />} />
          <Route path="/search"     element={<Search />} />
          <Route path="/app"        element={<GetApp />} />
          <Route path="/profile"    element={<Profile />} />
          <Route path="/about"      element={<About />} />
          <Route path="/contact"    element={<Contact />} />
          <Route path="/privacy"    element={<Privacy />} />
          <Route path="/terms"      element={<Terms />} />
          <Route path="/cookies"    element={<Cookies />} />
          <Route path="/copyright"  element={<Copyright />} />
          <Route path="/disclaimer" element={<Disclaimer />} />
          <Route path="/delete-account" element={<DeleteAccountPage />} />
          {/* Not a page: a 404 view (noindex), never a copy of the dashboard. */}
          <Route path="*"           element={<NotFound />} />
        </Route>

        {/* Admin console — its own shell, gated in AdminLayout and on the server. */}
        <Route path="/admin/*" element={<Suspense fallback={null}><AdminApp /></Suspense>} />

        {/* Accounts are optional — every page above works signed out. */}
        <Route path="/login"  element={<Suspense fallback={null}><Login /></Suspense>} />
        <Route path="/signup" element={<Suspense fallback={null}><Signup /></Suspense>} />
        <Route path="/forgot-password" element={<Suspense fallback={null}><ForgotPassword /></Suspense>} />
      </Routes>
    </MaintenanceGate>
  );
}
