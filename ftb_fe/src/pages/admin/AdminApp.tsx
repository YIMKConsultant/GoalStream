import React from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Eye, Lock } from 'lucide-react';
import AdminLayout from './AdminLayout.js';
import AdminOverview from './AdminOverview.js';
import AdminUsers from './AdminUsers.js';
import AdminLimits from './AdminLimits.js';
import AdminActivity from './AdminActivity.js';
import AdminSettings from './AdminSettings.js';
import AdminApps from './AdminApps.js';
import AdminAds from './AdminAds.js';
import AdminAdTracking from './AdminAdTracking.js';
import AdminStreams from './AdminStreams.js';
import AdminTickets from './AdminTickets.js';
import { EmptyState, ReadOnlyContext } from './ui.js';
import { PERMISSIONS, useCan, useCanEdit, type Permission } from '../../lib/permissions.js';

/**
 * Shows the page only to an admin with one of `perms`. The server refuses the
 * same requests anyway; this turns a typed-in URL into a clear message
 * instead of a page full of errors.
 *
 * With view only (none of `perms` at edit) the page is read-only: a note
 * says so and pages read useReadOnly() to hide their change controls.
 * `note={false}` for pages that explain it themselves (Users, Settings).
 */
function Guard({ perms, note = true, children }: { perms: Permission[]; note?: boolean; children: React.ReactNode }) {
  const can = useCan();
  const canEdit = useCanEdit();
  if (can(...perms)) {
    const readOnly = !canEdit(...perms);
    return (
      <ReadOnlyContext.Provider value={readOnly}>
        {readOnly && note && (
          <p className="mb-5 rounded-lg border border-sky-400/25 bg-sky-400/10 px-4 py-2.5 text-xs text-sky-100/85 flex items-center gap-2">
            <Eye size={14} className="shrink-0" />
            View only — you can look at everything here but not change it. Changing it needs {perms.map((p) => `“${PERMISSIONS[p].label}”`).join(' or ')} at Edit.
          </p>
        )}
        {children}
      </ReadOnlyContext.Provider>
    );
  }
  return (
    <EmptyState icon={Lock} title="You don't have access to this section">
      It needs {perms.map((p) => `“${PERMISSIONS[p].label}”`).join(' or ')}. Ask an admin with Access control to give it to you.
    </EmptyState>
  );
}

/**
 * The admin console's routes, mounted at /admin/*. App.tsx loads this module
 * lazily, so the console's code is its own chunk that public visitors never
 * download.
 */
export default function AdminApp() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index           element={<AdminOverview />} />
        <Route path="users"    element={<Guard perms={['users', 'access']} note={false}><AdminUsers /></Guard>} />
        <Route path="limits"   element={<Guard perms={['limits']}><AdminLimits /></Guard>} />
        <Route path="activity" element={<Guard perms={['activity']}><AdminActivity /></Guard>} />
        <Route path="apps"     element={<Guard perms={['apps']}><AdminApps /></Guard>} />
        <Route path="ads"      element={<Guard perms={['ads']}><AdminAds /></Guard>} />
        <Route path="ads/:id"  element={<Guard perms={['ads']}><AdminAdTracking /></Guard>} />
        <Route path="streams"  element={<Guard perms={['matches']}><AdminStreams /></Guard>} />
        <Route path="matches"  element={<Navigate to="/admin/streams" replace />} />
        <Route path="tickets"  element={<Guard perms={['tickets']}><AdminTickets /></Guard>} />
        {/* The name the brief used; the console calls the section "Ads". */}
        <Route path="advertisements" element={<Navigate to="/admin/ads" replace />} />
        <Route path="settings" element={<Guard perms={['settings', 'ads']} note={false}><AdminSettings /></Guard>} />
      </Route>
    </Routes>
  );
}
