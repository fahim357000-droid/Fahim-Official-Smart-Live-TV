import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Laptop,
  Share,
  Smartphone,
  Tv,
  X,
} from 'lucide-react';
import { APP_CONFIG, resolveBrandLogoUrl } from '../config/appConfig.ts';
import type { Lang } from '../i18n/translations.ts';
import type { DevicePlatform } from '../hooks/usePWAInstall.ts';
import type { AppSettings } from '../types/tv.ts';
import { AppUpdateModal } from './AppUpdateModal.tsx';
import colorfulDownloadBg from '../assets/images/colorful_download_bg_1798823896783.jpg';

interface DownloadAppModalProps {
  open: boolean;
  onClose: () => void;
  lang: Lang;
  isInstallable: boolean;
  isInstalled: boolean;
  detectedPlatform: DevicePlatform;
  initialPlatform?: DevicePlatform | null;
  appSettings?: AppSettings | null;
  totalChannels?: number;
  onInstall: () => Promise<'accepted' | 'dismissed' | 'unavailable'>;
  onSelectSports?: () => void;
  onSelectAll?: () => void;
}

const PLATFORM_LABELS: Record<DevicePlatform, { en: string; bn: string }> = {
  android: { en: 'Android', bn: 'Android মোবাইল' },
  tv: { en: 'Android TV', bn: 'Android টিভি' },
  pc: { en: 'Windows / PC', bn: 'ল্যাপটপ / পিসি' },
  ios: { en: 'iPhone / iPad', bn: 'iPhone / iPad' },
};

