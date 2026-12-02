/**
 * Design tokens. Warm neutral surfaces, navy ink, emerald accent.
 * Contrast: ink on bg 14.9:1, inkMuted on bg 6.3:1, white on accent 5.2:1 (WCAG AA).
 */
export const colors = {
  bg: '#FAF8F4',
  surface: '#FFFFFF',
  surfaceSunken: '#F4F1EB',
  border: '#E8E3DA',
  borderStrong: '#D5CEC0',

  ink: '#0F1B2D',
  inkMuted: '#4F5B6B',
  inkSubtle: '#677283',
  inkInverse: '#FFFFFF',

  accent: '#0A7A5C',
  accentPressed: '#076249',
  accentSoft: '#E4F3ED',
  accentInk: '#075C47',
  accentBorder: '#CDE6DB',

  warning: '#9A5B00',
  warningSoft: '#FFF3DC',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  info: '#2D5BA8',
  infoSoft: '#E8EFFB',

  /** Chart marks (validated: lightness band, chroma floor, ≥3:1 vs surface). */
  chart: '#0A8F6B',
  chartGrid: '#ECE8E1',

  scrim: 'rgba(15, 27, 45, 0.6)',
  camera: '#05080D',
} as const;

export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;

export const radius = { sm: 10, md: 14, lg: 18, xl: 24, pill: 999 } as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
} as const;

export const type = {
  display: { fontFamily: fonts.bold, fontSize: 32, lineHeight: 38, letterSpacing: -0.7 },
  title: { fontFamily: fonts.semibold, fontSize: 24, lineHeight: 30, letterSpacing: -0.4 },
  heading: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 24, letterSpacing: -0.15 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 24 },
  bodyStrong: { fontFamily: fonts.medium, fontSize: 16, lineHeight: 24 },
  label: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.regular, fontSize: 12, lineHeight: 16 },
  overline: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14, letterSpacing: 0.8 },
  amount: { fontFamily: fonts.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.7, fontVariant: ['tabular-nums'] as const },
} as const;

export const shadow = {
  card: {
    shadowColor: '#0F1B2D',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
  raised: {
    shadowColor: '#0A7A5C',
    shadowOpacity: 0.24,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
} as const;

/** Minimum touch target (iOS HIG 44pt, Material 48dp). */
export const HIT = 48;
