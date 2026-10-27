/**
 * Central product configuration. Change the app name here (and `name`/`slug`
 * in app.json for the native display name).
 */
export const APP_CONFIG = {
  name: 'Receiptly',
  tagline: 'Scan · Track · Save',
  defaultCurrency: 'EUR',
  defaultRegion: 'IE',
  databaseName: 'receiptly.db',
} as const;

/**
 * Built-in AI backend for production builds (set in eas.json). Users can still
 * override it in Settings. The token only gates the backend; it is not a Gemini key.
 */
export const DEFAULT_AI_BACKEND = {
  url: process.env.EXPO_PUBLIC_AI_BACKEND_URL ?? '',
  token: process.env.EXPO_PUBLIC_AI_TOKEN ?? '',
};

export type SupportedCurrency = 'EUR' | 'GBP' | 'USD';
export type SupportedRegion = 'IE' | 'GB' | 'OTHER';

export const CURRENCIES: { code: SupportedCurrency; label: string; symbol: string }[] = [
  { code: 'EUR', label: 'Euro', symbol: '€' },
  { code: 'GBP', label: 'Pound sterling', symbol: '£' },
  { code: 'USD', label: 'US dollar', symbol: '$' },
];

export const REGIONS: { code: SupportedRegion; label: string; locale: string }[] = [
  { code: 'IE', label: 'Ireland', locale: 'en-IE' },
  { code: 'GB', label: 'United Kingdom', locale: 'en-GB' },
  { code: 'OTHER', label: 'Other', locale: 'en-IE' },
];

/** Known VAT rates in basis points (2300 = 23%). Used to sanity-check parsed rates, never to invent VAT. */
export const KNOWN_VAT_RATES_BP: Record<SupportedRegion, number[]> = {
  // 21% was the IE standard rate in 2010–2011 (older receipts).
  IE: [0, 480, 900, 1350, 2100, 2300],
  GB: [0, 500, 2000],
  OTHER: [],
};

/** Current rates offered when the user estimates VAT on a receipt without printed VAT. */
export const CURRENT_VAT_RATES_BP: Record<SupportedRegion, number[]> = {
  IE: [0, 480, 900, 1350, 2300],
  GB: [0, 500, 2000],
  OTHER: [],
};