export function DownloadAppModal({
  open,
  onClose,
  lang,
  isInstallable,
  isInstalled,
  detectedPlatform,
  initialPlatform,
  appSettings,
  totalChannels = 0,
  onInstall,
  onSelectSports,
  onSelectAll,
}: DownloadAppModalProps) {
  const [selectedGuide, setSelectedGuide] = useState<DevicePlatform | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installFeedback, setInstallFeedback] = useState<'accepted' | 'dismissed' | 'unavailable' | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [previewTab, setPreviewTab] = useState<'events' | 'all'>('events');

  useEffect(() => {
    if (open) {
      setSelectedGuide(initialPlatform ?? null);
      setInstallFeedback(null);
      setCopiedUrl(false);
      setUpdateModalOpen(false);
    }
  }, [open, initialPlatform]);

  useEffect(() => {
    if (!open || updateModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, updateModalOpen, onClose]);

  if (!open) return null;

  const isBn = lang === 'bn';
  const appOriginUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const channelCountText =
    totalChannels > 0 ? totalChannels.toLocaleString() : '10,000+';
  const brandName = appSettings?.brandName || APP_CONFIG.brandName;
  const androidApkUrl = (appSettings?.androidApkUrl || '').trim();
  const androidTvApkUrl = (appSettings?.androidTvApkUrl || '').trim();
  const windowsExeUrl = (appSettings?.windowsExeUrl || '').trim();
  const iosAppUrl = (appSettings?.iosAppUrl || '').trim();

  const handleInstallAction = async (platform: DevicePlatform) => {
    if (platform === 'android' && androidApkUrl) {
      window.location.href = androidApkUrl;
      return;
    }
    if (platform === 'tv') {
      setUpdateModalOpen(true);
      return;
    }
    if (platform === 'pc' && windowsExeUrl) {
      window.location.href = windowsExeUrl;
      return;
    }
    if (platform === 'ios' && iosAppUrl) {
      window.location.href = iosAppUrl;
      return;
    }

    if (isInstallable && !isInstalled && platform !== 'ios') {
      setInstalling(true);
      setInstallFeedback(null);
      try {
        const outcome = await onInstall();
        setInstallFeedback(outcome);
        if (outcome === 'unavailable') {
          setSelectedGuide(platform);
        }
      } finally {
        setInstalling(false);
      }
      return;
    }

    setSelectedGuide((prev) => (prev === platform ? null : platform));
  };

  const handleCopyAppUrl = async () => {
    if (!appOriginUrl) return;
    try {
      await navigator.clipboard.writeText(appOriginUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2400);
    } catch {
      // Ignore clipboard failure
    }
  };

  const guidePlatform: DevicePlatform = selectedGuide ?? detectedPlatform;
  const stepsByPlatform: Record<DevicePlatform, string[]> = isBn
    ? {
        android: [
          'এই অ্যাপের লিংকটি Google Chrome ব্রাউজারে খুলুন।',
          'Chrome মেনু (⋮) থেকে "Install app" বা "Add to Home screen" সিলেক্ট করুন।',
          'ফোনের হোম স্ক্রিনে ফুলস্ক্রিন অ্যাপ আইকন চলে আসবে।',
        ],
        tv: [
          'Android TV / Smart TV-তে Chrome অথবা TV Bro ব্রাউজারে এই লিংক খুলুন।',
          'মেনু থেকে "Install app" বা "Add to Home screen" সিলেক্ট করুন।',
          'রিমোটের D-pad ও OK বাটন দিয়ে কোনো মাউস ছাড়াই ফুলস্ক্রিনে টিভি চলবে।',
        ],
        pc: [
          'পিসি বা ল্যাপটপে Chrome বা Microsoft Edge ব্রাউজারে অ্যাপটি খুলুন।',
          'Address bar-এর ডান পাশের Install আইকনে ক্লিক করুন।',
          'ডেস্কটপে আলাদা সফটওয়্যার হিসেবে ওপেন হবে।',
        ],
        ios: [
          'iPhone বা iPad-এ Safari ব্রাউজারে অ্যাপটি খুলুন।',
          'নিচের Share বাটনে ট্যাপ করুন।',
          '"Add to Home Screen" → "Add" চাপলেই ফুলস্ক্রিন অ্যাপ বসে যাবে।',
        ],
      }
    : {
        android: [
          'Open this app link in Google Chrome on your Android phone.',
          'Tap the Chrome menu (⋮) and choose "Install app".',
          'The full-screen app icon appears on your home screen.',
        ],
        tv: [
          'Open this link in Chrome or TV Bro on your Android TV / Smart TV.',
          'Choose "Install app" or "Add to Home screen" from the browser menu.',
          'Control everything with your D-pad remote — no mouse mode needed.',
        ],
        pc: [
          'Open this app in Google Chrome or Microsoft Edge on your PC.',
          'Click the Install icon on the right side of the address bar.',
          'Launch it anytime as a clean standalone desktop app.',
        ],
        ios: [
          'Open this app link in Safari on your iPhone or iPad.',
          'Tap the Share button in the Safari toolbar.',
          'Scroll to "Add to Home Screen" and tap "Add".',
        ],
      };

  const stats = [
    {
      value: channelCountText,
      label: isBn ? 'চ্যানেল' : 'Channels',
    },
    {
      value: 'HD / Auto',
      label: isBn ? 'কোয়ালিটি' : 'Stream quality',
    },
    {
      value: isBn ? 'মাল্টি-লিংক' : 'Multi-link',
      label: isBn ? 'অটো ব্যাকআপ' : 'Auto fallback',
    },
    {
      value: APP_CONFIG.appVersion,
      label: isBn ? 'অ্যাপ ভার্সন' : 'App version',
    },
    {
      value: isBn ? 'TV ও ফোন' : 'TV & phone',
      label: isBn ? 'রিমোট রেডি' : 'Remote ready',
    },
    {
      value: isBn ? 'সরাসরি' : 'Direct',
      label: isBn ? 'ইনস্টল লিংক' : 'Instant install',
    },
  ];

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-2 sm:p-4 bg-[#080d1b]/80 backdrop-blur-sm overflow-y-auto"
        role="dialog"
        aria-modal="true"
        aria-labelledby="download-app-modal-title"
        onClick={onClose}
      >
        <div
          className="relative w-full max-w-xl max-h-[94vh] p-[1.5px] rounded-[26px] bg-gradient-to-br from-[#38bdf8] via-[#a855f7] to-[#f59e0b] shadow-2xl shadow-[#060916]/80 sm:my-auto flex flex-col"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="relative w-full flex-1 min-h-0 flex flex-col rounded-[24.5px] bg-[#0d1528] overflow-hidden text-white">
          {/* Colorful Flowing Silk Wave Background Layer */}
          <img
            src={colorfulDownloadBg}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 w-full h-full object-cover object-center opacity-95"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#0d1528]/62 via-[#121034]/46 to-[#0a1020]/80"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_12%_10%,rgba(56,189,248,0.22),transparent_44%),radial-gradient(circle_at_88%_18%,rgba(168,85,247,0.22),transparent_45%),radial-gradient(circle_at_50%_94%,rgba(245,158,11,0.18),transparent_48%)]"
          />

          {/* Minimal Clean Header (matched to .app-surface-header) */}
          <div className="relative z-10 px-5 sm:px-7 py-4 border-b border-amber-400/25 flex items-center justify-between gap-3 shrink-0 bg-[#120c22]/68 backdrop-blur-md">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={resolveBrandLogoUrl(appSettings?.brandLogoUrl)}
                alt={brandName}
                className="w-8 h-8 rounded-lg object-cover border border-amber-300/55 shrink-0 shadow-sm"
              />
              <span className="font-display text-sm sm:text-base font-extrabold tracking-tight text-white truncate drop-shadow-sm">
                {brandName}
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
              className="min-h-[44px] min-w-[44px] -mr-2 rounded-xl flex items-center justify-center text-white/90 hover:text-white hover:bg-white/15 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 shrink-0"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Editorial Showcase Body */}
          <div className="relative z-10 overflow-y-auto px-5 sm:px-7 py-6 sm:py-7 space-y-6">
            {/* Hero Block */}
            <div className="space-y-3">
              <p className="text-xs font-bold tracking-wider text-amber-200 tabular-nums drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]">
                {isBn
                  ? `${channelCountText} চ্যানেল · লাইভ খেলা · Android TV, ফোন ও পিসি`
                  : `${channelCountText} channels · Live events · Android TV, phone & PC`}
              </p>

              <h2
                id="download-app-modal-title"
                className="font-display text-[32px] sm:text-[42px] font-extrabold leading-[1.06] tracking-tight text-white [text-wrap:balance] drop-shadow-[0_2px_8px_rgba(12,9,36,0.65)]"
              >
                {isBn
                  ? 'সব চ্যানেল, এক সুন্দর অ্যাপে।'
                  : 'All your channels. One beautiful app.'}
              </h2>

              <p className="text-sm sm:text-base text-white/90 leading-relaxed max-w-[46ch] drop-shadow-[0_1px_4px_rgba(12,9,36,0.75)]">
                {isBn
                  ? 'বাংলা, স্পোর্টস, সিনেমা, কার্টুন ও আন্তর্জাতিক লাইভ টিভি একসাথে — পছন্দের তালিকা, রিসেন্ট হিস্ট্রি ও প্রতিটি চ্যানেলের জন্য মাল্টি-লিংক সাপোর্টসহ।'
                  : 'Bangla, sports, movies, kids and global channels together in one fast app — with favorites, recent history and multi-link fallback for every channel.'}
              </p>
            </div>

            {/* Installed Confirmation */}
            {(isInstalled || installFeedback === 'accepted') && (
              <div className="rounded-2xl bg-[#072a28]/65 backdrop-blur-md border border-emerald-300/45 px-4 py-3 flex items-center gap-2.5 text-sm text-emerald-50 shadow-sm">
                <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0" />
                <span>
                  {isBn
                    ? 'অ্যাপটি ইতিমধ্যেই আপনার ডিভাইসে ইনস্টল করা আছে।'
                    : 'This app is already installed on your device.'}
                </span>
              </div>
            )}

            {/* Primary Stacked Download Buttons */}
            <div className="space-y-2.5">
              <button
                type="button"
                disabled={installing}
                onClick={() => void handleInstallAction('android')}
                className="w-full min-h-[54px] px-5 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-sky-500 hover:from-emerald-400 hover:via-teal-400 hover:to-sky-400 active:scale-[0.99] text-white text-base font-extrabold flex items-center justify-center gap-2.5 transition-all shadow-lg shadow-[#0a1020]/55 border border-white/25 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-sky-300/80 disabled:opacity-60"
              >
                <Smartphone className="w-5 h-5 shrink-0" />
                <span>
                  {androidApkUrl
                    ? isBn
                      ? 'ডাউনলোড Android অ্যাপ (.apk)'
                      : 'Download for Android (.apk)'
                    : isBn
                      ? 'ডাউনলোড Android অ্যাপ'
                      : 'Download for Android'}
                </span>
              </button>

              <button
                type="button"
                disabled={installing}
                onClick={() => void handleInstallAction('pc')}
                className="w-full min-h-[54px] px-5 rounded-2xl bg-gradient-to-r from-amber-500 via-amber-400 to-yellow-300 hover:from-amber-400 hover:to-yellow-200 active:scale-[0.99] text-[#1c1300] text-base font-extrabold flex items-center justify-center gap-2.5 transition-all shadow-lg shadow-[#0a1020]/50 border border-amber-100/55 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-200/85 disabled:opacity-60"
              >
                <Laptop className="w-5 h-5 shrink-0" />
                <span>
                  {windowsExeUrl
                    ? isBn
                      ? 'ডাউনলোড Windows / PC (.exe)'
                      : 'Download for PC (.exe)'
                    : isBn
                      ? 'ডাউনলোড Windows / PC'
                      : 'Download for PC'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void handleInstallAction('tv')}
                className="w-full min-h-[54px] px-5 rounded-2xl bg-[#0d1528]/72 hover:bg-[#172342]/86 active:scale-[0.99] border border-sky-300/35 backdrop-blur-md text-white text-base font-bold flex items-center justify-center gap-2.5 transition-all shadow-md shadow-[#0a1020]/45 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-400/80"
              >
                <Tv className="w-5 h-5 text-sky-300 shrink-0" />
                <span>
                  {androidTvApkUrl
                    ? isBn
                      ? 'Android TV অ্যাপ (.apk) · রিমোট রেডি'
                      : 'Android TV App (.apk) · Remote Ready'
                    : isBn
                      ? 'Android TV বিল্ড ও আপডেট স্ক্রিন'
                      : 'Android TV Build & Update'}
                </span>
              </button>

              {/* Secondary iPhone & Copy URL actions */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs sm:text-sm">
                <button
                  type="button"
                  onClick={() => void handleInstallAction('ios')}
                  className="min-h-[40px] px-2 text-white/90 hover:text-white font-semibold underline-offset-4 hover:underline transition-colors drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 rounded-lg"
                >
                  {isBn ? 'iPhone / iPad-এ ইনস্টল করুন' : 'Install on iPhone / iPad'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyAppUrl()}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 rounded-lg text-amber-100 hover:text-white font-semibold transition-colors drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                >
                  {copiedUrl ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
                  <span>
                    {copiedUrl
                      ? isBn
                        ? 'লিংক কপি হয়েছে'
                        : 'Link copied'
                      : isBn
                        ? 'লিংক কপি করুন'
                        : 'Copy app link'}
                  </span>
                </button>
              </div>
            </div>

            {/* Expandable 3-Step Install Guide (shown when tapped or PWA prompt unavailable) */}
            {selectedGuide && (
              <div className="rounded-2xl bg-[#140e33]/72 border border-white/25 backdrop-blur-md p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-white">
                    {isBn
                      ? `${PLATFORM_LABELS[guidePlatform].bn} ইনস্টল নিয়ম`
                      : `How to install on ${PLATFORM_LABELS[guidePlatform].en}`}
                  </p>
                  <button
                    type="button"
                    onClick={() => setSelectedGuide(null)}
                    className="text-xs text-cyan-200 hover:text-white px-2 py-1"
                  >
                    {isBn ? 'লুকান' : 'Hide'}
                  </button>
                </div>
                <ol className="space-y-2 text-sm text-white/95 leading-relaxed">
                  {stepsByPlatform[guidePlatform].map((step, i) => (
                    <li key={i} className="flex items-start gap-2.5">
                      <span className="font-mono tabular-nums text-amber-300 font-bold shrink-0">
                        {i + 1}.
                      </span>
                      <span>
                        {step}
                        {guidePlatform === 'ios' && i === 1 && (
                          <Share className="w-4 h-4 inline ml-1.5 text-amber-300 align-text-bottom" />
                        )}
                      </span>
                    </li>
                  ))}
                </ol>
                {appOriginUrl && guidePlatform !== 'ios' && (
                  <a
                    href={appOriginUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-300 hover:text-amber-200 pt-1"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{isBn ? 'নতুন ট্যাবে অ্যাপ খুলুন' : 'Open app in full browser'}</span>
                  </a>
                )}
              </div>
            )}

            {/* Honest 2×3 Stats Strip (Zero fake ratings or fake counts) */}
            <div className="border-t border-white/20 pt-5 grid grid-cols-3 gap-x-4 gap-y-5">
              {stats.map((stat) => (
                <div key={stat.label} className="min-w-0">
                  <p className="font-display text-lg sm:text-xl font-extrabold text-white tabular-nums leading-tight truncate drop-shadow-[0_1px_3px_rgba(12,9,36,0.75)]">
                    {stat.value}
                  </p>
                  <p className="text-[11px] sm:text-xs font-medium text-white/85 mt-1 leading-tight drop-shadow-[0_1px_2px_rgba(12,9,36,0.75)]">
                    {stat.label}
                  </p>
                </div>
              ))}
            </div>

            {/* Bottom Editorial Showcase Card (matched to --app-surface) */}
            <div className="rounded-2xl bg-[#0d1528]/72 border border-sky-300/25 backdrop-blur-md p-5 space-y-3.5 shadow-lg shadow-[#0a1020]/45">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setPreviewTab('events')}
                  className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                    previewTab === 'events'
                      ? 'bg-amber-400 text-[#1c1300]'
                      : 'bg-white/12 text-white/90 hover:text-white'
                  }`}
                >
                  {isBn ? 'লাইভ ইভেন্ট' : 'Live events'}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewTab('all')}
                  className={`min-h-[36px] px-3.5 rounded-lg text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                    previewTab === 'all'
                      ? 'bg-gradient-to-r from-sky-500 to-indigo-500 text-white'
                      : 'bg-white/12 text-white/90 hover:text-white'
                  }`}
                >
                  {isBn ? 'সব চ্যানেল' : 'All channels'}
                </button>
              </div>

              <div className="space-y-1.5">
                <h3 className="font-display text-xl sm:text-2xl font-extrabold text-white leading-tight">
                  {previewTab === 'events'
                    ? isBn
                      ? 'আজকের লাইভ খেলা ও ম্যাচ'
                      : 'Tonight on Live TV'
                    : isBn
                      ? 'দেশ ও ক্যাটাগরি অনুযায়ী সব চ্যানেল'
                      : 'Organised by country & category'}
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {previewTab === 'events'
                    ? isBn
                      ? 'ক্রিকেট, ফুটবল ও লাইভ স্পোর্টস ম্যাচের সময়সূচি এবং সরাসরি চ্যানেল এক জায়গায়।'
                      : 'Sports, Bangla favourites and movies — organised by category, ready inside the app.'
                    : isBn
                      ? 'বাংলাদেশ, ভারত, পাকিস্তানসহ বিশ্বজুড়ে ১০,০০০+ চ্যানেল দ্রুত খুঁজুন ও পছন্দে রাখুন।'
                      : 'Browse live channels by country or genre, pin favorites, and switch effortlessly with your TV remote.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (previewTab === 'events' && onSelectSports) {
                      onSelectSports();
                    } else if (onSelectAll) {
                      onSelectAll();
                    }
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-bold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <Download className="w-4 h-4 text-emerald-300" />
                  <span>
                    {previewTab === 'events'
                      ? isBn
                        ? 'খেলার সূচি দেখুন'
                        : 'Open match fixtures'
                      : isBn
                        ? 'চ্যানেল তালিকা দেখুন'
                        : 'Browse all channels'}
                  </span>
                </button>
              </div>
            </div>
          </div>
          </div>
        </div>
      </div>

      {/* TV-Remote-Friendly Build / Update Dialog */}
      <AppUpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        lang={lang}
        apkUrl={androidTvApkUrl || androidApkUrl}
        platformLabel="Android TV"
        isInstallable={isInstallable}
        onInstallApp={onInstall}
      />
    </>
  );
}
