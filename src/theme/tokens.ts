/**
 * Design tokens. Warm neutral surfaces, navy ink, emerald accent.
 * Contrast: ink on bg 14.9:1, inkMuted on bg 6.3:1, white on accent 5.2:1 (WCAG AA).
 */
export const colors = {
  bg: '#FAF8F4',
  surface: '#FFFFFF',
  surfaceSunken: '#F3F0EA',
  border: '#E7E2D9',
  borderStrong: '#D6CFC2',

  ink: '#0F1B2D',
  inkMuted: '#4F5B6B',
  inkSubtle: '#677283',
  inkInverse: '#FFFFFF',

  accent: '#0B7A5F',
  accentPressed: '#086550',
  accentSoft: '#E3F2EC',
  accentInk: '#075C47',

  warning: '#9A5B00',
  warningSoft: '#FFF3DC',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  info: '#2D5BA8',
  infoSoft: '#E8EFFB',

  /** Chart marks (validated: lightness band, chroma floor, ≥3:1 vs surface). */
  chart: '#008F6B',
  chartGrid: '#ECE8E1',

  scrim: 'rgba(15, 27, 45, 0.55)',
  camera: '#05080D',
} as const;

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 } as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

export const type = {
  display: { fontFamily: fonts.bold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6 },
  title: { fontFamily: fonts.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.3 },
  heading: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.1 },
  body: { fontFamily: fonts.regular, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 16 },
  overline: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14, letterSpacing: 0.8 },
  amount: { fontFamily: fonts.semibold, fontSize: 28, lineHeight: 34, letterSpacing: -0.6, fontVariant: ['tabular-nums'] as const },
} as const;

export const shadow = {
  card: {
    shadowColor: '#0F1B2D',
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  raised: {
    shadowColor: '#0B7A5F',
    shadowOpacity: 0.22,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
} as const;

/** Minimum touch target (iOS HIG 44pt, Material 48dp). */
export const HIT = 48;
