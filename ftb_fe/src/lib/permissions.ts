/**
 * Admin permissions — mirrors ftb_be/server/permissions.ts. Each admin has a
 * level per console section: none (hidden), view (look, change nothing) or
 * edit. The server checks every request; the console only uses these to hide
 * what an admin can't open and to turn view-only sections read-only.
 */

import { useAuth } from '../context/AuthContext.js';
import type { User } from '../types.js';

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
} as const;

export type Level = 'view' | 'edit';
export type Permission = keyof typeof PERMISSIONS;
/** An admin's access: the sections they have, and how far. Missing = none. */
export type Access = Partial<Record<Permission, Level>>;

export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const levelsOf = (p: Permission) => PERMISSIONS[p].levels as readonly Level[];
export const maxLevel = (p: Permission): Level => (levelsOf(p).includes('edit') ? 'edit' : 'view');

/** Every section at its highest level. */
export const FULL_ACCESS: Access = Object.fromEntries(ALL_PERMISSIONS.map((p) => [p, maxLevel(p)])) as Access;
/** Every section at view. */
export const VIEW_ALL: Access = Object.fromEntries(ALL_PERMISSIONS.map((p) => [p, 'view'])) as Access;

export const sameAccess = (a: Access, b: Access) => ALL_PERMISSIONS.every((p) => (a[p] ?? null) === (b[p] ?? null));

/** The body the server takes: every section with its level, 'none' included. */
export const accessBody = (a: Access) => Object.fromEntries(ALL_PERMISSIONS.map((p) => [p, a[p] ?? 'none']));

/** A user's access. An older server sends only `permissions` — those were all edit. */
export function accessOf(user: Pick<User, 'role' | 'permissions' | 'access'> | null | undefined): Access {
  if (user?.role !== 'admin') return {};
  if (user.access) return user.access;
  return Object.fromEntries((user.permissions ?? []).map((p) => [p, maxLevel(p)])) as Access;
}

/** can('ads') — whether the signed-in admin can open any of these sections (view or edit). */
export function useCan(): (...any: Permission[]) => boolean {
  const { user } = useAuth();
  const mine = accessOf(user);
  return (...any) => any.some((p) => Boolean(mine[p]));
}

/** canEdit('ads') — whether the signed-in admin can change things in any of these sections. */
export function useCanEdit(): (...any: Permission[]) => boolean {
  const { user } = useAuth();
  const mine = accessOf(user);
  return (...any) => any.some((p) => mine[p] === 'edit');
}
