import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';

// Keychain (iOS) / Keystore (Android), per docs/ARCHITECTURE.md.
const K = { refresh: 'aik.refresh_token', device: 'aik.device_id', phone: 'aik.phone', profile: 'aik.profile' } as const;
const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };

export const storage = {
  getRefresh: () => SecureStore.getItemAsync(K.refresh, opts),
  setRefresh: (v: string) => SecureStore.setItemAsync(K.refresh, v, opts),
  getPhone: () => SecureStore.getItemAsync(K.phone, opts),
  setPhone: (v: string) => SecureStore.setItemAsync(K.phone, v, opts),
  getProfile: () => SecureStore.getItemAsync(K.profile, opts),
  setProfile: (v: string) => SecureStore.setItemAsync(K.profile, v, opts),
  async clearSession() {
    await Promise.all([SecureStore.deleteItemAsync(K.refresh, opts), SecureStore.deleteItemAsync(K.phone, opts)]);
  },
  /** Stable per install; sent as device_id and copied into the token claim. */
  async deviceId(): Promise<string> {
    const existing = await SecureStore.getItemAsync(K.device, opts);
    if (existing) return existing;
    const id = randomUUID();
    await SecureStore.setItemAsync(K.device, id, opts);
    return id;
  },
};
