// Brand tokens from frontend/mobile-app/prototype.html (deep green + lime).
export const colors = {
  brand: '#1E4D3A',
  brandDark: '#143728',
  brand2: '#2A6A50',
  lime: '#7DC243',
  limeDark: '#4E8F22',
  lime50: '#EEF6E4',
  lime100: '#DDEFC9',
  /** Green surface that carries white text (4.8:1); plain lime stays for bars, dots and accents. */
  limeStrong: '#43801B',
  bg: '#F4F6F2',
  card: '#FFFFFF',
  fg: '#13261D',
  fg2: '#56675E',
  fg3: '#7F8E86',
  line: '#E5EAE5',
  stroke: 'rgba(19,38,29,0.08)',
  warn: '#9A5B00',
  warnBg: '#FFF2DC',
  red: '#C23B3B',
  redBg: '#FCEBEA',
  white: '#FFFFFF',
  segBg: '#E9EEE8',
  aiBg: '#EDE9FE',
  ai: '#5B3FC4',
} as const;

export const radius = { card: 20, btn: 16, field: 16, pill: 999 } as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  display: 'Poppins_600SemiBold',
  displayMedium: 'Poppins_500Medium',
  displayBold: 'Poppins_700Bold',
} as const;

export const shadow = {
  card: {
    shadowColor: '#143728',
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  hairline: {
    shadowColor: '#13261D',
    shadowOpacity: 0.08,
    shadowRadius: 0,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
} as const;
