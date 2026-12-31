import { memo } from 'react';
import { Mail, MessageCircle, Phone } from 'lucide-react';
import {
  APP_CONFIG,
  buildSupportMailtoUrl,
  buildWhatsappUrl,
  getEffectivePlans,
} from '../config/appConfig.ts';
import { TRANSLATIONS, type Lang } from '../i18n/translations.ts';
import type { AppSettings } from '../types/tv.ts';

interface SupportSectionProps {
  lang: Lang;
  appSettings?: AppSettings | null;
  onOpenPlans: () => void;
}

export const SupportSection = memo(function SupportSection({
  lang,
  appSettings = null,
  onOpenPlans,
}: SupportSectionProps) {
  const t = TRANSLATIONS[lang];
  const plans = getEffectivePlans(appSettings);
  const paymentLabel =
    (appSettings?.paymentLabel || APP_CONFIG.paymentLabel).trim() || APP_CONFIG.paymentLabel;
  const whatsappDisplay =
    (appSettings?.supportWhatsapp || APP_CONFIG.supportWhatsappDisplay).trim() ||
    APP_CONFIG.supportWhatsappDisplay;
  const bkashDisplay =
    (appSettings?.bkashNumber || whatsappDisplay).trim() || whatsappDisplay;
  const helplineDisplay =
    (appSettings?.helplineNumber || APP_CONFIG.helplineDisplay).trim() ||
    APP_CONFIG.helplineDisplay;
  const helplineDigits = helplineDisplay.replace(/[^\d+]/g, '') || APP_CONFIG.helplineDisplay;
  const supportEmail =
    (appSettings?.supportEmail || APP_CONFIG.supportEmail).trim() || APP_CONFIG.supportEmail;

  const waHref = buildWhatsappUrl(
    lang === 'bn'
      ? 'আসসালামু আলাইকুম, 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 সম্পর্কে সাহায্য প্রয়োজন।'
      : 'Hello, I need support for 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥.',
    whatsappDisplay,
  );
  const mailHref = buildSupportMailtoUrl(
    '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 Support',
    'Hello Admin,\n\nI need assistance with 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥.\n',
    supportEmail,
  );

  return (
    <section
      aria-label={t.supportTitle}
      className="mt-10 pt-8 border-t border-white/15 grid grid-cols-1 lg:grid-cols-2 gap-6"
    >
      {/* Subscription Plans Summary */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1b294d]/95 via-[#182242]/95 to-[#2b1d48]/95 border border-sky-400/30 p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-lg shadow-black/25">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white">
            {t.plansTitle}
          </h2>
          <p className="text-sm text-slate-200 mt-1.5 leading-relaxed">
            {paymentLabel}:{' '}
            <span className="font-mono tabular-nums text-amber-300 font-semibold">
              {bkashDisplay}
            </span>
          </p>
          <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {plans.map((plan, idx) => {
              const cardGrads = [
                'from-sky-500/20 to-indigo-500/15 border-sky-400/35 hover:border-sky-300',
                'from-amber-500/20 to-orange-500/15 border-amber-400/35 hover:border-amber-300',
                'from-fuchsia-500/20 to-purple-500/15 border-fuchsia-400/35 hover:border-fuchsia-300',
                'from-emerald-500/20 to-teal-500/15 border-emerald-400/35 hover:border-emerald-300',
              ];
              return (
                <button
                  key={plan.id}
                  type="button"
                  onClick={onOpenPlans}
                  className={`rounded-xl bg-gradient-to-br border p-3 text-left transition-colors ${cardGrads[idx % cardGrads.length]}`}
                >
                  <p className="text-xs font-medium text-slate-200">
                    {lang === 'bn' ? plan.labelBn : plan.labelEn}
                  </p>
                  <p className="font-display text-xl font-bold text-white tabular-nums mt-0.5">
                    ৳{plan.priceBdt}
                  </p>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenPlans}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 text-sm font-bold transition-colors whitespace-nowrap shadow-md"
          >
            {t.viewPlans}
          </button>
        </div>
      </div>

      {/* Direct Support Contacts */}
      <div className="rounded-2xl bg-gradient-to-br from-[#122e38]/95 via-[#14233f]/95 to-[#1f2046]/95 border border-emerald-400/30 p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-lg shadow-black/25">
        <div>
          <h2 className="font-display text-lg sm:text-xl font-bold text-white">
            {t.supportTitle}
          </h2>
          <p className="text-sm text-slate-200 mt-1.5 leading-relaxed">
            {lang === 'bn'
              ? 'সাবস্ক্রিপশন চালু, নবায়ন অথবা যেকোনো টেকনিক্যাল সমস্যায় যেকোনো সময় নিচের হেল্পলাইন, হোয়াটসঅ্যাপ বা ইমেইলে যোগাযোগ করুন।'
              : 'For activation, renewal, or any playback issues, contact our helpline, WhatsApp, or email anytime.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 p-4 transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-emerald-400/20 flex items-center justify-center text-emerald-300 shrink-0">
              <MessageCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-emerald-200">{t.supportWhatsapp}</p>
              <p className="text-sm font-mono font-semibold tabular-nums text-white truncate mt-0.5">
                {whatsappDisplay}
              </p>
            </div>
          </a>

          <a
            href={mailHref}
            className="flex items-center gap-3 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 p-4 transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-sky-400/20 flex items-center justify-center text-sky-300 shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-sky-200">{t.supportEmail}</p>
              <p className="text-sm font-medium text-white truncate mt-0.5">
                {supportEmail}
              </p>
            </div>
          </a>

          <a
            href={`tel:${helplineDigits}`}
            className="sm:col-span-2 flex items-center justify-between gap-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 p-4 transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-amber-400/20 flex items-center justify-center text-amber-300 shrink-0">
                <Phone className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-amber-200">
                  {lang === 'bn' ? 'হেল্পলাইন (যেকোনো সময় যোগাযোগ করুন)' : 'Helpline (Contact Anytime)'}
                </p>
                <p className="text-sm sm:text-base font-mono font-bold tabular-nums text-white truncate mt-0.5">
                  {helplineDisplay}
                </p>
              </div>
            </div>
            <span className="px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 text-xs font-extrabold whitespace-nowrap shrink-0">
              {lang === 'bn' ? 'কল করুন' : 'Call Now'}
            </span>
          </a>
        </div>
      </div>
    </section>
  );
});
