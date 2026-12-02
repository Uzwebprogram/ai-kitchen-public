import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ApiError } from '../api/accounts';
import { codes, profileApi, type Profile, type ProfilePatch } from '../api/profile';
import { useAuth } from '../auth/AuthContext';
import { storage } from '../auth/storage';

/**
 * Profile and preferences. The Accounts profile (/v1/me/profile) is the source of truth; the local
 * copy is only an offline cache. Changes are optimistic PATCHes with base_version; a conflict adopts
 * the server's profile.
 */
export type Prefs = {
  exp: 'new' | 'mid' | 'pro';
  goals: string[];
  diet: string[];
  allergies: string[];
};

const DEFAULTS: Prefs = { exp: 'mid', goals: [], diet: [], allergies: [] };

type Ctx = {
  prefs: Prefs;
  name: string | null;
  update: (p: Partial<Prefs>) => void;
  toggle: (k: 'goals' | 'diet' | 'allergies', v: string) => void;
  setName: (name: string | null) => Promise<boolean>;
};
const PrefsCtx = createContext<Ctx | null>(null);

const fromProfile = (p: Profile): Prefs => ({
  exp: p.experience ?? 'mid',
  goals: codes.fromApi.goals(p.goals),
  diet: codes.fromApi.diet(p.diet),
  allergies: codes.fromApi.allergies(p.allergies),
});
const toPatch = (p: Partial<Prefs>): ProfilePatch => ({
  ...(p.exp ? { experience: p.exp } : {}),
  ...(p.goals ? { goals: codes.toApi.goals(p.goals) } : {}),
  ...(p.diet ? { diet: codes.toApi.diet(p.diet) } : {}),
  ...(p.allergies ? { allergies: codes.toApi.allergies(p.allergies) } : {}),
});

export function PrefsProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [name, setNameState] = useState<string | null>(null);
  const version = useRef<number | undefined>(undefined);

  const adopt = useCallback((p: Profile) => {
    version.current = p.version;
    const next = fromProfile(p);
    setPrefs(next);
    setNameState(p.name);
    void storage.setProfile(JSON.stringify({ ...next, name: p.name }));
  }, []);

  useEffect(() => {
    storage
      .getProfile()
      .then((s) => {
        if (!s) return;
        const c = JSON.parse(s) as Prefs & { name?: string | null };
        setPrefs({ ...DEFAULTS, ...c });
        setNameState(c.name ?? null);
      })
      .catch(() => undefined);
  }, []);
  useEffect(() => {
    if (status === 'signedIn')
      profileApi
        .get()
        .then(adopt)
        .catch(() => undefined);
  }, [status, adopt]);

  const send = useCallback(
    async (patch: ProfilePatch) => {
      try {
        adopt(
          await profileApi.patch({
            ...patch,
            ...(version.current !== undefined ? { base_version: version.current } : {}),
          }),
        );
        return true;
      } catch (e) {
        // Another device changed the profile first: take its version.
        if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') {
          const p = (e.details as { profile?: Profile }).profile;
          if (p) adopt(p);
        }
        return false;
      }
    },
    [adopt],
  );

  const value = useMemo<Ctx>(() => {
    const save = (next: Prefs, changed: Partial<Prefs>) => {
      setPrefs(next);
      void storage.setProfile(JSON.stringify({ ...next, name }));
      if (status === 'signedIn') void send(toPatch(changed));
    };
    return {
      prefs,
      name,
      update: (p) => save({ ...prefs, ...p }, p),
      toggle: (k, v) => {
        const list = prefs[k].includes(v) ? prefs[k].filter((x) => x !== v) : [...prefs[k], v];
        save({ ...prefs, [k]: list }, { [k]: list });
      },
      setName: (n) => send({ name: n && n.trim() ? n.trim() : null }),
    };
  }, [prefs, name, status, send]);
  return <PrefsCtx.Provider value={value}>{children}</PrefsCtx.Provider>;
}

export function usePrefs(): Ctx {
  const v = useContext(PrefsCtx);
  if (!v) throw new Error('usePrefs outside PrefsProvider');
  return v;
}
