// Hand-written types for engine.generated.js (the extracted prototype renderer).
export type Page = { t: string; r: (p: Record<string, unknown>) => string; nav?: string; cr?: string[]; solo?: number };
export type Role = { n: string; all?: number; p: string[] };
export type NavItem = [id: string, icon: string, title: string, extra?: number | 'post'];
export const PAGES: Record<string, Page>;
export const MODALS: Record<string, (p: Record<string, unknown>) => string>;
export const ROLES: Record<string, Role>;
export const PERMS: [group: string, perms: [id: string, title: string][]][];
export const NAV: [group: string, items: NavItem[]][];
export const ME: Record<string, string>;
export const OVERVIEW: unknown[];
export const ACTIONS: Record<string, (p: Record<string, unknown>) => void>;
export function initState(): void;
export function ic(name: string, size?: number, strokeWidth?: number): string;
export function can(perm: string): boolean;
export function bindHost(h: { go?: (id: string, p: Record<string, unknown>) => void; redraw?: () => void; toast?: (t: string) => void }): void;
export function setCurrent(id: string, p?: Record<string, unknown>): void;
export function getState(): { role: string; modal: string | null; mini: boolean; [k: string]: unknown };
