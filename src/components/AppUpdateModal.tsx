import { useEffect, useRef } from 'react';
import { Download, MonitorSmartphone, X } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig.ts';
import type { Lang } from '../i18n/translations.ts';

interface AppUpdateModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  apkUrl?: string;
  platformLabel: string;
  isInstallable: boolean;
  onInstallApp: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
}

export function AppUpdateModal({
  open,
  onClose,
  lang,
  apkUrl,
  platformLabel,
  isInstallable,
  onInstallApp,
}: AppUpdateModalProps) {
  const primaryRef = useRef<HTMLElement | null>(null);
  const secondaryRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      primaryRef.current?.focus();
    }, 60);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Backspace') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        secondaryRef.current?.focus();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        primaryRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  const isBn = lang === 'bn';
  const hasApk = Boolean(apkUrl && apkUrl.trim());
  const version = APP_CONFIG.appVersion;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 sm:p-6 bg-[#04080e]/90 backdrop-blur-sm overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-update-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl bg-gradient-to-br from-[#0e1a26] via-[#0a131c] to-[#070d14] border border-white/15 shadow-2xl p-6 sm:p-8 lg:p-10 text-white relative"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
          className="absolute top-4 right-4 min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/10 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="grid grid-cols-1 md:grid-cols-[1.45fr_0.95fr] gap-6 md:gap-8 items-start">
          {/* Left Content Column */}
          <div className="space-y-5 min-w-0">
            <p className="text-xs font-semibold tracking-wider text-slate-300">
              {hasApk
                ? isBn
                  ? 'আপডেট প্রস্তুত · ঐচ্ছিক'
                  : 'Update available · Optional'
                : isBn
                  ? 'স্মার্ট টিভি বিল্ড · ইনস্টল গাইড'
                  : 'Smart TV build · Direct install'}
            </p>

            <h2
              id="app-update-modal-title"
              className="font-display text-3xl sm:text-4xl font-bold leading-[1.08] tracking-tight text-white [text-wrap:balance]"
            >
              {isBn
                ? `ভার্সন ${version} এখন ইনস্টলের জন্য প্রস্তুত।`
                : `Version ${version} is ready to install.`}
            </h2>

            <p className="text-sm sm:text-base text-slate-200 leading-relaxed max-w-[48ch]">
              {isBn
                ? `নতুন ভার্সন ${version}: চ্যানেল আরও দ্রুত চালু হয়, একটি লিংক না চললে নিজে থেকেই পরেরটিতে যায়। নতুন: টিভি রিমোট দিয়ে মাউস ছাড়াই সব চ্যানেল ও ক্যাটাগরি নির্বাচন, HD/Auto কোয়ালিটি বাছাই, এবং ফুলস্ক্রিন স্মার্ট টিভি ভিউ।`
                : `Version ${version} brings faster channel loading, automatic fallback when a stream stalls, full D-pad TV remote control without mouse mode, and clean HD/Auto quality switching.`}
            </p>

            {/* Primary TV-Remote-Focusable Action Buttons */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {hasApk ? (
                <a
                  ref={(el) => {
                    primaryRef.current = el;
                  }}
                  href={apkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 min-h-[52px] px-7 rounded-xl bg-[#dceefa] hover:bg-white text-[#0b1722] text-sm sm:text-base font-bold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-300/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a131c]"
                >
                  <Download className="w-5 h-5 shrink-0" />
                  <span>{isBn ? 'আপডেট ইনস্টল করুন' : 'Install update'}</span>
                </a>
              ) : (
                <button
                  ref={(el) => {
                    primaryRef.current = el;
                  }}
                  type="button"
                  onClick={() => {
                    if (isInstallable) {
                      void onInstallApp().then((res) => {
                        if (res === 'accepted') onClose();
                      });
                    } else {
                      onClose();
                    }
                  }}
                  className="inline-flex items-center justify-center gap-2 min-h-[52px] px-7 rounded-xl bg-[#dceefa] hover:bg-white text-[#0b1722] text-sm sm:text-base font-bold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-300/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a131c]"
                >
                  <MonitorSmartphone className="w-5 h-5 shrink-0" />
                  <span>
                    {isInstallable
                      ? isBn
                        ? 'অ্যাপ ইনস্টল করুন'
                        : 'Install app'
                      : isBn
                        ? 'ঠিক আছে'
                        : 'Got it'}
                  </span>
                </button>
              )}

              <button
                ref={secondaryRef}
                type="button"
                onClick={onClose}
                className="inline-flex items-center justify-center min-h-[52px] px-6 rounded-xl bg-transparent hover:bg-white/10 border border-white/25 text-white text-sm sm:text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a131c]"
              >
                {isBn ? 'এখন না' : 'Not now'}
              </button>
            </div>

            <div className="pt-2 space-y-2">
              <p className="text-xs font-medium text-slate-300 tabular-nums">
                {hasApk
                  ? isBn
                    ? `APK · ভার্সন ${version} · সরাসরি সার্ভার থেকে`
                    : `APK · Version ${version} · Direct from server`
                  : isBn
                    ? `ভার্সন ${version} · সরাসরি ওয়েব অ্যাপ ইনস্টল`
                    : `Version ${version} · Direct browser install`}
              </p>

              <div className="flex items-center gap-4 text-xs text-slate-400">
                <span>{isBn ? 'OK · নির্বাচন' : 'OK · choose'}</span>
                <span aria-hidden="true">·</span>
                <span>{isBn ? 'BACK · ফিরে যান' : 'BACK · skip'}</span>
              </div>
            </div>
          </div>

          {/* Right Illustration & Build Summary Column */}
          <div className="space-y-4">
            <div className="rounded-xl bg-[#192836]/80 border border-white/12 p-5 flex items-center justify-center aspect-[16/9]">
              <svg
                viewBox="0 0 220 110"
                className="w-full h-full max-w-[200px]"
                aria-hidden="true"
              >
                <rect
                  x="26"
                  y="14"
                  width="168"
                  height="74"
                  rx="8"
                  fill="#0c1722"
                  stroke="#5b84a4"
                  strokeWidth="2.5"
                />
                <rect x="38" y="24" width="144" height="54" rx="4" fill="#132535" />
                <line x1="88" y1="96" x2="132" y2="96" stroke="#5b84a4" strokeWidth="3" strokeLinecap="round" />
                <line x1="110" y1="88" x2="110" y2="96" stroke="#5b84a4" strokeWidth="3" />
                <circle cx="110" cy="51" r="18" fill="#10b981" fillOpacity="0.18" stroke="#34d399" strokeWidth="2" />
                <path
                  d="M110 41v16m0 0-6-6m6 6 6-6"
                  stroke="#6ee7b7"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  fill="none"
                />
                <circle cx="62" cy="36" r="3" fill="#fbbf24" />
                <circle cx="158" cy="66" r="2.5" fill="#38bdf8" />
              </svg>
            </div>

            <div className="rounded-xl bg-[#13202c]/85 border border-white/12 p-4 space-y-3">
              <p className="text-xs font-semibold tracking-wider text-slate-300">
                {isBn ? 'বিল্ড তথ্য' : 'Build'}
              </p>
              <dl className="divide-y divide-white/10 text-sm">
                <div className="flex items-center justify-between py-2 first:pt-0">
                  <dt className="text-slate-300">{isBn ? 'ভার্সন' : 'Version'}</dt>
                  <dd className="font-mono tabular-nums text-white font-semibold">{version}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-300">{isBn ? 'ডিভাইস' : 'Platform'}</dt>
                  <dd className="text-white font-medium">{platformLabel}</dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-slate-300">{isBn ? 'রিমোট' : 'Control'}</dt>
                  <dd className="text-emerald-300 font-medium">
                    {isBn ? 'D-Pad রেডি' : 'D-Pad ready'}
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2 last:pb-0">
                  <dt className="text-slate-300">{isBn ? 'ইনস্টল' : 'Source'}</dt>
                  <dd className="text-white font-medium">
                    {hasApk
                      ? isBn
                        ? 'সরাসরি APK'
                        : 'Direct APK'
                      : isBn
                        ? 'ওয়েব অ্যাপ'
                        : 'Web app'}
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-slate-300 leading-relaxed pt-1">
                {hasApk
                  ? isBn
                    ? 'ডাউনলোড হয়ে গেলে টিভি বা ফোনের ইনস্টলার নিজে থেকেই খুলবে।'
                    : 'Downloads directly on your device; the installer opens when ready.'
                  : isBn
                    ? 'এডমিন প্যানেলে .apk লিংক যুক্ত করলেই এখানে সরাসরি APK ডাউনলোড বাটন চালু হবে।'
                    : 'Once an .apk link is saved in Admin Settings, direct APK download appears here.'}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
