import { ROLES } from '../prototype/engine.generated.js';

// Realm roles of the staff realm (infra/keycloak/realms/staff-realm.json); the
// permission matrix comes from the Core Admin prototype (page "Rollar va ruxsatlar").
export const STAFF_ROLES = [
  'SUPER_ADMIN',
  'ADMIN',
  'PRODUCT_MANAGER',
  'AI_MANAGER',
  'AI_ENGINEER',
  'CONTENT_MANAGER',
  'FINANCE_MANAGER',
  'MARKETING_MANAGER',
  'SUPPORT_MANAGER',
  'HARDWARE_MANAGER',
  'INTEGRATION_MANAGER',
  'ANALYST',
  'VIEWER',
] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Union of permissions over all realm roles the staff member holds. */
export function permissionsFor(roles: StaffRole[]): { all: boolean; permissions: Set<string> } {
  const all = roles.some((r) => ROLES[r]?.all);
  const permissions = new Set(roles.flatMap((r) => ROLES[r]?.p ?? []));
  return { all, permissions };
}

/** Any of these permissions opens the section. Pages not listed are open to every staff member. */
export const SECTION_PERMS: Record<string, string[]> = {
  users: ['users.view'],
  account: ['users.view', 'finance.view'],
  privacy: ['users.view', 'users.delete'],
  tickets: ['tickets.work'],
  'ai-providers': ['ai.view'],
  'ai-routes': ['ai.view'],
  'ai-prompts': ['ai.view'],
  'ai-release': ['ai.view'],
  'ai-limits': ['ai.view'],
  'ai-voice': ['ai.view'],
  'ai-knowledge': ['ai.view'],
  'ai-playground': ['ai.edit'],
  'ai-publish': ['ai.publish'],
  cost: ['ai.cost'],
  evals: ['ai.view'],
  recipes: ['recipe.edit', 'recipe.review', 'recipe.publish'],
  ingredients: ['recipe.edit', 'recipe.review', 'recipe.publish'],
  'cms-home': ['cms.publish'],
  'cms-content': ['cms.publish'],
  'cms-remote': ['cms.publish'],
  'cms-i18n': ['cms.publish'],
  plans: ['plans.edit', 'finance.view'],
  payments: ['finance.view'],
  'fin-report': ['finance.view'],
  bonus: ['bonus.edit', 'finance.adjust'],
  notif: ['notify.send'],
  waitlist: ['waitlist.view'],
  'fryer-card': ['cms.publish'],
  oem: ['iot.view'],
  iot: ['iot.view'],
  roles: ['roles.manage'],
  staff: ['roles.manage'],
  audit: ['audit.view'],
};
