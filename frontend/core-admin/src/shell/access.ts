import type { Staff } from '../auth/AuthContext';
import { SECTION_PERMS } from '../auth/roles';
import { NAV, PAGES } from '../prototype/engine.generated.js';

// Pages rendered by React against live APIs (the rest still come from the prototype).
export const LIVE_PAGES: Record<string, { title: string; nav: string }> = {
  recipes: { title: 'Retseptlar', nav: 'recipes' },
  users: { title: 'Foydalanuvchilar', nav: 'users' },
  account: { title: 'Obuna va bonus', nav: 'account' },
  tickets: { title: 'Murojaatlar', nav: 'tickets' },
  waitlist: { title: 'Kutish roʻyxati', nav: 'waitlist' },
  notif: { title: 'Bildirishnomalar', nav: 'notif' },
  'cms-home': { title: 'Bosh sahifa', nav: 'cms-home' },
  'cms-remote': { title: 'Masofaviy konfiguratsiya', nav: 'cms-remote' },
  'fryer-card': { title: 'Aerogril kartasi', nav: 'fryer-card' },
  'ai-release': { title: 'Versiya va reliz', nav: 'ai-release' },
  cost: { title: 'AI xarajatlari', nav: 'cost' },
};

// Sidebar entry for the account commerce view, next to Users.
const usersGroup = NAV.find(([, items]) => items.some(([id]) => id === 'users'));
if (usersGroup && !usersGroup[1].some(([id]) => id === 'account')) usersGroup[1].splice(1, 0, ['account', 'card', 'Obuna va bonus']);

/** Sidebar section a page belongs to (detail pages point to their list via `nav`). */
export function sectionOf(pageId: string): string {
  return LIVE_PAGES[pageId]?.nav ?? PAGES[pageId]?.nav ?? pageId;
}

export function canOpen(staff: Staff, pageId: string): boolean {
  if (staff.all) return true;
  const need = SECTION_PERMS[sectionOf(pageId)] ?? SECTION_PERMS[pageId];
  return !need || need.some((p) => staff.permissions.has(p));
}
