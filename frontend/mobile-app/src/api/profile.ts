import { api } from './http';

// contracts/openapi/accounts.json: the person's profile and preferences (codes without app prefixes).
export type Profile = {
  account_id: string;
  phone: string;
  name: string | null;
  experience: 'new' | 'mid' | 'pro' | null;
  goals: string[];
  diet: string[];
  allergies: string[];
  version: number;
  created_at: string;
  updated_at: string;
};
export type ProfilePatch = Partial<Pick<Profile, 'name' | 'experience' | 'goals' | 'diet' | 'allergies'>> & { base_version?: number };

export const profileApi = {
  get: () => api<Profile>('/v1/me/profile', { auth: 'required' }),
  patch: (p: ProfilePatch) =>
    api<Profile>('/v1/me/profile', {
      method: 'PATCH',
      body: p,
      auth: 'required',
    }),
};

// App keys ↔ API codes. 'allergy.seafood' in the app is Kitchen's 'fish'.
const toApi = (prefix: string, keys: string[]) => keys.map((k) => (k === 'allergy.seafood' ? 'fish' : k.replace(prefix, '')));
const fromApi = (prefix: string, codes: string[]) => codes.map((c) => (prefix === 'allergy.' && c === 'fish' ? 'allergy.seafood' : prefix + c));
export const codes = {
  toApi: {
    goals: (k: string[]) => toApi('goal.', k),
    diet: (k: string[]) => toApi('diet.', k),
    allergies: (k: string[]) => toApi('allergy.', k),
  },
  fromApi: {
    goals: (c: string[]) => fromApi('goal.', c),
    diet: (c: string[]) => fromApi('diet.', c),
    allergies: (c: string[]) => fromApi('allergy.', c),
  },
};
