import type { AppSettings, SubscriptionPlan } from '../types/tv.ts';

export const APP_CONFIG = {
  brandName: '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥',
  appVersion: '1.0.0',
  defaultLogoUrl: '/assets/brand-logo-160.png',
  paymentLabel: 'bKash / Standard Chartered',
  supportWhatsappDisplay: '+8801842630091',
  supportWhatsappDigits: '8801842630091',
  helplineDisplay: '+8809611290610',
  helplineBn: '+৮৮০৯৬১১২৯০৬১০',
  helplineHref: 'tel:+8809611290610',
  supportEmail: 'Fahim53500@gmail.com',
  bkashNumber: '+88018-42630091',
  bkashRaw: '01842630091',
} as const;

const LEGACY_DEFAULT_LOGO_URLS = new Set([
  '/assets/aistudio/1000759982_50__1__5cecb5e6.png',
  '/assets/aistudio/image_f790ffc9__2__bcea7488.jpg',
  '/assets/aistudio/image_33ebe385__2__672d309d.jpg',
]);

export function resolveBrandLogoUrl(raw?: string | null): string {
  if (typeof raw !== 'string') return APP_CONFIG.defaultLogoUrl;
  const trimmed = raw.trim();
  if (!trimmed || LEGACY_DEFAULT_LOGO_URLS.has(trimmed)) {
    return APP_CONFIG.defaultLogoUrl;
  }
  return trimmed;
}

export function toBengaliDigits(input: string | number): string {
  const map: Record<string, string> = {
    '0': '০',
    '1': '১',
    '2': '২',
    '3': '৩',
    '4': '৪',
    '5': '৫',
    '6': '৬',
    '7': '৭',
    '8': '৮',
    '9': '৯',
  };
  return String(input).replace(/[0-9]/g, (d) => map[d] ?? d);
}

export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: '1m',
    days: 30,
    priceBdt: 80,
    labelBn: '১ মাস',
    labelEn: '1 Month',
    durationBn: '৩০ দিন',
    durationEn: '30 days',
  },
  {
    id: '3m',
    days: 90,
    priceBdt: 200,
    labelBn: '৩ মাস',
    labelEn: '3 Months',
    durationBn: '৯০ দিন',
    durationEn: '90 days',
    badgeBn: 'জনপ্রিয়',
    badgeEn: 'Popular',
  },
  {
    id: '6m',
    days: 180,
    priceBdt: 450,
    labelBn: '৬ মাস',
    labelEn: '6 Months',
    durationBn: '১৮০ দিন',
    durationEn: '180 days',
  },
  {
    id: '1y',
    days: 365,
    priceBdt: 800,
    labelBn: '১ বছর',
    labelEn: '1 Year',
    durationBn: '৩৬৫ দিন',
    durationEn: '365 days',
    badgeBn: 'সেরা সাশ্রয়',
    badgeEn: 'Best Value',
  },
];

export function getEffectivePlans(settings?: Partial<AppSettings> | null): SubscriptionPlan[] {
  const priceMap: Record<SubscriptionPlan['id'], number> = {
    '1m': Number.isFinite(Number(settings?.price1m)) && Number(settings?.price1m) > 0 ? Math.round(Number(settings!.price1m)) : 80,
    '3m': Number.isFinite(Number(settings?.price3m)) && Number(settings?.price3m) > 0 ? Math.round(Number(settings!.price3m)) : 200,
    '6m': Number.isFinite(Number(settings?.price6m)) && Number(settings?.price6m) > 0 ? Math.round(Number(settings!.price6m)) : 450,
    '1y': Number.isFinite(Number(settings?.price1y)) && Number(settings?.price1y) > 0 ? Math.round(Number(settings!.price1y)) : 800,
  };
  const daysMap: Record<SubscriptionPlan['id'], number> = {
    '1m': Number.isFinite(Number(settings?.days1m)) && Number(settings?.days1m) > 0 ? Math.round(Number(settings!.days1m)) : 30,
    '3m': Number.isFinite(Number(settings?.days3m)) && Number(settings?.days3m) > 0 ? Math.round(Number(settings!.days3m)) : 90,
    '6m': Number.isFinite(Number(settings?.days6m)) && Number(settings?.days6m) > 0 ? Math.round(Number(settings!.days6m)) : 180,
    '1y': Number.isFinite(Number(settings?.days1y)) && Number(settings?.days1y) > 0 ? Math.round(Number(settings!.days1y)) : 365,
  };
  return SUBSCRIPTION_PLANS.map((plan) => {
    const days = daysMap[plan.id];
    return {
      ...plan,
      days,
      priceBdt: priceMap[plan.id],
      durationBn: `${toBengaliDigits(days)} দিন`,
      durationEn: `${days} days`,
    };
  });
}

export function normalizeWhatsappDigits(raw?: string | null): string {
  const digits = (raw || '').replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length >= 13) return digits;
  if (digits.startsWith('0') && digits.length >= 11) return `880${digits.slice(1)}`;
  return APP_CONFIG.supportWhatsappDigits;
}

export function buildWhatsappUrl(message: string, phoneOverride?: string | null): string {
  return `https://wa.me/${normalizeWhatsappDigits(phoneOverride)}?text=${encodeURIComponent(message)}`;
}

export function buildSupportMailtoUrl(subject: string, body: string, emailOverride?: string | null): string {
  const target = (emailOverride || '').trim() || APP_CONFIG.supportEmail;
  return `mailto:${target}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
