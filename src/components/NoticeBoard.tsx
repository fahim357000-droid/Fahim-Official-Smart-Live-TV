import { memo, useState } from 'react';
import {
  Check,
  Copy,
  CreditCard,
  Megaphone,
  MessageCircle,
  Phone,
  Sparkles,
} from 'lucide-react';
import { APP_CONFIG, buildWhatsappUrl } from '../config/appConfig.ts';

interface NoticeTickerProps {
  bkashNumber: string;
  whatsappDisplay?: string;
  paymentLabel?: string;
  helplineNumber?: string;
  customAnnouncement?: string;
}

interface NoticeBoardProps {
  bkashNumber: string;
  whatsappDisplay?: string;
  paymentLabel?: string;
  helplineNumber?: string;
  customAnnouncement?: string;
  onOpenPlans?: () => void;
}

function extractRawDigits(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length >= 13) return `0${digits.slice(3)}`;
  return digits || APP_CONFIG.bkashRaw;
}

function formatWhatsappLinkDigits(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.startsWith('880') && digits.length >= 13) return digits;
  if (digits.startsWith('0') && digits.length >= 11) return `880${digits.slice(1)}`;
  return APP_CONFIG.supportWhatsappDigits;
}

export const NoticeTicker = memo(function NoticeTicker({
  bkashNumber,
  whatsappDisplay = APP_CONFIG.supportWhatsappDisplay,
  paymentLabel = APP_CONFIG.paymentLabel,
  helplineNumber = APP_CONFIG.helplineDisplay,
  customAnnouncement = '',
}: NoticeTickerProps) {
  const cleanBkash = bkashNumber.trim() || APP_CONFIG.bkashNumber;
  const cleanWa = whatsappDisplay.trim() || APP_CONFIG.supportWhatsappDisplay;
  const cleanPayLabel = paymentLabel.trim() || APP_CONFIG.paymentLabel;
  const cleanHelpline = helplineNumber.trim() || APP_CONFIG.helplineDisplay;
  const helplineHref = `tel:${cleanHelpline.replace(/[^\d+]/g, '') || APP_CONFIG.helplineDisplay}`;
  const waHref = buildWhatsappUrl(
    `Hello, I need help with ${cleanPayLabel} (${cleanBkash}) subscription activation.`,
    cleanWa,
  );

  const renderTickerSegments = (keyPrefix: string) => (
    <span className="inline-flex items-center gap-2.5 pr-12 shrink-0">
      <span className="text-amber-200">
        Subscribe for all premium live TV &amp; sports without buffering
      </span>
      <span className="text-amber-400" aria-hidden="true">✦</span>
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-pink-500/25 border border-pink-400/60 text-pink-100">
        <span>{cleanPayLabel}:</span>
        <span className="font-mono font-extrabold text-pink-200 tracking-wide">{cleanBkash}</span>
      </span>
      <span className="text-emerald-400" aria-hidden="true">✦</span>
      <span className="text-emerald-300">
        WhatsApp Screenshot: <span className="font-mono font-bold text-white">{cleanWa}</span>
      </span>
      <span className="text-sky-400" aria-hidden="true">✦</span>
      <span className="text-sky-200">
        Helpline (24/7): <span className="font-mono font-bold text-white">{cleanHelpline}</span>
      </span>
      {customAnnouncement && (
        <>
          <span className="text-yellow-400" aria-hidden="true">✦</span>
          <span className="text-yellow-200" key={`${keyPrefix}-custom`}>
            {customAnnouncement}
          </span>
        </>
      )}
    </span>
  );

  return (
    <div
      className="rounded-xl bg-gradient-to-r from-pink-500 via-amber-400 to-emerald-400 p-[1.5px] shadow-lg"
      role="region"
      aria-label="Premium Subscription Notice"
    >
      <div className="rounded-[10.5px] bg-gradient-to-r from-[#281136] via-[#111f3f] to-[#0e2a30] flex items-center gap-2 px-2 py-1.5 sm:px-2.5 sm:py-2 overflow-hidden">
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gradient-to-r from-rose-500 via-pink-500 to-amber-500 text-white text-[10px] sm:text-xs font-extrabold tracking-wide shrink-0 shadow-sm">
          <span className="w-1.5 h-1.5 rounded-full bg-white" aria-hidden="true" />
          <Megaphone className="w-3.5 h-3.5 shrink-0" />
          <span>NOTICE</span>
        </span>

        <div className="notice-marquee-wrapper flex-1 min-w-0">
          <div className="notice-marquee-track text-xs sm:text-[13px] font-bold">
            {renderTickerSegments('a')}
            <span aria-hidden="true" className="inline-flex shrink-0">
              {renderTickerSegments('b')}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="WhatsApp"
            title={`WhatsApp (${cleanWa})`}
            className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-400 to-green-600 hover:from-emerald-300 hover:to-green-500 text-white flex items-center justify-center transition-colors"
          >
            <MessageCircle className="w-3.5 h-3.5" />
          </a>
          <a
            href={helplineHref}
            aria-label="Call Helpline"
            title={`Helpline (${cleanHelpline})`}
            className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-400 to-blue-600 hover:from-sky-300 hover:to-blue-500 text-white flex items-center justify-center transition-colors"
          >
            <Phone className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
});

export const NoticeBoard = memo(function NoticeBoard({
  bkashNumber,
  whatsappDisplay = APP_CONFIG.supportWhatsappDisplay,
  paymentLabel = APP_CONFIG.paymentLabel,
  helplineNumber = APP_CONFIG.helplineDisplay,
  customAnnouncement = '',
  onOpenPlans,
}: NoticeBoardProps) {
  const [copied, setCopied] = useState(false);

  const cleanBkash = bkashNumber.trim() || APP_CONFIG.bkashNumber;
  const rawPayDigits = extractRawDigits(cleanBkash);
  const cleanWa = whatsappDisplay.trim() || APP_CONFIG.supportWhatsappDisplay;
  const waDigits = formatWhatsappLinkDigits(cleanWa);
  const cleanPayLabel = paymentLabel.trim() || APP_CONFIG.paymentLabel;
  const cleanHelpline = helplineNumber.trim() || APP_CONFIG.helplineDisplay;
  const helplineHref = `tel:${cleanHelpline.replace(/[^\d+]/g, '') || APP_CONFIG.helplineDisplay}`;

  const waEnHref = `https://wa.me/${waDigits}?text=${encodeURIComponent(
    `Hello, I have completed payment via ${cleanPayLabel} (${cleanBkash}) for my premium subscription. Sending my payment screenshot and User ID/Email below.`,
  )}`;

  const handleCopyNumber = async () => {
    try {
      await navigator.clipboard.writeText(rawPayDigits);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = rawPayDigits;
      textarea.setAttribute('readonly', 'true');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } catch {
        // Ignore clipboard errors on restricted webviews
      }
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  return (
    <section
      className="mt-6 rounded-2xl bg-gradient-to-r from-emerald-400 via-sky-400 to-amber-400 p-[1.5px] shadow-lg overflow-hidden"
      aria-label="Premium Subscription Notice"
    >
      <div className="rounded-[14.5px] bg-gradient-to-br from-[#0f1d30] via-[#131f3a] to-[#0d252b] p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-500 to-sky-500 text-white shrink-0">
              <Megaphone className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-amber-200 tracking-wide leading-snug">
                PREMIUM SUBSCRIPTION NOTICE
              </h2>
              <p className="text-xs text-slate-200 mt-0.5 leading-relaxed">
                Subscribe now to unlock and enjoy all premium live TV &amp; sports channels without buffering!
              </p>
            </div>
          </div>
          {onOpenPlans && (
            <button
              type="button"
              onClick={onOpenPlans}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 text-xs font-extrabold transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>View Plans</span>
            </button>
          )}
        </div>

        {customAnnouncement && (
          <div className="flex items-start gap-2 rounded-xl bg-amber-500/15 border border-amber-400/40 px-3 py-2 text-xs sm:text-[13px] text-amber-100">
            <Sparkles className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
            <p className="leading-relaxed font-medium break-words min-w-0">{customAnnouncement}</p>
          </div>
        )}

        <ol className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs sm:text-[13px] text-slate-200 leading-relaxed">
          <li className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] border border-white/10 p-3">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-amber-400/20 border border-amber-300/50 text-amber-200 font-bold text-xs shrink-0">
              1
            </span>
            <span>
              <strong className="text-amber-200">Step 1:</strong> Complete the subscription fee via{' '}
              <strong className="text-pink-200">Send Money</strong> to the {cleanPayLabel} number below.
            </span>
          </li>
          <li className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] border border-white/10 p-3">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-sky-400/20 border border-sky-300/50 text-sky-200 font-bold text-xs shrink-0">
              2
            </span>
            <span>
              <strong className="text-sky-200">Step 2:</strong> Send the payment{' '}
              <strong className="text-white">Screenshot</strong> along with your{' '}
              <strong className="text-white">User ID / Email</strong> to our WhatsApp.
            </span>
          </li>
          <li className="flex items-start gap-2.5 rounded-xl bg-white/[0.04] border border-white/10 p-3">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-emerald-400/20 border border-emerald-300/50 text-emerald-200 font-bold text-xs shrink-0">
              3
            </span>
            <span>
              <strong className="text-emerald-200">Step 3:</strong> Once the admin verifies your payment, your account
              will be <strong className="text-emerald-300">activated immediately</strong> with full access to all
              channels.
            </span>
          </li>
        </ol>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <div className="flex items-center justify-between gap-2 rounded-xl bg-pink-500/15 border border-pink-400/45 px-3 py-2.5 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <CreditCard className="w-4 h-4 text-pink-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] text-pink-200 font-semibold leading-tight truncate">
                  {cleanPayLabel}
                </p>
                <p className="font-mono text-xs sm:text-[13px] font-extrabold text-white tracking-wide truncate mt-0.5">
                  {cleanBkash}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyNumber()}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-pink-500 hover:bg-pink-400 text-white text-[11px] font-bold transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>

          <a
            href={waEnHref}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between gap-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/45 px-3 py-2.5 transition-colors min-w-0"
          >
            <div className="flex items-center gap-2 min-w-0">
              <MessageCircle className="w-4 h-4 text-emerald-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] text-emerald-200 font-semibold leading-tight truncate">
                  WhatsApp (Send Screenshot)
                </p>
                <p className="font-mono text-xs sm:text-[13px] font-extrabold text-white tracking-wide truncate mt-0.5">
                  {cleanWa}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-[11px] font-extrabold whitespace-nowrap shrink-0">
              Send
            </span>
          </a>

          <a
            href={helplineHref}
            className="flex items-center justify-between gap-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/45 px-3 py-2.5 transition-colors min-w-0"
          >
            <div className="flex items-center gap-2 min-w-0">
              <Phone className="w-4 h-4 text-sky-300 shrink-0" />
              <div className="min-w-0">
                <p className="text-[11px] text-sky-200 font-semibold leading-tight truncate">
                  Helpline (Contact Anytime)
                </p>
                <p className="font-mono text-xs sm:text-[13px] font-extrabold text-white tracking-wide truncate mt-0.5">
                  {cleanHelpline}
                </p>
              </div>
            </div>
            <span className="inline-flex items-center px-2.5 py-1.5 rounded-lg bg-sky-400 text-slate-950 text-[11px] font-extrabold whitespace-nowrap shrink-0">
              Call
            </span>
          </a>
        </div>

        {onOpenPlans && (
          <div className="sm:hidden pt-0.5">
            <button
              type="button"
              onClick={onOpenPlans}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:from-amber-300 hover:to-orange-400 text-slate-950 text-xs font-extrabold transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>View Plans</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
});
