import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Download, Link2, Radio, Shield, Tv, X } from 'lucide-react';
import { APP_CONFIG, resolveBrandLogoUrl } from '../config/appConfig.ts';
import type { Lang } from '../i18n/translations.ts';
import type { AppSettings, AuthSession } from '../types/tv.ts';
import {
  adminFetch,
  getAdminBackendBaseUrl,
  getAdminDisplayOrigin,
  resolveAdminApiUrl,
  setAdminBackendBaseUrl,
} from '../utils/adminApi.ts';
import { clearAuthToken, getSavedAuthToken, saveAuthToken } from '../utils/deviceId.ts';
import { AdminPanelModal } from './AdminPanelModal.tsx';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const LS_LANG = 'ssf_tv_lang_v2';

export function StandaloneAdminApp() {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      return localStorage.getItem(LS_LANG) === 'en' ? 'en' : 'bn';
    } catch {
      return 'bn';
    }
  });
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [syncConnected, setSyncConnected] = useState(false);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [serverPanelOpen, setServerPanelOpen] = useState(false);
  const [backendDraft, setBackendDraft] = useState<string>(() => getAdminBackendBaseUrl());
  const [backendVersion, setBackendVersion] = useState(0);
  const [serverMsg, setServerMsg] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Fahim TV Admin Controller';
    const existingManifest = document.querySelector('link[rel="manifest"]');
    if (existingManifest) {
      existingManifest.setAttribute('href', '/admin-manifest.json');
    } else {
      const link = document.createElement('link');
      link.rel = 'manifest';
      link.href = '/admin-manifest.json';
      document.head.appendChild(link);
    }
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const fetchSettings = useCallback(async () => {
    try {
      const res = await adminFetch('/api/app-settings', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { settings?: AppSettings };
      if (data.settings) {
        setAppSettings({
          ...data.settings,
          brandLogoUrl: resolveBrandLogoUrl(data.settings.brandLogoUrl),
        });
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  useEffect(() => {
    void fetchSettings();
  }, [fetchSettings, backendVersion]);

  // If hosted separately without a valid backend URL yet, show the Server Link bar automatically
  useEffect(() => {
    let active = true;
    adminFetch('/api/health', { cache: 'no-store' })
      .then((r) => {
        if (!active) return;
        const ct = r.headers.get('content-type') || '';
        if (!r.ok || !ct.includes('application/json')) {
          setServerPanelOpen(true);
          setServerMsg(
            lang === 'bn'
              ? 'সংযুক্ত করতে আপনার মেইন টিভি Web Service-এর আসল Render URL এখানে বসিয়ে "সংযুক্ত করুন" চাপুন।'
              : 'Enter your live Main TV Web Service URL here and tap Connect.',
          );
        }
      })
      .catch(() => {
        if (!active) return;
        setServerPanelOpen(true);
        setServerMsg(
          lang === 'bn'
            ? 'টিভি সার্ভারের সাথে সংযোগ পাওয়া যায়নি — সঠিক Render URL বসিয়ে "সংযুক্ত করুন" চাপুন।'
            : 'Could not reach the TV server — enter the live Render URL and tap Connect.',
        );
      });
    return () => {
      active = false;
    };
  }, [backendVersion, lang]);

  // Restore saved admin token automatically on startup
  useEffect(() => {
    const token = getSavedAuthToken();
    if (!token) return;
    adminFetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
    })
      .then((r) => (r.ok ? (r.json() as Promise<AuthSession>) : null))
      .then((session) => {
        if (session && session.role === 'admin') {
          setAuthSession(session);
        }
      })
      .catch(() => {
        // Keep unauthenticated until user logs in
      });
  }, [backendVersion]);

  // Live sync status indicator via SSE from linked Main TV server
  useEffect(() => {
    if (typeof EventSource === 'undefined') return;
    const eventsUrl = resolveAdminApiUrl('/api/events');
    const es = new EventSource(eventsUrl);
    es.onopen = () => setSyncConnected(true);
    es.onerror = () => setSyncConnected(false);
    es.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as { scope?: string };
        if (msg.scope === 'connected') {
          setSyncConnected(true);
        } else if (msg.scope === 'settings') {
          void fetchSettings();
        }
      } catch {
        // Ignore malformed event
      }
    };
    return () => {
      es.close();
      setSyncConnected(false);
    };
  }, [fetchSettings, backendVersion]);

  const handleAuthenticated = useCallback((session: AuthSession) => {
    setAuthSession(session);
    saveAuthToken(session.token);
  }, []);

  const handleLogout = useCallback(() => {
    setAuthSession(null);
    clearAuthToken();
  }, []);

  const handleCopyAdminLink = async () => {
    const url = `${window.location.origin}${window.location.pathname === '/admin' ? '/admin' : ''}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const textarea = document.createElement('textarea');
      textarea.value = url;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand('copy');
      } catch {
        // Ignore clipboard fallback errors
      }
      document.body.removeChild(textarea);
    }
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  };

  const handleInstallAdminApp = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice.catch(() => null);
    setInstallPrompt(null);
  };

  const handleSaveBackendUrl = (e: FormEvent) => {
    e.preventDefault();
    const saved = setAdminBackendBaseUrl(backendDraft);
    setBackendDraft(saved);
    setBackendVersion((v) => v + 1);
    setServerMsg(
      saved
        ? lang === 'bn'
          ? `লিঙ্কড সার্ভার সেভ হয়েছে: ${saved}`
          : `Linked server saved: ${saved}`
        : lang === 'bn'
          ? 'ডিফল্ট লোকাল সার্ভারে রিসেট করা হয়েছে।'
          : 'Reset to default same-origin server.',
    );
  };

  const toggleLang = () => {
    const next: Lang = lang === 'bn' ? 'en' : 'bn';
    setLang(next);
    try {
      localStorage.setItem(LS_LANG, next);
    } catch {
      // Ignore storage failure
    }
  };

  const brandName = appSettings?.brandName || APP_CONFIG.brandName;
  const brandLogoUrl = resolveBrandLogoUrl(appSettings?.brandLogoUrl);
  const linkedTvUrl = getAdminDisplayOrigin();

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#09061B] via-[#120C32] to-[#1A0D38] text-slate-100 flex flex-col">
      {/* Standalone Linked Admin Software Header */}
      <header className="sticky top-0 z-40 border-b border-white/15 bg-[#0D0926]/95 px-3 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <img
            src={brandLogoUrl}
            alt={brandName}
            className="w-9 h-9 rounded-xl object-cover border border-amber-400/60 shrink-0 shadow-md"
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-sm sm:text-base font-extrabold text-white truncate">
                {lang === 'bn' ? 'আলাদা এডমিন কন্ট্রোল সফটওয়্যার' : 'Standalone Admin Software'}
              </h1>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${
                  syncConnected
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                }`}
              >
                <Radio className="w-2.5 h-2.5" />
                <span>{syncConnected ? (lang === 'bn' ? 'লাইভ লিংক চালু' : 'Live Sync') : '...'}</span>
              </span>
            </div>
            <p className="text-[11px] text-indigo-200/80 truncate">
              {lang === 'bn'
                ? 'মেইন টিভি অ্যাপ/APK-এর সাথে সরাসরি যুক্ত — এখান থেকে অ্যাক্টিভ ও সব পরিবর্তন নিয়ন্ত্রণ করুন'
                : `Linked live to ${brandName} — every change updates viewers & APK instantly`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => {
              setServerPanelOpen((v) => !v);
              setServerMsg(null);
            }}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 sm:px-3 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/45 text-xs font-bold text-cyan-100 whitespace-nowrap"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'সার্ভার লিংক' : 'Server Link'}</span>
          </button>
          {installPrompt && (
            <button
              type="button"
              onClick={() => void handleInstallAdminApp()}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 text-white text-xs font-bold whitespace-nowrap shadow"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'ইনস্টল অ্যাপ' : 'Install App'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleCopyAdminLink()}
            className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 sm:px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white whitespace-nowrap"
          >
            {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
            <span className="hidden sm:inline">
              {copiedLink
                ? lang === 'bn'
                  ? 'লিংক কপি হয়েছে'
                  : 'Copied'
                : lang === 'bn'
                  ? 'লিংক কপি'
                  : 'Copy Link'}
            </span>
          </button>
          <button
            type="button"
            onClick={toggleLang}
            className="inline-flex items-center justify-center min-h-[36px] px-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-cyan-200 whitespace-nowrap"
          >
            {lang === 'bn' ? 'EN' : 'বাংলা'}
          </button>
          <a
            href={linkedTvUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-110 text-slate-950 text-xs font-extrabold whitespace-nowrap shadow"
          >
            <Tv className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'মেইন টিভি অ্যাপ' : 'Open TV App'}</span>
          </a>
        </div>
      </header>

      {/* Optional Server Connection Bar for Separate Hosting */}
      {serverPanelOpen && (
        <div className="border-b border-cyan-400/30 bg-[#101835] px-3 sm:px-6 py-3">
          <form
            onSubmit={handleSaveBackendUrl}
            className="max-w-5xl mx-auto flex flex-col sm:flex-row sm:items-center gap-2.5"
          >
            <div className="flex-1 min-w-0">
              <label
                htmlFor="linked-backend-url"
                className="block text-[11px] font-bold text-cyan-200 mb-1"
              >
                {lang === 'bn'
                  ? 'মেইন টিভি সার্ভার URL (আলাদা হোস্টিং করলে Render URL দিন, একই সার্ভারে খালি রাখুন)'
                  : 'Main TV Backend Server URL (set your Render URL when hosted separately, or leave blank for same-origin)'}
              </label>
              <input
                id="linked-backend-url"
                type="url"
                value={backendDraft}
                onChange={(e) => setBackendDraft(e.target.value)}
                placeholder="https://your-main-tv-app.onrender.com"
                className="w-full px-3 py-2 rounded-xl bg-slate-950/70 border border-white/20 text-xs sm:text-sm text-white font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div className="flex items-center gap-2 shrink-0 sm:pt-5">
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-extrabold whitespace-nowrap"
              >
                {lang === 'bn' ? 'সংযুক্ত করুন' : 'Connect'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setBackendDraft('');
                  setAdminBackendBaseUrl('');
                  setBackendVersion((v) => v + 1);
                  setServerMsg(
                    lang === 'bn'
                      ? 'ডিফল্ট লোকাল সার্ভারে রিসেট হয়েছে।'
                      : 'Reset to same-origin server.',
                  );
                }}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold text-amber-200 whitespace-nowrap"
              >
                {lang === 'bn' ? 'রিসেট' : 'Reset'}
              </button>
              <button
                type="button"
                onClick={() => setServerPanelOpen(false)}
                aria-label="Close"
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </form>
          {serverMsg && (
            <p className="max-w-5xl mx-auto mt-2 text-xs font-semibold text-emerald-300">
              {serverMsg}
            </p>
          )}
        </div>
      )}

      {/* Main Full-Screen Standalone Admin Workspace */}
      <main className="flex-1 w-full px-2.5 sm:px-5 py-3 sm:py-5 flex flex-col items-center">
        <AdminPanelModal
          open={true}
          inline={true}
          onClose={() => {
            window.location.href = linkedTvUrl;
          }}
          authSession={authSession}
          onAdminAuthenticated={handleAuthenticated}
          onLogout={handleLogout}
          appSettings={appSettings}
          onDataChanged={(scopes) => {
            if (scopes.includes('settings')) {
              void fetchSettings();
            }
          }}
          lang={lang}
        />
        <p className="mt-4 text-[11px] text-indigo-200/65 flex items-center gap-1.5 text-center">
          <Shield className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>
            {lang === 'bn'
              ? `সংযুক্ত টিভি সার্ভার: ${linkedTvUrl} — এখান থেকে করা প্রতিটি পরিবর্তন সাথে সাথে লাইভ টিভি অ্যাপ ও APK-তে আপডেট হবে।`
              : `Linked TV Server: ${linkedTvUrl} — every change syncs instantly with the Live TV app & APK.`}
          </span>
        </p>
      </main>
    </div>
  );
}
