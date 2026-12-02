import { Platform } from 'react-native';

/**
 * API gateway base URL; every call, /v1/auth/* included, goes through it.
 * Set EXPO_PUBLIC_API_URL in .env (see .env.example). Defaults reach the local gateway from the
 * iOS simulator (localhost) and the Android emulator (10.0.2.2). On a phone use the Mac's LAN IP.
 */
export const API_URL: string =
  process.env.EXPO_PUBLIC_API_URL ||
  process.env.EXPO_PUBLIC_ACCOUNTS_URL || // older name
  (Platform.OS === 'android' ? 'http://10.0.2.2:8000' : 'http://localhost:8000');
