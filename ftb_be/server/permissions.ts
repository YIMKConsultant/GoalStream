import type { NextFunction, Request, Response } from 'express';

/**
 * What each admin may do in the console. Roles stay user / superuser / admin;
 * an admin additionally carries an access level per section
 * (users.admin_permissions):
 *
 *   none   the section is hidden and every request to it is refused
 *   view   can open the section and read everything in it, but change nothing
 *   edit   can read and change it
 *
 * The server enforces this on every /api/admin route — hiding a tab or a
 * button in the console is only a convenience. requirePermission() lets
 * GET / HEAD through with view and needs edit for every other method, so a
 * view-only admin can never change anything, whichever route they call.
 * The Overview is open to every admin.
 *
 * `levels` lists what a section can be given: Activity tracking only has
 * reports, so it is view or nothing.
 */
export const PERMISSIONS = {
  users:    { label: 'User control',      hint: 'User and superuser accounts — view them, or also add, edit, disable and delete.', levels: ['view', 'edit'] },
  ads:      { label: 'Ads control',       hint: 'Ad campaigns, their tracking, and the advertising switches.', levels: ['view', 'edit'] },
  apps:     { label: 'App control',       hint: 'Android builds — see them, or also upload and choose which one users get.', levels: ['view', 'edit'] },
  limits:   { label: 'Limit control',     hint: 'Daily watch limits per role.', levels: ['view', 'edit'] },
  activity: { label: 'Activity tracking', hint: 'Analytics, who is online, API calls, crashes and the admin audit log.', levels: ['view'] },
  matches:  { label: 'Stream control',    hint: 'Stream links per match — see them, or also add, switch off and remove.', levels: ['view', 'edit'] },
  tickets:  { label: 'Support tickets',   hint: 'Messages from the contact form — read them, or also answer and close.', levels: ['view', 'edit'] },
  settings: { label: 'API settings',      hint: 'API keys, feed settings and maintenance mode.', levels: ['view', 'edit'] },
  access:   { label: 'Access control',    hint: 'Admin accounts — see who can do what, or also make admins and change their access.', levels: ['view', 'edit'] },
} as const satisfies Record<string, { label: string; hint: string; levels: readonly Level[] }>;

export type Level = 'view' | 'edit';
export type Permission = keyof typeof PERMISSIONS;
/** An admin's access: the sections they have, and how far. Missing = none. */
export type Access = Partial<Record<Permission, Level>>;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const isPermission = (p: unknown): p is Permission => typeof p === 'string' && p in PERMISSIONS;
const isLevel = (l: unknown): l is Level => l === 'view' || l === 'edit';

/** The highest level a section can have (edit, or view for Activity tracking). */
export const maxLevel = (p: Permission): Level => (PERMISSIONS[p].levels as readonly Level[]).includes('edit') ? 'edit' : 'view';

/** Every section at its highest level. */
export const FULL_ACCESS: Access = Object.fromEntries(ALL_PERMISSIONS.map((p) => [p, maxLevel(p)])) as Access;

const clamp = (p: Permission, l: Level): Level => (l === 'edit' ? maxLevel(p) : 'view');

/**
 * The stored column → the admin's access. Entries are comma-separated:
 *   users        edit (the format from before view-only existed, so those
 *                admins keep exactly what they had)
 *   users:edit   edit
 *   users:view   view only
 * NULL means full access: admins made in Workbench (CALL make_admin) and
 * admins from before access control existed. The console always stores an
 * explicit list; '' is none (Overview only).
 */
export function parseAccess(role: string, stored: string | null | undefined): Access {
  if (role !== 'admin') return {};
  if (stored === null || stored === undefined) return { ...FULL_ACCESS };
  const access: Access = {};
  for (const part of stored.split(',')) {
    const [id, level = 'edit'] = part.trim().split(':');
    if (isPermission(id) && isLevel(level)) access[id] = clamp(id, level);
  }
  return access;
}

/** Access → the stored column. Edit is written bare, so an older server reads it the same. */
export const serializeAccess = (access: Access) =>
  ALL_PERMISSIONS.filter((p) => access[p]).map((p) => (access[p] === 'edit' ? p : `${p}:view`)).join(',');

/** The sections an admin can at least open — `permissions` on the user, for the console's tabs. */
export const sectionsOf = (access: Access): Permission[] => ALL_PERMISSIONS.filter((p) => access[p]);

export const sameAccess = (a: Access, b: Access) => serializeAccess(a) === serializeAccess(b);

/**
 * A request body's access → a clean Access, or an error. Takes
 *   { users: 'view', ads: 'edit', apps: 'none' }   the console's form
 *   ['users', 'ads']                                the older list: each at its highest level
 */
export function readAccess(v: unknown): { ok: true; value: Access } | { ok: false; error: string } {
  if (Array.isArray(v)) {
    const unknown = v.filter((p) => !isPermission(p));
    if (unknown.length) return { ok: false, error: `Unknown permissions: ${unknown.join(', ')}` };
    return { ok: true, value: Object.fromEntries((v as Permission[]).map((p) => [p, maxLevel(p)])) as Access };
  }
  if (!v || typeof v !== 'object') return { ok: false, error: 'permissions must be { section: "none" | "view" | "edit" }' };
  const access: Access = {};
  for (const [id, level] of Object.entries(v)) {
    if (!isPermission(id)) return { ok: false, error: `Unknown permission: ${id}` };
    if (level === 'none' || level === null || level === false) continue;
    if (!isLevel(level)) return { ok: false, error: `${PERMISSIONS[id].label} must be none, view or edit` };
    if (!(PERMISSIONS[id].levels as readonly Level[]).includes(level)) {
      return { ok: false, error: `${PERMISSIONS[id].label} can only be ${PERMISSIONS[id].levels.join(' or ')}` };
    }
    access[id] = level;
  }
  return { ok: true, value: access };
}

/** May the signed-in admin open this section? (view or edit) */
export const canView = (req: Request, p: Permission) => Boolean(req.user?.access?.[p]);
/** May the signed-in admin change things in this section? */
export const canEdit = (req: Request, p: Permission) => req.user?.access?.[p] === 'edit';

const READS = new Set(['GET', 'HEAD']);

/**
 * Route guard: the signed-in admin needs one of these sections — at view for
 * GET / HEAD, at edit for anything that changes something.
 */
export function requirePermission(...any: Permission[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    const read = READS.has(req.method);
    if (any.some((p) => (read ? canView(req, p) : canEdit(req, p)))) return next();
    const names = any.map((p) => `"${PERMISSIONS[p].label}"`).join(' or ');
    const viewOnly = !read && any.some((p) => canView(req, p));
    res.status(403).json({
      code: 'PERMISSION_REQUIRED',
      detail: viewOnly
        ? `You can only view ${names} — changing it needs edit access. Ask an admin with Access control.`
        : `You need ${names} access for this — ask an admin with Access control.`,
      permission: any,
      level: read ? 'view' : 'edit',
    });
  };
}
