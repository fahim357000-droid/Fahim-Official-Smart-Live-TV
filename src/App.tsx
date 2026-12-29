import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpToLine,
  ArrowDownToLine,
  Check,
  Clapperboard,
  Clock,
  Compass,
  Download,
  Film,
  Globe,
  GripVertical,
  Heart,
  Laugh,
  LogOut,
  Megaphone,
  MessageCircle,
  Moon,
  Music,
  Newspaper,
  Phone,
  Plus,
  RotateCcw,
  Search,
  Shield,
  Smartphone,
  Smile,
  Sparkles,
  Trophy,
  Tv,
  UserCheck,
  X,
} from 'lucide-react';
import floralFruitBg from './assets/images/floral_fruit_bg_fast.webp';
import { ChannelLogo } from './components/ChannelLogo.tsx';
import { CountrySidebar } from './components/CountrySidebar.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { SupportSection } from './components/SupportSection.tsx';
import { VideoPlayer } from './components/VideoPlayer.tsx';

const AddPlaylistModal = lazy(() =>
  import('./components/AddPlaylistModal.tsx').then((m) => ({ default: m.AddPlaylistModal })),
);
const AdminPanelModal = lazy(() =>
  import('./components/AdminPanelModal.tsx').then((m) => ({ default: m.AdminPanelModal })),
);
const DownloadAppModal = lazy(() =>
  import('./components/DownloadAppModal.tsx').then((m) => ({ default: m.DownloadAppModal })),
);
const LiveSportsSchedule = lazy(() =>
  import('./components/LiveSportsSchedule.tsx').then((m) => ({ default: m.LiveSportsSchedule })),
);
const SubscriptionModal = lazy(() =>
  import('./components/SubscriptionModal.tsx').then((m) => ({ default: m.SubscriptionModal })),
);
import { APP_CONFIG, buildWhatsappUrl, resolveBrandLogoUrl } from './config/appConfig.ts';
import { usePWAInstall, type DevicePlatform } from './hooks/usePWAInstall.ts';
import { TRANSLATIONS, type Lang } from './i18n/translations.ts';
import type { AppSettings, AuthSession, CatalogResponse, CategorySummary, CountrySummary, SportsFixture, TvChannel } from './types/tv.ts';
import {
  clearAuthToken,
  getSavedAuthToken,
  getSavedDeviceMac,
  saveAuthToken,
  saveDeviceMac,
} from './utils/deviceId.ts';
import { VERIFIED_PRIORITY_CHANNELS } from './config/fallbackChannels.ts';

const LS_FAVORITES = 'ssf_tv_favorites_v1';
const LS_RECENT = 'ssf_tv_recent_v1';
const LS_CUSTOM = 'ssf_tv_custom_v1';
const LS_LANG = 'ssf_tv_lang_v2';
const LS_CHANNEL_ORDER = 'ssf_tv_channel_order_v1';
const LS_ADMIN_HINT = 'ssf_tv_admin_hint_v1';

function hasAdminHint(): boolean {
  try {
    return localStorage.getItem(LS_ADMIN_HINT) === '1';
  } catch {
    return false;
  }
}

function setAdminHint(enabled: boolean): void {
  try {
    if (enabled) {
      localStorage.setItem(LS_ADMIN_HINT, '1');
    } else {
      localStorage.removeItem(LS_ADMIN_HINT);
    }
  } catch {
    // Ignore storage errors
  }
}

type FirebaseBundle = {
  auth: typeof import('./firebase.ts').auth;
  getFreshIdToken: typeof import('./firebase.ts').getFreshIdToken;
  isVerifiedGoogleUser: typeof import('./firebase.ts').isVerifiedGoogleUser;
  signOutCloudAdmin: typeof import('./firebase.ts').signOutCloudAdmin;
  waitForAuthReady: typeof import('./firebase.ts').waitForAuthReady;
  onAuthStateChanged: typeof import('firebase/auth').onAuthStateChanged;
};

let firebaseBundlePromise: Promise<FirebaseBundle> | null = null;
function loadFirebaseBundle(): Promise<FirebaseBundle> {
  if (!firebaseBundlePromise) {
    firebaseBundlePromise = Promise.all([
      import('./firebase.ts'),
      import('firebase/auth'),
    ]).then(([fb, fbAuth]) => ({
      auth: fb.auth,
      getFreshIdToken: fb.getFreshIdToken,
      isVerifiedGoogleUser: fb.isVerifiedGoogleUser,
      signOutCloudAdmin: fb.signOutCloudAdmin,
      waitForAuthReady: fb.waitForAuthReady,
      onAuthStateChanged: fbAuth.onAuthStateChanged,
    }));
  }
  return firebaseBundlePromise;
}

let cloudSyncPromise: Promise<typeof import('./utils/cloudSync.ts')> | null = null;
function loadCloudSync() {
  if (!cloudSyncPromise) {
    cloudSyncPromise = import('./utils/cloudSync.ts');
  }
  return cloudSyncPromise;
}

function applyChannelOrder(list: TvChannel[], order: string[]): TvChannel[] {
  if (order.length === 0) return list;
  const orderMap = new Map<string, number>();
  order.forEach((id, idx) => orderMap.set(id, idx));
  return [...list].sort((a, b) => {
    const aIdx = orderMap.get(a.id);
    const bIdx = orderMap.get(b.id);
    if (aIdx !== undefined && bIdx !== undefined) return aIdx - bIdx;
    if (aIdx !== undefined) return -1;
    if (bIdx !== undefined) return 1;
    return 0;
  });
}

const EXTRA_CATEGORIES = [
  'animation',
  'education',
  'lifestyle',
  'culture',
  'classic',
  'family',
  'travel',
  'cooking',
  'science',
  'outdoor',
  'general',
];

const QUICK_COUNTRIES = [
  { code: 'ALL', flag: '🌍', labelEn: 'Global', labelBn: 'সব দেশ' },
  { code: 'BD', flag: '🇧🇩', labelEn: 'Bangladesh', labelBn: 'বাংলাদেশ' },
  { code: 'IN', flag: '🇮🇳', labelEn: 'India', labelBn: 'ভারত' },
  { code: 'PK', flag: '🇵🇰', labelEn: 'Pakistan', labelBn: 'পাকিস্তান' },
  { code: 'US', flag: '🇺🇸', labelEn: 'USA', labelBn: 'আমেরিকা' },
  { code: 'GB', flag: '🇬🇧', labelEn: 'UK', labelBn: 'যুক্তরাজ্য' },
  { code: 'SA', flag: '🇸🇦', labelEn: 'Saudi', labelBn: 'সৌদি আরব' },
  { code: 'AE', flag: '🇦🇪', labelEn: 'UAE', labelBn: 'দুবাই' },
  { code: 'TR', flag: '🇹🇷', labelEn: 'Turkey', labelBn: 'তুরস্ক' },
  { code: 'CA', flag: '🇨🇦', labelEn: 'Canada', labelBn: 'কানাডা' },
];

function loadStoredArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function getDaysLeft(expiresAt: number): number {
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / (24 * 60 * 60 * 1000)));
}

function formatTrialCountdown(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function TrialCountdownText({ label, expiresAt }: { label: string; expiresAt: number }) {
  const [remainingSec, setRemainingSec] = useState(() =>
    Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)),
  );
  useEffect(() => {
    const tick = () => {
      setRemainingSec(Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);
  return (
    <span>
      {label} · {formatTrialCountdown(remainingSec)}
    </span>
  );
}

export default function App() {
  const [lang, setLang] = useState<Lang>(() => {
    try {
      const saved = localStorage.getItem(LS_LANG);
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });
  const t = TRANSLATIONS[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  // In-memory session token (never stored in localStorage/sessionStorage)
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [expiredNotice, setExpiredNotice] = useState(false);
  const [startingTrial, setStartingTrial] = useState(false);
  const [trialError, setTrialError] = useState<string | null>(null);
  const [trialExpiredNotice, setTrialExpiredNotice] = useState(false);

  const [channels, setChannels] = useState<TvChannel[]>(() =>
    VERIFIED_PRIORITY_CHANNELS.slice(0, 24).map((c) => ({ ...c, streams: [] })),
  );
  const [countries, setCountries] = useState<CountrySummary[]>([]);
  const [catalogCategories, setCatalogCategories] = useState<CategorySummary[]>([]);
  const [totalCatalogChannels, setTotalCatalogChannels] = useState<number>(
    VERIFIED_PRIORITY_CHANNELS.length,
  );
  const [totalFiltered, setTotalFiltered] = useState<number>(VERIFIED_PRIORITY_CHANNELS.length);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(1);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const [selectedCountry, setSelectedCountry] = useState<string>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('country')?.toUpperCase() || 'ALL';
  });
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'catalog' | 'favorites'>('catalog');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [favorites, setFavorites] = useState<TvChannel[]>(() =>
    loadStoredArray<TvChannel>(LS_FAVORITES).map((c) => (c.isCustom ? c : { ...c, streams: [] })),
  );
  const [recentChannels, setRecentChannels] = useState<TvChannel[]>(() =>
    loadStoredArray<TvChannel>(LS_RECENT).map((c) => (c.isCustom ? c : { ...c, streams: [] })),
  );
  const [customChannels, setCustomChannels] = useState<TvChannel[]>(() =>
    loadStoredArray<TvChannel>(LS_CUSTOM),
  );
  const [channelOrder, setChannelOrder] = useState<string[]>(() =>
    loadStoredArray<string>(LS_CHANNEL_ORDER).filter((id) => typeof id === 'string'),
  );
  const [reorderMode, setReorderMode] = useState(false);
  const [editingPosId, setEditingPosId] = useState<string | null>(null);
  const [posInput, setPosInput] = useState('');
  const [draggedChannelId, setDraggedChannelId] = useState<string | null>(null);
  const [dragOverChannelId, setDragOverChannelId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderNotice, setOrderNotice] = useState<string | null>(null);

  const [activeChannel, setActiveChannel] = useState<TvChannel | null>(() => {
    const localOrder = loadStoredArray<string>(LS_CHANNEL_ORDER).filter(
      (id) => typeof id === 'string',
    );
    const ordered = applyChannelOrder(VERIFIED_PRIORITY_CHANNELS, localOrder);
    return ordered[0] ? { ...ordered[0], streams: [] } : null;
  });

  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [downloadOpen, setDownloadOpen] = useState(false);
  const [downloadPlatform, setDownloadPlatform] = useState<DevicePlatform | null>(null);
  const openDownload = (platform?: DevicePlatform) => {
    setDownloadPlatform(platform ?? null);
    setDownloadOpen(true);
  };
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [sportsScheduleOpen, setSportsScheduleOpen] = useState(false);
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [catalogReloadTick, setCatalogReloadTick] = useState(0);
  const userManuallySelectedRef = useRef(false);

  const brandName = appSettings?.brandName || APP_CONFIG.brandName;
  const brandLogoUrl = resolveBrandLogoUrl(appSettings?.brandLogoUrl);
  const rawTagline = (appSettings?.tagline || '').trim();
  const brandTagline =
    rawTagline && !(lang === 'en' && rawTagline === 'বিশ্বব্যাপী লাইভ টিভি নেটওয়ার্ক')
      ? rawTagline
      : lang === 'en'
        ? 'Global Live TV Network'
        : 'প্রিমিয়াম লাইভ টিভি নেটওয়ার্ক';

  const pwa = usePWAInstall();

  const fetchAppSettings = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/app-settings', { cache: 'no-store' });
      if (res.ok) {
        const data = (await res.json()) as { settings: AppSettings };
        setAppSettings({
          ...data.settings,
          brandLogoUrl: resolveBrandLogoUrl(data.settings.brandLogoUrl),
        });
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    let active = true;
    let unsubSettings: (() => void) | null = null;

    void fetchAppSettings().then((loaded) => {
      if (!active || loaded) return;
      // Fallback to Firestore only when server settings endpoint is unavailable
      void loadCloudSync()
        .then((cs) => {
          if (!active) return;
          void cs.loadPublicCloudConfig().then((cloud) => {
            if (!active) return;
            if (cloud.settings) {
              setAppSettings((prev) => prev ?? cloud.settings);
            }
            if (cloud.channelOrder && cloud.channelOrder.length > 0) {
              setChannelOrder((prev) => (prev.length > 0 ? prev : cloud.channelOrder!));
            }
          });
          unsubSettings = cs.subscribeToPublicSettings((liveSettings) => {
            setAppSettings(liveSettings);
          });
        })
        .catch(() => {
          // Ignore optional cloud fallback failure
        });
    });

    return () => {
      active = false;
      unsubSettings?.();
    };
  }, [fetchAppSettings]);

  // Apply live theme preset, custom colors, font scale, and document title
  useEffect(() => {
    const root = document.documentElement;
    const preset = appSettings?.themePreset || 'midnight';
    const fontScale = appSettings?.fontScale || 'large';
    root.setAttribute('data-theme', preset);
    root.setAttribute('data-font-scale', fontScale);
    if (appSettings?.bgColorHex && /^#[0-9a-fA-F]{6}$/.test(appSettings.bgColorHex)) {
      root.style.setProperty('--app-bg-base', appSettings.bgColorHex);
      root.style.setProperty(
        '--app-bg-gradient',
        `radial-gradient(circle at 12% 8%, rgba(255,255,255,0.08), transparent 40%), linear-gradient(160deg, ${appSettings.bgColorHex} 0%, #090d1a 100%)`,
      );
    } else {
      root.style.removeProperty('--app-bg-base');
      root.style.removeProperty('--app-bg-gradient');
    }
    if (appSettings?.accentColorHex && /^#[0-9a-fA-F]{6}$/.test(appSettings.accentColorHex)) {
      root.style.setProperty('--app-accent', appSettings.accentColorHex);
    } else {
      root.style.removeProperty('--app-accent');
    }
    document.title = brandName;

    const isCustomLogo = Boolean(brandLogoUrl && brandLogoUrl !== APP_CONFIG.defaultLogoUrl);
    const iconLinks = document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]');
    iconLinks.forEach((link) => {
      if (isCustomLogo) {
        link.href = brandLogoUrl;
        if (brandLogoUrl.startsWith('data:image/')) {
          const match = /^data:(image\/[a-zA-Z0-9.+-]+);/.exec(brandLogoUrl);
          if (match) link.type = match[1];
        }
      } else {
        link.type = 'image/png';
        link.href = link.sizes.toString() === '32x32' ? '/favicon-32x32.png?v=4' : '/pwa-192x192.png?v=4';
      }
    });
    const appleTouchIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (appleTouchIcon) {
      appleTouchIcon.href = isCustomLogo ? brandLogoUrl : '/apple-touch-icon.png?v=4';
    }
    const ogImage = document.querySelector<HTMLMetaElement>('meta[property="og:image"]');
    if (ogImage) {
      ogImage.content = brandLogoUrl;
    }
    const twitterImage = document.querySelector<HTMLMetaElement>('meta[name="twitter:image"]');
    if (twitterImage) {
      twitterImage.content = brandLogoUrl;
    }
  }, [appSettings, brandName, brandLogoUrl]);

  // Sync language preference
  useEffect(() => {
    try {
      localStorage.setItem(LS_LANG, lang);
    } catch {
      // Ignore storage errors
    }
    document.documentElement.lang = lang;
  }, [lang]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Persist favorites, recent, custom (channel metadata only, never stale stream URLs or tokens)
  useEffect(() => {
    try {
      const stripped = favorites.map((c) => (c.isCustom ? c : { ...c, streams: [] }));
      localStorage.setItem(LS_FAVORITES, JSON.stringify(stripped));
    } catch {
      // Ignore
    }
  }, [favorites]);

  useEffect(() => {
    try {
      const stripped = recentChannels.map((c) => (c.isCustom ? c : { ...c, streams: [] }));
      localStorage.setItem(LS_RECENT, JSON.stringify(stripped));
    } catch {
      // Ignore
    }
  }, [recentChannels]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_CUSTOM, JSON.stringify(customChannels));
    } catch {
      // Ignore
    }
  }, [customChannels]);

  useEffect(() => {
    try {
      localStorage.setItem(LS_CHANNEL_ORDER, JSON.stringify(channelOrder));
    } catch {
      // Ignore
    }
  }, [channelOrder]);

  const autoLoginAttemptedRef = useRef(false);
  const explicitLogoutRef = useRef(false);
  const refreshInFlightRef = useRef<Promise<AuthSession | null> | null>(null);
  const lastGoogleRefreshOutcomeRef = useRef<'ok' | 'unauthorized' | 'transient' | 'no_user'>('no_user');
  const authSessionRef = useRef<AuthSession | null>(authSession);
  authSessionRef.current = authSession;

  const handleLogout = useCallback(() => {
    explicitLogoutRef.current = true;
    clearAuthToken();
    setAdminHint(false);
    if (firebaseBundlePromise) {
      void firebaseBundlePromise
        .then((fb) => fb.signOutCloudAdmin())
        .catch(() => {
          // Ignore sign-out errors
        });
    }
    setAuthSession(null);
    setExpiredNotice(false);
    setTrialError(null);
    setChannels((prev) => prev.map((c) => ({ ...c, streams: [] })));
    setActiveChannel((prev) => (prev ? { ...prev, streams: [] } : null));
  }, []);

  const handleAuthenticated = useCallback((session: AuthSession) => {
    explicitLogoutRef.current = false;
    if (session.token) {
      saveAuthToken(session.token);
    }
    if (session.role === 'admin') {
      setAdminHint(true);
    }
    if (session.role === 'device' && session.deviceMac) {
      saveDeviceMac(session.deviceMac);
    }
    setAuthSession(session);
    setExpiredNotice(false);
    setTrialError(null);
    setTrialExpiredNotice(false);
  }, []);

  const refreshAdminSessionViaGoogle = useCallback(
    async (forceRefreshToken = false): Promise<AuthSession | null> => {
      if (explicitLogoutRef.current) return null;
      if (refreshInFlightRef.current) return refreshInFlightRef.current;

      const task = (async (): Promise<AuthSession | null> => {
        try {
          const { waitForAuthReady, isVerifiedGoogleUser, getFreshIdToken } =
            await loadFirebaseBundle();
          const user = await waitForAuthReady();
          if (explicitLogoutRef.current || !isVerifiedGoogleUser(user)) {
            lastGoogleRefreshOutcomeRef.current = 'no_user';
            return null;
          }

          const attemptExchange = async (force: boolean): Promise<{
            status: number;
            session: AuthSession | null;
          }> => {
            try {
              const idToken = await getFreshIdToken(force);
              if (!idToken) return { status: 0, session: null };
              const res = await fetch('/api/admin/google-session', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ idToken }),
                cache: 'no-store',
              });
              if (!res.ok) {
                return { status: res.status, session: null };
              }
              const session = (await res.json()) as AuthSession;
              if (session && session.token && session.role === 'admin') {
                return { status: res.status, session };
              }
              return { status: res.status, session: null };
            } catch {
              return { status: 0, session: null };
            }
          };

          const isTransientStatus = (status: number) =>
            status === 0 || status === 429 || status >= 500;

          let force = forceRefreshToken;
          let result = await attemptExchange(force);
          // If cached Google ID token was stale after overnight sleep/idle, force-refresh it via Firebase refresh token
          if (!result.session && result.status === 401 && !force) {
            force = true;
            result = await attemptExchange(true);
          }

          // Retry transient cold-start/wake-up failures with backoff so next-day visits silently restore Admin
          const backoffDelays = [800, 1800, 3500];
          for (const delayMs of backoffDelays) {
            if (result.session || explicitLogoutRef.current || !isTransientStatus(result.status)) {
              break;
            }
            await new Promise((resolve) => setTimeout(resolve, delayMs));
            if (explicitLogoutRef.current) return null;
            result = await attemptExchange(true);
          }

          if (result.session && !explicitLogoutRef.current) {
            lastGoogleRefreshOutcomeRef.current = 'ok';
            handleAuthenticated(result.session);
            return result.session;
          }

          if (result.status === 403) {
            lastGoogleRefreshOutcomeRef.current = 'unauthorized';
          } else if (isTransientStatus(result.status)) {
            lastGoogleRefreshOutcomeRef.current = 'transient';
          } else {
            lastGoogleRefreshOutcomeRef.current = 'no_user';
          }
          return null;
        } catch {
          lastGoogleRefreshOutcomeRef.current = 'transient';
          return null;
        } finally {
          refreshInFlightRef.current = null;
        }
      })();

      refreshInFlightRef.current = task;
      return task;
    },
    [handleAuthenticated],
  );

  const handleSessionExpired = useCallback(() => {
    const prevRole = authSessionRef.current?.role;
    if (prevRole === 'trial') {
      clearAuthToken();
      setAuthSession(null);
      setChannels((prev) => prev.map((c) => ({ ...c, streams: [] })));
      setActiveChannel((prev) => (prev ? { ...prev, streams: [] } : null));
      setExpiredNotice(false);
      setTrialExpiredNotice(true);
      setTrialError(null);
      return;
    }

    // If an admin session hit 401 (e.g. server restarted after overnight idle), silently restore via persistent Google auth first
    if (!explicitLogoutRef.current && (prevRole === 'admin' || hasAdminHint() || firebaseBundlePromise)) {
      void refreshAdminSessionViaGoogle(true).then((restored) => {
        if (restored) return;
        // Keep current session untouched while offline or during transient cold-start/wake-up delays
        if (
          (typeof navigator !== 'undefined' && !navigator.onLine) ||
          lastGoogleRefreshOutcomeRef.current === 'transient'
        ) {
          return;
        }
        clearAuthToken();
        setAuthSession(null);
        setChannels((prev) => prev.map((c) => ({ ...c, streams: [] })));
        setActiveChannel((prev) => (prev ? { ...prev, streams: [] } : null));
        setExpiredNotice(true);
      });
      return;
    }

    clearAuthToken();
    setAuthSession(null);
    setChannels((prev) => prev.map((c) => ({ ...c, streams: [] })));
    setActiveChannel((prev) => (prev ? { ...prev, streams: [] } : null));
    if (prevRole === 'device') {
      setExpiredNotice(false);
      setTrialExpiredNotice(false);
      return;
    }
    setExpiredNotice(true);
    setSubModalOpen(true);
  }, [refreshAdminSessionViaGoogle]);

  const handleStartTrial = useCallback(async () => {
    if (startingTrial) return;
    setStartingTrial(true);
    setTrialError(null);
    setTrialExpiredNotice(false);
    try {
      const res = await fetch('/api/auth/trial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        if (body.error === 'trial_already_used') {
          setTrialError(t.trialAlreadyUsed);
        } else {
          setTrialError(t.trialFailed);
        }
        return;
      }
      const session = (await res.json()) as AuthSession;
      if (session && session.token) {
        handleAuthenticated(session);
      } else {
        setTrialError(t.trialFailed);
      }
    } catch {
      setTrialError(t.trialFailed);
    } finally {
      setStartingTrial(false);
    }
  }, [startingTrial, t.trialAlreadyUsed, t.trialFailed, handleAuthenticated]);

  // Restore saved Admin / Device session first, automatically re-authenticate via persisted Google Admin, or unlock with manual MAC Address
  useEffect(() => {
    if (autoLoginAttemptedRef.current || authSession) return;
    autoLoginAttemptedRef.current = true;

    const tryManualMacUnlock = () => {
      const mac = getSavedDeviceMac();
      if (!mac) return;
      fetch('/api/auth/device-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mac }),
      })
        .then((res) => (res.ok ? (res.json() as Promise<AuthSession>) : null))
        .then((session) => {
          if (session && session.token) {
            handleAuthenticated(session);
          }
        })
        .catch(() => {
          // Ignore silent unlock network failures
        });
    };

    const restoreSession = async () => {
      const savedToken = getSavedAuthToken();
      if (savedToken) {
        try {
          const res = await fetch('/api/auth/me', {
            headers: { Authorization: `Bearer ${savedToken}` },
            cache: 'no-store',
          });
          if (res.status === 401) {
            // Wait for Firebase Auth IndexedDB persistence before deciding the admin is signed out
            const restoredAdmin = await refreshAdminSessionViaGoogle(true);
            if (restoredAdmin) return;
            // Preserve the saved token if Google verification only hit a transient/cold-start failure
            if (lastGoogleRefreshOutcomeRef.current === 'transient') {
              return;
            }
            if (lastGoogleRefreshOutcomeRef.current !== 'unauthorized') {
              const fb = await loadFirebaseBundle().catch(() => null);
              if (fb && fb.isVerifiedGoogleUser(fb.auth.currentUser)) {
                return;
              }
            }
            clearAuthToken();
            tryManualMacUnlock();
            return;
          }
          if (res.ok) {
            const session = (await res.json()) as AuthSession;
            if (session && session.token) {
              handleAuthenticated(session);
              return;
            }
          }
        } catch {
          // Keep saved token on transient offline errors, still try persisted Google auth if admin hint present
          if (hasAdminHint()) {
            await refreshAdminSessionViaGoogle(false);
          }
          return;
        }
      }

      if (hasAdminHint()) {
        const restoredAdmin = await refreshAdminSessionViaGoogle(false);
        if (!restoredAdmin && lastGoogleRefreshOutcomeRef.current !== 'transient') {
          tryManualMacUnlock();
        }
      } else {
        tryManualMacUnlock();
      }
    };

    void restoreSession();
  }, [authSession, handleAuthenticated, refreshAdminSessionViaGoogle]);

  // Keep Admin Panel permanently signed in — only boots Firebase SDK when user is an admin or opened Admin Panel
  const shouldActivateFirebaseWatch =
    adminModalOpen || authSession?.role === 'admin' || hasAdminHint();

  useEffect(() => {
    if (!shouldActivateFirebaseWatch) return;
    let active = true;
    let unsub: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const ensureAdminFresh = async (forceCheckMe = false) => {
      if (!active || explicitLogoutRef.current) return;
      const current = authSessionRef.current;

      if (!current || current.role !== 'admin') {
        const fb = await loadFirebaseBundle().catch(() => null);
        if (!fb || !active) return;
        const user = await fb.waitForAuthReady();
        if (fb.isVerifiedGoogleUser(user) && !explicitLogoutRef.current) {
          const restored = await refreshAdminSessionViaGoogle(true);
          if (
            !restored &&
            lastGoogleRefreshOutcomeRef.current !== 'unauthorized' &&
            !retryTimer
          ) {
            retryTimer = setTimeout(() => {
              retryTimer = null;
              if (!explicitLogoutRef.current && authSessionRef.current?.role !== 'admin') {
                void refreshAdminSessionViaGoogle(true);
              }
            }, 4000);
          }
        }
        return;
      }

      if (!forceCheckMe) return;
      try {
        const res = await fetch('/api/auth/me', {
          headers: { Authorization: `Bearer ${current.token}` },
          cache: 'no-store',
        });
        if (res.status === 401) {
          await refreshAdminSessionViaGoogle(true);
        }
      } catch {
        // Ignore transient offline hiccups while keeping active admin state
      }
    };

    void loadFirebaseBundle()
      .then((fb) => {
        if (!active) return;
        unsub = fb.onAuthStateChanged(fb.auth, (fbUser) => {
          if (explicitLogoutRef.current) return;
          if (!fb.isVerifiedGoogleUser(fbUser)) return;
          if (authSessionRef.current?.role === 'admin') return;
          void ensureAdminFresh(false);
        });
      })
      .catch(() => {
        // Ignore optional Firebase load error
      });

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void ensureAdminFresh(true);
      }
    };
    const onFocusOrOnline = () => {
      void ensureAdminFresh(true);
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocusOrOnline);
    window.addEventListener('online', onFocusOrOnline);
    const keepAliveTimer = window.setInterval(() => {
      void ensureAdminFresh(true);
    }, 20 * 60 * 1000);

    return () => {
      active = false;
      unsub?.();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocusOrOnline);
      window.removeEventListener('online', onFocusOrOnline);
      window.clearInterval(keepAliveTimer);
      if (retryTimer) clearTimeout(retryTimer);
    };
  }, [shouldActivateFirebaseWatch, refreshAdminSessionViaGoogle]);

  // Handle redirect return from official bKash Tokenized Checkout callback
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const payState = params.get('payment');
    if (!payState) return;
    const orderId = params.get('orderId') || '';
    const phone = params.get('phone') || '';

    // Clean URL immediately so refreshing doesn't replay the callback check
    params.delete('payment');
    params.delete('orderId');
    params.delete('phone');
    const qs = params.toString();
    window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);

    if (payState === 'success' && orderId && phone) {
      fetch(`/api/payments/status/${encodeURIComponent(orderId)}?phone=${encodeURIComponent(phone)}`, {
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((st: { status?: string } | null) => {
          if (st?.status === 'approved') {
            return fetch('/api/auth/subscriber-login', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ phone }),
            }).then((lr) => (lr.ok ? (lr.json() as Promise<AuthSession>) : null));
          }
          setSubModalOpen(true);
          return null;
        })
        .then((session) => {
          if (session && session.token) {
            handleAuthenticated(session);
            setSubModalOpen(false);
          }
        })
        .catch(() => {
          setSubModalOpen(true);
        });
    } else if (payState === 'failed') {
      setSubModalOpen(true);
    }
  }, [handleAuthenticated]);

  // Single expiry timeout (instead of a 1-second full-App re-render interval) when trial ends
  useEffect(() => {
    if (authSession?.role !== 'trial') return;
    const msLeft = authSession.expiresAt - Date.now();
    if (msLeft <= 0) {
      handleSessionExpired();
      return;
    }
    const timer = window.setTimeout(() => {
      handleSessionExpired();
    }, msLeft + 50);
    return () => window.clearTimeout(timer);
  }, [authSession, handleSessionExpired]);

  // Periodically check live expiry/revocation for active subscribers and trusted devices
  useEffect(() => {
    if (!authSession || (authSession.role !== 'subscriber' && authSession.role !== 'device')) {
      return;
    }
    const interval = setInterval(() => {
      fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${authSession.token}` },
      })
        .then((res) => {
          if (res.status === 401) {
            handleSessionExpired();
          }
        })
        .catch(() => {
          // Ignore transient network hiccups
        });
    }, 60 * 1000);
    return () => clearInterval(interval);
  }, [authSession, handleSessionExpired]);

  // Refresh deep-linked channel once authenticated (only when explicit ?channel= URL param is provided)
  useEffect(() => {
    if (!authSession) return;
    const params = new URLSearchParams(window.location.search);
    const channelId = params.get('channel');
    if (!channelId) return;
    userManuallySelectedRef.current = true;

    fetch(`/api/channel/${encodeURIComponent(channelId)}`, {
      cache: 'no-store',
      headers: { Authorization: `Bearer ${authSession.token}` },
    })
      .then((r) => {
        if (r.status === 401) {
          handleSessionExpired();
          return null;
        }
        return r.ok ? r.json() : null;
      })
      .then((data: TvChannel | null) => {
        if (data && data.streams.length > 0) {
          setActiveChannel(data);
        }
      })
      .catch(() => {
        // Keep current channel
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authSession]);

  // Fetch catalog when filters/page/authSession change
  useEffect(() => {
    if (viewMode === 'favorites') {
      setLoadingCatalog(false);
      return;
    }

    let cancelled = false;
    const isFirstPage = page === 1;
    if (isFirstPage) {
      setLoadingCatalog(true);
    } else {
      setLoadingMore(true);
    }

    const params = new URLSearchParams({
      country: selectedCountry,
      category: selectedCategory,
      q: debouncedSearch,
      page: String(page),
      limit: '24',
    });

    const headers: HeadersInit = authSession
      ? { Authorization: `Bearer ${authSession.token}` }
      : {};

    fetch(`/api/catalog?${params.toString()}`, { cache: 'no-store', headers })
      .then((res) => {
        if (!res.ok) throw new Error('Catalog request failed');
        return res.json() as Promise<CatalogResponse>;
      })
      .then((data) => {
        if (cancelled) return;
        setCountries(data.countries);
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          setCatalogCategories(data.categories);
        }
        setTotalCatalogChannels(data.totalCatalogChannels);
        setTotalFiltered(data.total);
        setHasMore(data.hasMore);
        const serverOrder = Array.isArray(data.channelOrder) ? data.channelOrder : [];
        if (serverOrder.length > 0) {
          setChannelOrder(serverOrder);
        }

        if (isFirstPage) {
          setChannels(data.channels);
          const isUnfilteredCatalog =
            viewMode === 'catalog' &&
            selectedCountry === 'ALL' &&
            (!selectedCategory || selectedCategory === 'ALL') &&
            !debouncedSearch;
          const localStoredOrder = loadStoredArray<string>(LS_CHANNEL_ORDER).filter(
            (id) => typeof id === 'string',
          );
          const effectiveOrder = serverOrder.length > 0 ? serverOrder : localStoredOrder;
          const orderedFirstPage = applyChannelOrder(data.channels, effectiveOrder);
          const first = orderedFirstPage[0];
          const explicitDeepLink = Boolean(new URLSearchParams(window.location.search).get('channel'));

          if (orderedFirstPage.length > 0) {
            const isSameStreamList = (a: TvChannel, b: TvChannel) =>
              a.id === b.id &&
              a.streams.length === b.streams.length &&
              a.streams.every((s, idx) => s.url === b.streams[idx]?.url);

            if (isUnfilteredCatalog && !userManuallySelectedRef.current && !explicitDeepLink) {
              const targetId = effectiveOrder[0];
              if (targetId && authSession && data.streamsAuthorized && first?.id !== targetId) {
                // Custom #1 channel is outside page 1 — fetch it directly so it auto-plays on startup
                fetch(`/api/channel/${encodeURIComponent(targetId)}`, {
                  cache: 'no-store',
                  headers: { Authorization: `Bearer ${authSession.token}` },
                })
                  .then((r) => (r.ok ? (r.json() as Promise<TvChannel>) : null))
                  .then((fresh) => {
                    if (cancelled) return;
                    if (fresh && fresh.streams.length > 0) {
                      setActiveChannel((prev) =>
                        prev && isSameStreamList(prev, fresh) ? prev : fresh,
                      );
                    } else if (first) {
                      setActiveChannel((prev) =>
                        prev && isSameStreamList(prev, first) ? prev : first,
                      );
                    }
                  })
                  .catch(() => {
                    if (!cancelled && first) {
                      setActiveChannel((prev) =>
                        prev && isSameStreamList(prev, first) ? prev : first,
                      );
                    }
                  });
              } else if (first) {
                setActiveChannel((prev) => (prev && isSameStreamList(prev, first) ? prev : first));
              }
            } else if (authSession && data.streamsAuthorized) {
              setActiveChannel((prev) => {
                if (!prev) return first;
                if (prev.isCustom) return prev;
                const match = data.channels.find((c) => c.id === prev.id);
                if (match && match.streams.length > 0) {
                  return isSameStreamList(prev, match) ? prev : match;
                }
                if (prev.streams.length === 0) return first;
                return prev;
              });
            }
          }
        } else {
          setChannels((prev) => {
            const seen = new Set(prev.map((c) => c.id));
            const next = data.channels.filter((c) => !seen.has(c.id));
            return [...prev, ...next];
          });
        }
      })
      .catch(() => {
        if (!cancelled && isFirstPage) {
          setChannels(
            VERIFIED_PRIORITY_CHANNELS.slice(0, 24).map((c) =>
              authSession ? c : { ...c, streams: [] },
            ),
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoadingCatalog(false);
          setLoadingMore(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCountry, selectedCategory, debouncedSearch, page, viewMode, authSession, catalogReloadTick]);

  const selectChannel = useCallback(
    (channel: TvChannel) => {
      userManuallySelectedRef.current = true;
      if (!authSession) {
        setActiveChannel(channel);
        setSubModalOpen(true);
        return;
      }

      if (!channel.isCustom) {
        fetch(`/api/channel/${encodeURIComponent(channel.id)}`, {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${authSession.token}` },
        })
          .then((r) => {
            if (r.status === 401) {
              handleSessionExpired();
              return null;
            }
            return r.ok ? (r.json() as Promise<TvChannel>) : null;
          })
          .then((fresh) => {
            if (fresh && fresh.streams.length > 0) {
              setActiveChannel(fresh);
            } else if (channel.streams.length > 0) {
              setActiveChannel(channel);
            }
          })
          .catch(() => {
            if (channel.streams.length > 0) {
              setActiveChannel(channel);
            }
          });
      } else {
        setActiveChannel(channel);
      }

      const metaOnly = channel.isCustom ? channel : { ...channel, streams: [] };
      setRecentChannels((prev) => {
        const filtered = prev.filter((c) => c.id !== channel.id);
        return [metaOnly, ...filtered].slice(0, 12);
      });

      if (!channel.isCustom) {
        const url = new URL(window.location.href);
        url.searchParams.set('channel', channel.id);
        if (channel.country) {
          url.searchParams.set('country', channel.country);
        }
        window.history.replaceState({}, '', url.toString());
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [authSession, handleSessionExpired],
  );

  const favoriteIds = useMemo(() => new Set(favorites.map((c) => c.id)), [favorites]);

  const toggleFavorite = useCallback((channel: TvChannel) => {
    setFavorites((prev) => {
      const exists = prev.some((c) => c.id === channel.id);
      if (exists) {
        return prev.filter((c) => c.id !== channel.id);
      }
      const metaOnly = channel.isCustom ? channel : { ...channel, streams: [] };
      return [metaOnly, ...prev];
    });
  }, []);

  const displayedChannels = useMemo(() => {
    if (viewMode === 'favorites') {
      const q = debouncedSearch.toLowerCase();
      return favorites.filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.countryName.toLowerCase().includes(q),
      );
    }

    const matchingCustom =
      page === 1 && (selectedCountry === 'ALL' || selectedCountry === 'CUSTOM')
        ? customChannels.filter((c) => {
            const matchesCat =
              selectedCategory === 'ALL' || c.categories.includes(selectedCategory);
            const q = debouncedSearch.toLowerCase();
            const matchesSearch =
              !q || c.name.toLowerCase().includes(q) || c.countryName.toLowerCase().includes(q);
            return matchesCat && matchesSearch;
          })
        : [];

    return applyChannelOrder([...matchingCustom, ...channels], channelOrder);
  }, [
    viewMode,
    favorites,
    debouncedSearch,
    page,
    selectedCountry,
    selectedCategory,
    customChannels,
    channels,
    channelOrder,
  ]);

  const showOrderToast = useCallback((msg: string) => {
    setOrderNotice(msg);
    setTimeout(() => {
      setOrderNotice((cur) => (cur === msg ? null : cur));
    }, 2200);
  }, []);

  const persistOrderToServer = useCallback(
    async (nextOrder: string[]) => {
      if (authSession?.role !== 'admin' || !authSession.token) {
        showOrderToast(
          lang === 'bn' ? 'এই ডিভাইসে সাজানো হয়েছে' : 'Saved on this device',
        );
        return;
      }
      setSavingOrder(true);
      try {
        const res = await fetch('/api/admin/channel-order', {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authSession.token}`,
          },
          body: JSON.stringify({ order: nextOrder }),
        });
        if (res.status === 401) {
          handleSessionExpired();
          return;
        }
        if (res.ok) {
          showOrderToast(
            lang === 'bn' ? 'সব ডিভাইসে সেভ হয়েছে' : 'Saved for all devices',
          );
        }
      } catch {
        // Local order already saved
      } finally {
        setSavingOrder(false);
      }
    },
    [authSession, handleSessionExpired, lang, showOrderToast],
  );

  const moveChannelToIndex = useCallback(
    (channelId: string, rawTargetIndex: number) => {
      const currentIds = displayedChannels.map((c) => c.id);
      const fromIdx = currentIds.indexOf(channelId);
      if (fromIdx === -1 || currentIds.length < 2) return;
      const toIdx = Math.max(0, Math.min(currentIds.length - 1, rawTargetIndex));
      if (fromIdx === toIdx) return;

      if (viewMode === 'favorites') {
        setFavorites((prev) => {
          const next = [...prev];
          const src = next.findIndex((c) => c.id === channelId);
          if (src === -1) return prev;
          const [moved] = next.splice(src, 1);
          const targetChannelId = currentIds[toIdx];
          let dst = next.findIndex((c) => c.id === targetChannelId);
          if (dst === -1) {
            dst = toIdx >= currentIds.length - 1 ? next.length : 0;
          } else if (toIdx > fromIdx) {
            dst += 1;
          }
          next.splice(dst, 0, moved);
          return next;
        });
        showOrderToast(lang === 'bn' ? 'পছন্দের তালিকা আপডেট হয়েছে' : 'Favorites reordered');
        return;
      }

      const reorderedVisible = [...currentIds];
      const [movedId] = reorderedVisible.splice(fromIdx, 1);
      reorderedVisible.splice(toIdx, 0, movedId);

      // Keep any previously ordered IDs not currently on screen after the visible reordered slice
      const visibleSet = new Set(reorderedVisible);
      const preservedOthers = channelOrder.filter((id) => !visibleSet.has(id));
      const nextOrder = [...reorderedVisible, ...preservedOthers].slice(0, 500);

      setChannelOrder(nextOrder);
      void persistOrderToServer(nextOrder);
      if (toIdx === 0) {
        const movedChannel = displayedChannels.find((c) => c.id === movedId);
        if (movedChannel) {
          userManuallySelectedRef.current = false;
          // Clear any stale ?channel= URL param so refreshing opens the new #1 channel automatically
          const cleanUrl = new URL(window.location.href);
          if (cleanUrl.searchParams.has('channel') || cleanUrl.searchParams.has('country')) {
            cleanUrl.searchParams.delete('channel');
            cleanUrl.searchParams.delete('country');
            window.history.replaceState({}, '', cleanUrl.toString());
          }
          if (authSession && !movedChannel.isCustom && movedChannel.streams.length === 0) {
            fetch(`/api/channel/${encodeURIComponent(movedChannel.id)}`, {
              cache: 'no-store',
              headers: { Authorization: `Bearer ${authSession.token}` },
            })
              .then((r) => (r.ok ? (r.json() as Promise<TvChannel>) : null))
              .then((fresh) => {
                if (fresh && fresh.streams.length > 0) {
                  setActiveChannel(fresh);
                } else {
                  setActiveChannel(movedChannel);
                }
              })
              .catch(() => setActiveChannel(movedChannel));
          } else {
            setActiveChannel(movedChannel);
          }
          showOrderToast(
            lang === 'bn'
              ? `"${movedChannel.name}" এখন #১ — অ্যাপ খুললেই এটি চালু হবে!`
              : `"${movedChannel.name}" is now #1 — auto-plays on launch!`,
          );
        }
      }
    },
    [displayedChannels, viewMode, channelOrder, authSession, persistOrderToServer, showOrderToast, lang],
  );

  const handleResetOrder = useCallback(() => {
    setChannelOrder([]);
    setEditingPosId(null);
    void persistOrderToServer([]);
    showOrderToast(lang === 'bn' ? 'ডিফল্ট ক্রমে ফিরে গেছে' : 'Order reset to default');
  }, [persistOrderToServer, showOrderToast, lang]);

  const commitPositionJump = useCallback(
    (channelId: string) => {
      const num = parseInt(posInput, 10);
      if (Number.isFinite(num)) {
        moveChannelToIndex(channelId, num - 1);
      }
      setEditingPosId(null);
      setPosInput('');
    },
    [posInput, moveChannelToIndex],
  );

  const activeIndex = useMemo(
    () => (activeChannel ? displayedChannels.findIndex((c) => c.id === activeChannel.id) : -1),
    [displayedChannels, activeChannel],
  );

  const handlePrevChannel = () => {
    if (displayedChannels.length === 0) return;
    if (activeIndex > 0) {
      selectChannel(displayedChannels[activeIndex - 1]);
    } else {
      selectChannel(displayedChannels[displayedChannels.length - 1]);
    }
  };

  const handleNextChannel = () => {
    if (displayedChannels.length === 0) return;
    if (activeIndex >= 0 && activeIndex + 1 < displayedChannels.length) {
      selectChannel(displayedChannels[activeIndex + 1]);
    } else {
      selectChannel(displayedChannels[0]);
    }
  };

  const handleSelectChannelByNumber = (num: number): boolean => {
    const idx = Math.floor(num) - 1;
    if (idx >= 0 && idx < displayedChannels.length) {
      selectChannel(displayedChannels[idx]);
      return true;
    }
    return false;
  };

  const getChannelNameByNumber = (num: number): string | null => {
    const idx = Math.floor(num) - 1;
    if (idx >= 0 && idx < displayedChannels.length) {
      return displayedChannels[idx].name;
    }
    return null;
  };

  const resetFilters = () => {
    setViewMode('catalog');
    setSelectedCountry('ALL');
    setSelectedCategory('ALL');
    setSearchInput('');
    setDebouncedSearch('');
    setPage(1);
  };

  const applyQuickNav = (
    mode: 'all' | 'bd' | 'sports' | 'news' | 'favorites',
  ) => {
    setPage(1);
    if (mode === 'all') {
      setViewMode('catalog');
      setSelectedCountry('ALL');
      setSelectedCategory('ALL');
    } else if (mode === 'bd') {
      setViewMode('catalog');
      setSelectedCountry('BD');
      setSelectedCategory('ALL');
    } else if (mode === 'sports') {
      setViewMode('catalog');
      setSelectedCountry('ALL');
      setSelectedCategory('sports');
    } else if (mode === 'news') {
      setViewMode('catalog');
      setSelectedCountry('ALL');
      setSelectedCategory('news');
    } else if (mode === 'favorites') {
      setViewMode('favorites');
    }
  };

  const categoryCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of catalogCategories) {
      map.set(c.id.toLowerCase(), c.count);
    }
    return map;
  }, [catalogCategories]);

  const selectHub = (hubId: string) => {
    setPage(1);
    setSearchInput('');
    setDebouncedSearch('');
    if (hubId === 'favorites') {
      setViewMode('favorites');
      return;
    }
    setViewMode('catalog');
    setSelectedCountry('ALL');
    setSelectedCategory(hubId);
  };

  const scrollToDirectory = () => {
    document.getElementById('channel-directory')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleWatchLiveMatch = useCallback(
    async (match: SportsFixture) => {
      // Switch catalog filter to sports silently and close the fixture drawer so the live player is immediately front & center
      setSportsScheduleOpen(false);
      setViewMode('catalog');
      setSelectedCountry('ALL');
      setSelectedCategory('sports');
      setSearchInput('');
      setDebouncedSearch('');
      setPage(1);

      const pickBestChannel = (list: TvChannel[]): TvChannel | null => {
        if (list.length === 0) return null;
        const keywords =
          match.sport === 'cricket'
            ? ['t sports', 'gazi tv', 'gtv', 'a sports', 'ptv sports', 'willow', 'star sports', 'sony sports', 'ten sports', 'dd sports']
            : match.sport === 'football'
              ? ['bein', 'sky sports', 'tnt sports', 'sony sports', 't sports', 'a sports', 'espn', 'eurosport', 'dd sports', 'gazi tv']
              : ['espn', 'nba', 'bein', 'sky sports', 't sports', 'a sports', 'dd sports'];

        const sportsOnly = list.filter((c) => c.categories.includes('sports'));
        const pool = sportsOnly.length > 0 ? sportsOnly : list;

        for (const kw of keywords) {
          const hit = pool.find((c) => c.name.toLowerCase().includes(kw));
          if (hit) return hit;
        }
        return pool[0] ?? null;
      };

      let candidate: TvChannel | null = null;
      try {
        const headers: HeadersInit = authSession
          ? { Authorization: `Bearer ${authSession.token}` }
          : {};
        const res = await fetch('/api/catalog?country=ALL&category=sports&q=&page=1&limit=60', {
          cache: 'no-store',
          headers,
        });
        if (res.ok) {
          const data = (await res.json()) as CatalogResponse;
          candidate = pickBestChannel(data.channels);
        }
      } catch {
        // Fallback to currently loaded list
      }

      if (!candidate) {
        candidate = pickBestChannel(channels) ?? pickBestChannel(VERIFIED_PRIORITY_CHANNELS);
      }

      if (candidate) {
        selectChannel(candidate);
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [authSession, channels, selectChannel],
  );

  const hubPrimaryItems = [
    {
      id: 'ALL',
      label: lang === 'bn' ? 'সব লাইভ চ্যানেল' : 'ALL LIVE CHANNEL',
      sub: lang === 'bn' ? 'সকল দেশের টিভি' : 'Global Live TV',
      count: totalCatalogChannels,
      Icon: Tv,
      activeClass: 'from-amber-400 via-orange-400 to-amber-500 border-amber-300 text-slate-950 shadow-lg shadow-amber-500/30',
      idleClass: 'from-amber-500/20 via-orange-500/15 to-[#151a27] border-amber-400/35 hover:border-amber-400/70 text-amber-50',
      iconIdleClass: 'bg-amber-500/25 text-amber-300',
    },
    {
      id: 'sports',
      label: lang === 'bn' ? 'লাইভ স্পোর্টস' : 'LIVE SPORTS',
      sub: lang === 'bn' ? 'ক্রিকেট, ফুটবল ও খেলা' : 'Live Matches & Sports',
      count: categoryCountMap.get('sports') ?? 0,
      Icon: Trophy,
      activeClass: 'from-emerald-400 via-teal-400 to-emerald-500 border-emerald-300 text-slate-950 shadow-lg shadow-emerald-500/30',
      idleClass: 'from-emerald-500/20 via-teal-500/15 to-[#151a27] border-emerald-400/35 hover:border-emerald-400/70 text-emerald-50',
      iconIdleClass: 'bg-emerald-500/25 text-emerald-300',
    },
    {
      id: 'movies',
      label: lang === 'bn' ? 'সিনেমা / মুভি' : 'MOVIE',
      sub: lang === 'bn' ? 'বাংলা, হিন্দি ও হলিউড' : 'Cinema & Blockbusters',
      count: categoryCountMap.get('movies') ?? 0,
      Icon: Film,
      activeClass: 'from-rose-400 via-red-400 to-pink-500 border-rose-300 text-slate-950 shadow-lg shadow-rose-500/30',
      idleClass: 'from-rose-500/20 via-red-500/15 to-[#151a27] border-rose-400/35 hover:border-rose-400/70 text-rose-50',
      iconIdleClass: 'bg-rose-500/25 text-rose-300',
    },
  ];

  const hubSecondaryItems = [
    {
      id: 'series',
      label: lang === 'bn' ? 'নাটক ও সিরিজ' : 'SERIES',
      count: categoryCountMap.get('series') ?? 0,
      Icon: Clapperboard,
      accent: 'text-violet-300 bg-violet-500/20',
      activeRing: 'bg-violet-500 border-violet-300 text-slate-950',
    },
    {
      id: 'kids',
      label: lang === 'bn' ? 'কার্টুন ও কিডস' : 'KIDS',
      count: categoryCountMap.get('kids') ?? 0,
      Icon: Smile,
      accent: 'text-sky-300 bg-sky-500/20',
      activeRing: 'bg-sky-400 border-sky-200 text-slate-950',
    },
    {
      id: 'news',
      label: lang === 'bn' ? 'লাইভ নিউজ' : 'NEWS',
      count: categoryCountMap.get('news') ?? 0,
      Icon: Newspaper,
      accent: 'text-blue-300 bg-blue-500/20',
      activeRing: 'bg-blue-400 border-blue-200 text-slate-950',
    },
    {
      id: 'music',
      label: lang === 'bn' ? 'মিউজিক' : 'MUSIC',
      count: categoryCountMap.get('music') ?? 0,
      Icon: Music,
      accent: 'text-fuchsia-300 bg-fuchsia-500/20',
      activeRing: 'bg-fuchsia-400 border-fuchsia-200 text-slate-950',
    },
    {
      id: 'comedy',
      label: lang === 'bn' ? 'কমেডি' : 'COMEDY',
      count: categoryCountMap.get('comedy') ?? 0,
      Icon: Laugh,
      accent: 'text-yellow-300 bg-yellow-500/20',
      activeRing: 'bg-yellow-400 border-yellow-200 text-slate-950',
    },
    {
      id: 'documentary',
      label: lang === 'bn' ? 'ডকুমেন্টারি' : 'DOCUMENTARY',
      count: categoryCountMap.get('documentary') ?? 0,
      Icon: Compass,
      accent: 'text-teal-300 bg-teal-500/20',
      activeRing: 'bg-teal-400 border-teal-200 text-slate-950',
    },
    {
      id: 'religious',
      label: lang === 'bn' ? 'ইসলামিক' : 'ISLAMIC',
      count: categoryCountMap.get('religious') ?? 0,
      Icon: Moon,
      accent: 'text-emerald-300 bg-emerald-500/20',
      activeRing: 'bg-emerald-400 border-emerald-200 text-slate-950',
    },
    {
      id: 'entertainment',
      label: lang === 'bn' ? 'বিনোদন' : 'ENTERTAINMENT',
      count: categoryCountMap.get('entertainment') ?? 0,
      Icon: Sparkles,
      accent: 'text-orange-300 bg-orange-500/20',
      activeRing: 'bg-orange-400 border-orange-200 text-slate-950',
    },
    {
      id: 'favorites',
      label: lang === 'bn' ? 'পছন্দ' : 'FAVORITES',
      count: favorites.length,
      Icon: Heart,
      accent: 'text-pink-300 bg-pink-500/20',
      activeRing: 'bg-pink-400 border-pink-200 text-slate-950',
    },
  ];

  const activeCategoryLabel =
    viewMode === 'favorites'
      ? lang === 'bn'
        ? 'পছন্দের তালিকা'
        : 'FAVORITES'
      : selectedCategory === 'ALL'
        ? lang === 'bn'
          ? 'সব লাইভ চ্যানেল'
          : 'ALL LIVE CHANNEL'
        : selectedCategory === 'sports'
          ? lang === 'bn'
            ? 'লাইভ স্পোর্টস'
            : 'LIVE SPORTS'
          : selectedCategory === 'movies'
            ? lang === 'bn'
              ? 'সিনেমা / মুভি'
              : 'MOVIE'
            : (t.categories[selectedCategory] ?? selectedCategory.toUpperCase());

  const openSubscribe = (_tab: 'login' | 'plans' = 'plans') => {
    setSubModalOpen(true);
  };

  const bkashNumber = (appSettings?.bkashNumber || '+88018-42630091').trim() || '+88018-42630091';
  const rawCustomAnnouncement = (appSettings?.announcementText || '').trim();
  const hasCustomAnnouncement = Boolean(
    appSettings?.announcementEnabled &&
      rawCustomAnnouncement &&
      !rawCustomAnnouncement.includes('স্বাগতম!') &&
      !rawCustomAnnouncement.includes('ফ্রি ট্রায়াল চালু করুন') &&
      !rawCustomAnnouncement.includes('ট্রায়াল চালু করুন') &&
      !rawCustomAnnouncement.includes('Start your free trial') &&
      !rawCustomAnnouncement.includes('Start your trial') &&
      !rawCustomAnnouncement.includes('09611290610'),
  );
  const cleanCustomAnnouncement = hasCustomAnnouncement
    ? rawCustomAnnouncement
        .replace(/সম্পূর্ণ\s+ফ্রিতে\s*/g, '')
        .replace(/ফ্রি\s+ট্রায়াল/g, 'ট্রায়াল')
        .replace(/ফ্রি\s*/g, '')
        .replace(/\bfree\s+trial\b/gi, 'Trial')
        .replace(/\bfree\s+/gi, '')
        .replace(/বিনামূল্যে\s*/g, '')
    : '';
  const hasCustomSolidBg = Boolean(
    appSettings?.bgColorHex && /^#[0-9a-fA-F]{6}$/.test(appSettings.bgColorHex),
  );

  const noticeTickerSlot = useMemo(() => {
    const renderNoticeSegments = (keyPrefix: string) => (
      <span className="inline-flex items-center gap-2.5 pr-12 shrink-0">
        <span className="text-amber-200">
          {lang === 'bn'
            ? '📺 সকল লাইভ প্রিমিয়াম চ্যানেল ও লাইভ খেলা দেখতে বিকাশে সেন্ড মানি করুন'
            : '📺 Watch all live premium TV & sports — send money via bKash'}
        </span>
        <span className="text-amber-400" aria-hidden="true">✦</span>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-pink-500/25 border border-pink-400/60 text-pink-100">
          <span>{lang === 'bn' ? '💳 বিকাশ:' : '💳 bKash:'}</span>
          <span className="font-mono font-extrabold text-pink-200 tracking-wide">{bkashNumber}</span>
        </span>
        <span className="text-emerald-400" aria-hidden="true">✦</span>
        <span className="text-emerald-300">
          {lang === 'bn'
            ? '✅ পেমেন্ট শেষে ট্রানজেকশন আইডি দিয়ে সাথে সাথেই চালু করুন'
            : '✅ Submit your Transaction ID for instant activation'}
        </span>
        <span className="text-lime-400" aria-hidden="true">✦</span>
        <span className="inline-flex items-center gap-1 text-lime-200">
          <span>💬 WhatsApp:</span>
          <span className="font-mono font-bold text-white">{bkashNumber}</span>
        </span>
        <span className="text-sky-400" aria-hidden="true">✦</span>
        <span className="inline-flex items-center gap-1 text-sky-300">
          <span>{lang === 'bn' ? '📞 হেল্পলাইন:' : '📞 Helpline:'}</span>
          <span className="font-mono font-bold text-sky-100">+8809611290610</span>
        </span>
        <span className="text-violet-400" aria-hidden="true">✦</span>
        <span className="text-violet-200">
          {lang === 'bn'
            ? '🌍 দেশ-বিদেশের ১০,০০০+ লাইভ টিভি চ্যানেল উপভোগ করুন'
            : '🌍 Enjoy 10,000+ live TV channels worldwide'}
        </span>
        {cleanCustomAnnouncement && (
          <>
            <span className="text-yellow-400" aria-hidden="true">✦</span>
            <span className="text-yellow-200" key={`${keyPrefix}-custom`}>
              ✨ {cleanCustomAnnouncement}
            </span>
          </>
        )}
      </span>
    );

    return (
      <div
        className="rounded-xl bg-gradient-to-r from-pink-500 via-amber-400 to-emerald-400 p-[1.5px] shadow-lg"
        role="region"
        aria-label={lang === 'bn' ? 'প্রিমিয়াম নোটিশ' : 'Premium Notice'}
      >
        <div className="rounded-[10.5px] bg-gradient-to-r from-[#281136] via-[#111f3f] to-[#0e2a30] flex items-center gap-2 px-2 py-1.5 sm:px-2.5 sm:py-2 overflow-hidden">
          {/* Vibrant Pinned Notice Badge (single marquee animation only for smooth Android frames) */}
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-gradient-to-r from-rose-500 via-pink-500 to-amber-500 text-white text-[10px] sm:text-xs font-extrabold tracking-wide shrink-0 shadow-md">
            <span className="w-1.5 h-1.5 rounded-full bg-white" aria-hidden="true" />
            <Megaphone className="w-3.5 h-3.5 shrink-0" />
            <span>{lang === 'bn' ? 'নোটিশ' : 'NOTICE'}</span>
          </span>

          {/* Colorful Smooth Scrolling Marquee Text */}
          <div className="notice-marquee-wrapper flex-1 min-w-0">
            <div className="notice-marquee-track text-xs sm:text-[13px] font-bold">
              {renderNoticeSegments('a')}
              <span aria-hidden="true" className="inline-flex shrink-0">
                {renderNoticeSegments('b')}
              </span>
            </div>
          </div>

          {/* Vibrant Pinned Quick Contact Icons */}
          <div className="flex items-center gap-1 shrink-0">
            <a
              href={buildWhatsappUrl(
                lang === 'bn'
                  ? `আসসালামু আলাইকুম, বিকাশ (${bkashNumber}) পেমেন্ট ও সাবস্ক্রিপশন সম্পর্কে জানতে চাই।`
                  : `Hello, I need help with bKash (${bkashNumber}) subscription activation.`,
              )}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="WhatsApp"
              title={`WhatsApp (${bkashNumber})`}
              className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-400 to-green-600 hover:from-emerald-300 hover:to-green-500 text-white flex items-center justify-center shadow-sm transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
            </a>
            <a
              href="tel:+8809611290610"
              aria-label={lang === 'bn' ? 'কল করুন' : 'Call'}
              title="+8809611290610"
              className="w-7 h-7 rounded-lg bg-gradient-to-br from-sky-400 to-blue-600 hover:from-sky-300 hover:to-blue-500 text-white flex items-center justify-center shadow-sm transition-colors"
            >
              <Phone className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </div>
    );
  }, [lang, bkashNumber, cleanCustomAnnouncement]);

  const handleSelectCountry = useCallback((code: string) => {
    setViewMode('catalog');
    setSelectedCountry(code);
    setPage(1);
  }, []);
  const handleCloseMobileSidebar = useCallback(() => setMobileSidebarOpen(false), []);
  const handleOpenPlans = useCallback(() => setSubModalOpen(true), []);
  const handleOpenAdmin = useCallback(() => setAdminModalOpen(true), []);

  return (
    <div className="relative min-h-screen app-shell-bg text-slate-100 flex flex-col overflow-x-clip">
      {/* Classic Bright Floral & Fruit Ambient Backdrop (strictly contained compositor layer) */}
      {!hasCustomSolidBg && (
        <div
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden [contain:strict]"
          aria-hidden="true"
        >
          <img
            src={floralFruitBg}
            alt=""
            decoding="async"
            fetchPriority="low"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-b from-[#0a1020]/42 via-[#0c1326]/32 to-[#090d1a]/56" />
        </div>
      )}

      {/* Classic 3-Zone Top Navigation Header (no backdrop-blur for smooth Android performance) */}
      <header className="sticky top-0 z-40 h-[68px] app-surface-header border-b px-3 sm:px-6 flex items-center justify-between gap-3">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            resetFilters();
          }}
          className="inline-flex items-center gap-2.5 font-display text-sm sm:text-base font-bold tracking-tight text-white min-w-0 shrink"
          aria-label={brandName}
        >
          <img
            src={brandLogoUrl}
            alt={brandName}
            decoding="async"
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl object-cover border border-amber-400/55 shadow-md shrink-0"
          />
          <span className="truncate">{brandName}</span>
        </a>

        <nav className="hidden md:flex items-center gap-1" aria-label="Primary navigation">
          <button
            type="button"
            onClick={() => {
              applyQuickNav('all');
              scrollToDirectory();
            }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              viewMode === 'catalog' && selectedCountry === 'ALL' && selectedCategory === 'ALL'
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-300 hover:text-white hover:bg-white/5'
            }`}
          >
            {t.navAll}
          </button>
          <button
            type="button"
            onClick={() => {
              applyQuickNav('bd');
              scrollToDirectory();
            }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              viewMode === 'catalog' && selectedCountry === 'BD'
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-300 hover:text-white hover:bg-white/5'
            }`}
          >
            {t.navBangladesh}
          </button>
          <button
            type="button"
            onClick={() => {
              setSportsScheduleOpen(true);
              window.setTimeout(() => {
                document.getElementById('live-sports-schedule')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 80);
            }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              sportsScheduleOpen || (viewMode === 'catalog' && selectedCategory === 'sports')
                ? 'bg-emerald-500/20 text-emerald-300'
                : 'text-slate-300 hover:text-white hover:bg-white/5'
            }`}
          >
            {t.navSports}
          </button>
          <button
            type="button"
            onClick={() => {
              applyQuickNav('news');
              scrollToDirectory();
            }}
            className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
              viewMode === 'catalog' && selectedCategory === 'news'
                ? 'bg-amber-500/20 text-amber-300'
                : 'text-slate-300 hover:text-white hover:bg-white/5'
            }`}
          >
            {t.navNews}
          </button>
          <button
            type="button"
            onClick={() => openSubscribe('plans')}
            className="px-3 py-1.5 rounded-lg text-sm font-medium text-slate-300 hover:text-amber-300 hover:bg-white/5 transition-colors whitespace-nowrap"
          >
            {t.navPlans}
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAdminModalOpen(true)}
            title={t.adminPanelBtn}
            aria-label={t.adminPanelBtn}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 sm:px-3 rounded-xl bg-[#1A1F2B] hover:bg-[#232A3A] border border-amber-400/45 text-amber-300 text-xs sm:text-sm font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0"
          >
            <Shield className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">{lang === 'bn' ? 'অ্যাডমিন' : 'Admin'}</span>
          </button>
          <button
            type="button"
            onClick={() => openDownload()}
            className="inline-flex items-center gap-1.5 px-3 py-2 sm:px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-bold shadow-md transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">{t.downloadApp}</span>
            <span className="sm:hidden">{lang === 'bn' ? 'ডাউনলোড' : 'App'}</span>
          </button>
        </div>
      </header>

      {/* Main Workspace Container */}
      <div className="relative z-10 flex-1 flex min-w-0">
        {/* Persistent Country Sidebar (lg+) & Mobile Country Drawer */}
        <CountrySidebar
          countries={countries}
          selectedCountry={selectedCountry}
          totalChannels={totalCatalogChannels}
          onSelectCountry={handleSelectCountry}
          lang={lang}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={handleCloseMobileSidebar}
        />

        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 pt-0 sm:pt-4 pb-12 max-w-[1440px] mx-auto w-full">
          {/* Flush Full-Width Classic Live TV Player */}
          <VideoPlayer
            channel={activeChannel}
            lang={lang}
            isFavorite={activeChannel ? favoriteIds.has(activeChannel.id) : false}
            onToggleFavorite={toggleFavorite}
            onPrevChannel={handlePrevChannel}
            onNextChannel={handleNextChannel}
            hasPrev={displayedChannels.length > 1}
            hasNext={displayedChannels.length > 1}
            channelNumber={activeIndex >= 0 ? activeIndex + 1 : 0}
            totalChannels={displayedChannels.length}
            onSelectChannelByNumber={handleSelectChannelByNumber}
            getChannelNameByNumber={getChannelNameByNumber}
            authSession={authSession}
            onOpenSubscribe={openSubscribe}
            onSessionExpired={handleSessionExpired}
            onStartTrial={() => void handleStartTrial()}
            startingTrial={startingTrial}
            trialError={trialError}
            trialExpired={trialExpiredNotice}
            trialTotalMinutes={appSettings?.trialMinutes ?? 5}
            brandName={brandName}
            brandLogoUrl={brandLogoUrl}
            noticeSlot={noticeTickerSlot}
            onOpenSportsSchedule={() => {
              setSportsScheduleOpen(true);
              window.setTimeout(() => {
                document.getElementById('live-sports-schedule')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }, 80);
            }}
          />

          {/* Account Status & Admin Panel Strip (moved higher up directly below player!) */}
          <section className="mt-3 rounded-xl bg-[#0e1526]/86 border border-white/15 px-3.5 py-2.5 sm:px-4 flex flex-wrap items-center justify-between gap-2.5 shadow-md">
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm min-w-0">
              {authSession?.role === 'admin' ? (
                <span className="inline-flex items-center gap-1.5 text-amber-300 font-semibold">
                  <Shield className="w-4 h-4 shrink-0" />
                  <span>{t.adminFreeBadge}</span>
                </span>
              ) : authSession?.role === 'device' ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold">
                  <Smartphone className="w-4 h-4 shrink-0" />
                  <span>{t.adminDeviceFreeBadge}</span>
                </span>
              ) : authSession?.role === 'trial' ? (
                <span className="inline-flex items-center gap-1.5 text-amber-200 font-semibold tabular-nums">
                  <Clock className="w-4 h-4 shrink-0" />
                  <TrialCountdownText label={t.trialActiveLabel} expiresAt={authSession.expiresAt} />
                </span>
              ) : authSession?.role === 'subscriber' ? (
                <span className="inline-flex items-center gap-1.5 text-emerald-300 font-semibold tabular-nums">
                  <UserCheck className="w-4 h-4 shrink-0" />
                  <span>
                    {authSession.phone} · {getDaysLeft(authSession.expiresAt)} {t.daysLeft}
                  </span>
                </span>
              ) : (
                <span className="text-slate-100 font-medium text-xs sm:text-sm">
                  {brandTagline}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setSportsScheduleOpen((v) => !v);
                  if (!sportsScheduleOpen) {
                    window.setTimeout(() => {
                      document.getElementById('live-sports-schedule')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }, 80);
                  }
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors whitespace-nowrap ${
                  sportsScheduleOpen
                    ? 'bg-emerald-500 border-emerald-300 text-slate-950'
                    : 'bg-emerald-500/20 hover:bg-emerald-500/35 border-emerald-400/50 text-emerald-200'
                }`}
              >
                <Trophy className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'খেলার সূচি' : 'Match Fixtures'}</span>
              </button>
              <button
                type="button"
                onClick={() => openSubscribe('plans')}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors whitespace-nowrap"
              >
                {t.navPlans}
              </button>
              <button
                type="button"
                onClick={() => setAdminModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-amber-400/45 text-xs font-bold text-amber-300 transition-colors whitespace-nowrap"
              >
                <Shield className="w-3.5 h-3.5" />
                <span>{t.adminPanelBtn}</span>
              </button>
              {authSession && (
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/20 hover:bg-red-500/30 border border-red-400/40 text-xs font-medium text-red-100 transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t.logout}</span>
                </button>
              )}
            </div>
          </section>

          {/* Maintenance Alert */}
          {appSettings?.maintenanceMode && (
            <div className="mt-4 rounded-xl bg-red-500/20 border border-red-400/50 px-4 py-3 text-xs sm:text-sm font-semibold text-red-100">
              {lang === 'bn'
                ? 'জরুরি নোটিশ: অ্যাপে বর্তমানে মেইনটেনেন্স চলছে — কিছু চ্যানেল সাময়িকভাবে বন্ধ থাকতে পারে।'
                : 'Notice: Maintenance mode is active — some channels may be temporarily unavailable.'}
            </div>
          )}

          {/* Real Live & Upcoming Sports Fixtures Panel (lazy-loaded on open) */}
          {sportsScheduleOpen && (
            <Suspense fallback={null}>
              <LiveSportsSchedule
                open={sportsScheduleOpen}
                lang={lang}
                onClose={() => setSportsScheduleOpen(false)}
                onWatchSportsChannels={(match) => {
                  void handleWatchLiveMatch(match);
                }}
              />
            </Suspense>
          )}

          {/* Classic All-In-One Live Hub (3-column primary row matching classic screenshot!) */}
          <section className="mt-4" aria-label={lang === 'bn' ? 'সব ক্যাটাগরি হাব' : 'All-In-One Live Hub'}>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-sm" aria-hidden="true" />
                <h2 className="font-display text-sm sm:text-base font-extrabold tracking-wide uppercase text-white">
                  {lang === 'bn' ? 'অল-ইন-ওয়ান লাইভ হাব' : 'ALL-IN-ONE LIVE HUB'}
                </h2>
              </div>
              <button
                type="button"
                onClick={scrollToDirectory}
                className="text-xs font-semibold text-amber-300 hover:text-amber-200 whitespace-nowrap"
              >
                {lang === 'bn' ? 'চ্যানেল তালিকা ↓' : 'Browse List ↓'}
              </button>
            </div>

            {/* 3 Primary Highlight Cards — 3-column grid on mobile too! */}
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {hubPrimaryItems.map((item) => {
                const Icon = item.Icon;
                const active = viewMode === 'catalog' && selectedCategory === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'sports') {
                        setSportsScheduleOpen(true);
                        selectHub('sports');
                        window.setTimeout(() => {
                          document.getElementById('live-sports-schedule')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 80);
                      } else {
                        selectHub(item.id);
                        scrollToDirectory();
                      }
                    }}
                    className={`rounded-2xl border p-2.5 sm:p-4 text-left flex flex-col justify-between gap-2.5 bg-gradient-to-br transition-colors shadow-lg ${
                      active ? item.activeClass : item.idleClass
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5 w-full">
                      <span
                        className={`w-8 h-8 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          active ? 'bg-black/15 text-slate-950' : item.iconIdleClass
                        }`}
                      >
                        <Icon className="w-4 h-4 sm:w-5 sm:h-5" />
                      </span>
                      <span
                        className={`font-mono tabular-nums text-[10px] sm:text-xs font-bold px-1.5 py-0.5 sm:px-2 sm:py-1 rounded-md shrink-0 ${
                          active ? 'bg-black/15 text-slate-950' : 'bg-black/35 text-white/95'
                        }`}
                      >
                        {item.count.toLocaleString()}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <p className="font-display text-[11px] sm:text-sm md:text-base font-extrabold leading-tight line-clamp-1 uppercase">
                        {item.label}
                      </p>
                      <p className={`hidden sm:block text-[11px] truncate mt-0.5 ${active ? 'text-slate-900/80 font-medium' : 'text-slate-200'}`}>
                        {item.sub}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* 9 Secondary Category Cards (3x3 on mobile over the floral backdrop!) */}
            <div className="mt-2.5 grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2">
              {hubSecondaryItems.map((item) => {
                const Icon = item.Icon;
                const active =
                  item.id === 'favorites'
                    ? viewMode === 'favorites'
                    : viewMode === 'catalog' && selectedCategory === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      selectHub(item.id);
                      scrollToDirectory();
                    }}
                    className={`rounded-2xl border px-2 py-2.5 flex flex-col items-center justify-center gap-1.5 text-center transition-colors shadow-md ${
                      active
                        ? item.activeRing
                        : 'bg-[#101624]/82 hover:bg-[#192238]/92 border-white/12 text-slate-100'
                    }`}
                  >
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                        active ? 'bg-black/15 text-slate-950' : item.accent
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </span>
                    <span className="text-[10.5px] sm:text-[11px] font-bold leading-tight line-clamp-1">
                      {item.label}
                    </span>
                    <span
                      className={`font-mono tabular-nums text-[10px] ${
                        active ? 'text-slate-950/80 font-semibold' : 'text-slate-300'
                      }`}
                    >
                      {item.count.toLocaleString()}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Recently Watched Strip */}
          {recentChannels.length > 1 && (
            <section className="mt-5" aria-label={t.recentlyWatched}>
              <h2 className="font-display text-sm font-semibold text-slate-300 mb-2">
                {t.recentlyWatched}
              </h2>
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                {recentChannels.slice(0, 10).map((ch) => (
                  <button
                    key={`recent-${ch.id}`}
                    type="button"
                    onClick={() => selectChannel(ch)}
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-left transition-colors shrink-0 ${
                      activeChannel?.id === ch.id
                        ? 'bg-amber-500/15 border-amber-400/50 text-white'
                        : 'bg-[#11151E]/95 hover:bg-[#192030] border-white/10 text-slate-200'
                    }`}
                  >
                    <ChannelLogo src={ch.logo} name={ch.name} size="sm" />
                    <span className="text-xs font-medium truncate max-w-[110px]">
                      {ch.name}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Search + Mobile Countries + Language Switch + Custom M3U Toolbar */}
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t.searchChannels}
                className="w-full h-10 rounded-lg bg-[#11151E]/95 border border-white/10 pl-9 pr-9 text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-amber-400 transition-colors"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="lg:hidden inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-[#11151E]/95 hover:bg-[#192030] border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap"
            >
              <Globe className="w-4 h-4 text-amber-400" />
              <span>{t.countries}</span>
            </button>

            <div className="flex items-center gap-1 p-1 h-10 bg-[#11151E]/95 border border-white/10 rounded-lg shrink-0">
              <button
                type="button"
                onClick={() => setLang('bn')}
                className={`px-2.5 h-full text-xs font-semibold rounded-md transition-colors ${
                  lang === 'bn' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                বাংলা
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`px-2.5 h-full text-xs font-semibold rounded-md transition-colors ${
                  lang === 'en' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                EN
              </button>
            </div>

            <button
              type="button"
              onClick={() => setAddModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-10 px-3 rounded-lg bg-[#11151E]/95 hover:bg-[#192030] border border-white/10 text-xs font-semibold text-slate-200 whitespace-nowrap"
            >
              <Plus className="w-4 h-4 text-amber-400" />
              <span>{lang === 'bn' ? 'M3U যোগ করুন' : 'Custom M3U'}</span>
            </button>
          </div>

          {/* Quick Country Pills */}
          {viewMode === 'catalog' && (
            <div className="mt-3 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {QUICK_COUNTRIES.map((c) => {
                const active = selectedCountry === c.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => {
                      setSelectedCountry(c.code);
                      setPage(1);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 border ${
                      active
                        ? 'bg-amber-500 border-amber-400 text-slate-950'
                        : 'bg-[#11151E]/90 hover:bg-[#192030] border-white/10 text-slate-200'
                    }`}
                  >
                    <span>{c.flag}</span>
                    <span>{lang === 'bn' ? c.labelBn : c.labelEn}</span>
                  </button>
                );
              })}
            </div>
          )}

          {/* Extra Genres Row */}
          {viewMode === 'catalog' && (
            <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
              {EXTRA_CATEGORIES.map((catId) => {
                const active = selectedCategory === catId;
                const count = categoryCountMap.get(catId);
                return (
                  <button
                    key={catId}
                    type="button"
                    onClick={() => {
                      setViewMode('catalog');
                      setSelectedCategory(active ? 'ALL' : catId);
                      setPage(1);
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                        : 'bg-[#11151E]/75 hover:bg-[#192030] border-white/10 text-slate-300'
                    }`}
                  >
                    {t.categories[catId] ?? catId}
                    {count ? <span className="ml-1 font-mono text-[10px] opacity-75">{count}</span> : null}
                  </button>
                );
              })}
            </div>
          )}

          {/* Kids & Bangla Cartoon Quick Banner (Motu Patlu Bangla + Live Bangla Cartoon) */}
          {viewMode === 'catalog' && (selectedCategory === 'kids' || selectedCategory === 'animation') && (
            <div className="mt-4 rounded-2xl bg-gradient-to-r from-[#2e1065]/92 via-[#1e3a8a]/92 to-[#0f766e]/92 border border-amber-300/40 p-3.5 sm:p-4 shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-3 min-w-0">
                <img
                  src="/assets/channel-logos/zbcartoon.svg"
                  alt="Bangla Cartoon Kids"
                  className="w-11 h-11 rounded-xl border border-white/25 shadow-sm shrink-0"
                />
                <div className="min-w-0">
                  <p className="font-display text-sm sm:text-base font-extrabold text-amber-200 leading-snug">
                    {lang === 'bn'
                      ? 'মটু পাতলু বাংলা ও বাচ্চাদের কার্টুন জোন'
                      : 'Motu Patlu Bangla & Kids Cartoon Zone'}
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-100/90 mt-0.5 leading-relaxed">
                    {lang === 'bn'
                      ? 'লাইভ বাংলা কার্টুন (ZB Cartoon, দুরন্ত টিভি) সরাসরি এই অ্যাপেই দেখুন। মটু পাতলু বাংলা সরাসরি অফিশিয়াল চ্যানেলে দেখতে নিচের বাটনে চাপ দিন।'
                      : 'Watch live Bangla cartoons (ZB Cartoon, Duronto TV) right here, or open official Motu Patlu Bangla episodes & live streams.'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const zb = channels.find((c) => c.id === 'ZBCartoon.in')
                      || VERIFIED_PRIORITY_CHANNELS.find((c) => c.id === 'ZBCartoon.in');
                    if (zb) selectChannel(zb);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-extrabold transition-colors whitespace-nowrap shadow-sm"
                >
                  <Tv className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'ZB কার্টুন বাংলা' : 'ZB Cartoon Bangla'}</span>
                </button>
                <a
                  href="https://www.youtube.com/@SonicGangBangla"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-rose-500 to-pink-600 hover:from-rose-400 hover:to-pink-500 text-white text-xs font-extrabold transition-colors whitespace-nowrap shadow-sm"
                >
                  <Smile className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'মটু পাতলু বাংলা ▶' : 'Motu Patlu Bangla ▶'}</span>
                </a>
              </div>
            </div>
          )}

          {/* Channel Directory Heading + Reorder Toggle */}
          <div
            id="channel-directory"
            className="mt-5 mb-3 flex items-center justify-between gap-2 scroll-mt-20"
          >
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="font-display text-lg sm:text-xl font-bold text-white truncate">
                {activeCategoryLabel}
              </h2>
              <span className="font-mono tabular-nums text-xs text-slate-400 shrink-0">
                ({viewMode === 'favorites' ? displayedChannels.length : totalFiltered})
              </span>
            </div>

            {displayedChannels.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  setReorderMode((m) => !m);
                  setEditingPosId(null);
                  setPosInput('');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap ${
                  reorderMode
                    ? 'bg-amber-500 border-amber-400 text-slate-950'
                    : 'bg-[#11151E]/95 hover:bg-[#192030] border-white/10 text-slate-200'
                }`}
              >
                {reorderMode ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
                  </>
                ) : (
                  <>
                    <ArrowUpDown className="w-3.5 h-3.5 text-amber-400" />
                    <span>{lang === 'bn' ? 'ক্রম সাজান' : 'Reorder'}</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Reorder Helper Banner */}
          {reorderMode && (
            <div className="mb-3.5 rounded-xl bg-[#11151E]/95 border border-amber-400/40 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
              <div className="text-xs text-slate-200 leading-relaxed">
                {lang === 'bn'
                  ? 'যেকোনো চ্যানেলের "#1" বোতামে চাপলে সেটি সবার উপরে আসবে এবং সফটওয়্যার খুললেই সাথে সাথে চলবে। ↑ ↓ বোতাম বা # নাম্বারে ট্যাপ করেও ক্রম সাজাতে পারবেন।'
                  : 'Tap "#1" on any channel to put it first so it auto-plays when the app opens. Use ↑ ↓ or tap # to arrange any order.'}
                {savingOrder && (
                  <span className="ml-2 text-amber-300 font-medium">
                    {lang === 'bn' ? 'সেভ হচ্ছে...' : 'Saving...'}
                  </span>
                )}
                {!savingOrder && orderNotice && (
                  <span className="ml-2 text-emerald-400 font-medium">{orderNotice}</span>
                )}
              </div>

              {viewMode !== 'favorites' && channelOrder.length > 0 && (
                <button
                  type="button"
                  onClick={handleResetOrder}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/15 text-xs font-medium text-slate-100 transition-colors shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 text-amber-400" />
                  <span>{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
                </button>
              )}
            </div>
          )}

          {/* Classic Horizontal List Channel Cards Grid / Vertical Reorder List */}
          {loadingCatalog ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div
                  key={idx}
                  className="rounded-xl bg-[#11151E]/90 border border-white/10 animate-pulse p-3 flex items-center gap-3"
                >
                  <div className="w-11 h-11 rounded-lg bg-[#1A1F2B] shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 w-3/4 bg-[#1A1F2B] rounded" />
                    <div className="h-2.5 w-1/2 bg-[#1A1F2B] rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : displayedChannels.length === 0 ? (
            <div className="rounded-xl bg-[#11151E]/95 border border-white/10 p-10 text-center">
              <p className="font-display text-base font-semibold text-white">
                {viewMode === 'favorites' ? t.noFavoritesYet : t.noChannelsFound}
              </p>
              <p className="text-sm text-slate-300 mt-1.5 max-w-md mx-auto">
                {viewMode === 'favorites' ? t.noFavoritesHint : t.noChannelsHint}
              </p>
              <button
                type="button"
                onClick={resetFilters}
                className="mt-4 px-5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold transition-colors"
              >
                {t.resetFilters}
              </button>
            </div>
          ) : (
            <>
              <div
                className={
                  reorderMode
                    ? 'flex flex-col gap-2.5'
                    : 'grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3'
                }
              >
                {displayedChannels.map((channel, idx) => {
                  const isPlaying = activeChannel?.id === channel.id;
                  const isFav = favoriteIds.has(channel.id);
                  const primaryCategory = channel.categories[0] ?? 'general';
                  const catLabel = t.categories[primaryCategory] ?? primaryCategory;
                  const isDragging = draggedChannelId === channel.id;
                  const isDragOver = dragOverChannelId === channel.id && draggedChannelId !== channel.id;
                  const isEditingPos = editingPosId === channel.id;

                  if (reorderMode) {
                    return (
                      <div
                        key={channel.id}
                        role="button"
                        tabIndex={0}
                        draggable={!isEditingPos}
                        onDragStart={(e) => {
                          setDraggedChannelId(channel.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', channel.id);
                        }}
                        onDragOver={(e) => {
                          if (!draggedChannelId) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (dragOverChannelId !== channel.id) {
                            setDragOverChannelId(channel.id);
                          }
                        }}
                        onDragLeave={() => {
                          if (dragOverChannelId === channel.id) {
                            setDragOverChannelId(null);
                          }
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          const srcId = draggedChannelId || e.dataTransfer.getData('text/plain');
                          if (srcId && srcId !== channel.id) {
                            moveChannelToIndex(srcId, idx);
                          }
                          setDraggedChannelId(null);
                          setDragOverChannelId(null);
                        }}
                        onDragEnd={() => {
                          setDraggedChannelId(null);
                          setDragOverChannelId(null);
                        }}
                        className={`rounded-xl p-3 border flex items-center justify-between gap-2.5 cursor-grab active:cursor-grabbing ${
                          isDragging
                            ? 'opacity-50 bg-[#1A1F2B] border-amber-400'
                            : isDragOver
                              ? 'bg-[#232A3A] border-amber-300 ring-2 ring-amber-400/40'
                              : isPlaying
                                ? 'bg-amber-500/10 border-amber-400/60'
                                : 'bg-[#11151E]/95 border-white/10'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                            <GripVertical className="hidden sm:block w-4 h-4 text-slate-400" aria-hidden="true" />
                            {isEditingPos ? (
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  commitPositionJump(channel.id);
                                }}
                                className="flex items-center gap-1"
                              >
                                <input
                                  type="number"
                                  min={1}
                                  max={displayedChannels.length}
                                  autoFocus
                                  value={posInput}
                                  onChange={(e) => setPosInput(e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Escape') {
                                      setEditingPosId(null);
                                      setPosInput('');
                                    }
                                  }}
                                  className="w-12 px-1.5 py-1 rounded-md bg-black/70 border border-amber-400 text-xs font-mono text-white text-center focus:outline-none"
                                  aria-label={lang === 'bn' ? 'পজিশন নাম্বার' : 'Position number'}
                                />
                                <button
                                  type="submit"
                                  className="p-1 rounded-md bg-amber-500 text-slate-950"
                                  aria-label={lang === 'bn' ? 'সেভ' : 'Apply position'}
                                >
                                  <Check className="w-3.5 h-3.5" />
                                </button>
                              </form>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPosId(channel.id);
                                  setPosInput(String(idx + 1));
                                }}
                                className="min-w-[34px] px-1.5 py-1 rounded-md bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/40 text-amber-300 font-mono tabular-nums text-xs font-semibold"
                              >
                                #{idx + 1}
                              </button>
                            )}
                          </div>
                          <ChannelLogo src={channel.logo} name={channel.name} size="md" />
                          <div className="min-w-0">
                            <h3 className="text-sm font-semibold text-white truncate">{channel.name}</h3>
                            <p className="text-[11px] text-slate-400 truncate">
                              {channel.countryFlag} {channel.countryName}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveChannelToIndex(channel.id, 0)}
                            className="inline-flex items-center gap-0.5 px-2 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500 border border-amber-400/50 text-amber-200 hover:text-slate-950 text-[11px] font-bold disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <ArrowUpToLine className="w-3 h-3" />
                            <span>#1</span>
                          </button>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveChannelToIndex(channel.id, idx - 1)}
                            aria-label={lang === 'bn' ? 'এক ধাপ উপরে' : 'Move up'}
                            className="p-1.5 rounded-lg bg-[#1A1F2B] hover:bg-amber-500/20 border border-white/10 text-slate-100 disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === displayedChannels.length - 1}
                            onClick={() => moveChannelToIndex(channel.id, idx + 1)}
                            aria-label={lang === 'bn' ? 'এক ধাপ নিচে' : 'Move down'}
                            className="p-1.5 rounded-lg bg-[#1A1F2B] hover:bg-amber-500/20 border border-white/10 text-slate-100 disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === displayedChannels.length - 1}
                            onClick={() => moveChannelToIndex(channel.id, displayedChannels.length - 1)}
                            aria-label={lang === 'bn' ? 'সবার নিচে' : 'Move to bottom'}
                            className="p-1.5 rounded-lg bg-[#1A1F2B] hover:bg-amber-500/20 border border-white/10 text-slate-100 disabled:opacity-30 disabled:pointer-events-none"
                          >
                            <ArrowDownToLine className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={channel.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => selectChannel(channel)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          selectChannel(channel);
                        }
                      }}
                      className={`rounded-xl p-3 border flex items-center justify-between gap-2.5 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                        isPlaying
                          ? 'bg-amber-500/12 border-amber-400/70'
                          : 'bg-[#11151E]/95 hover:bg-[#192030] border-white/10 hover:border-amber-400/35'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <ChannelLogo src={channel.logo} name={channel.name} size="md" />
                        <div className="min-w-0">
                          <h3 className="text-sm font-semibold text-white truncate leading-snug">
                            {channel.name}
                          </h3>
                          <p className="text-xs text-slate-400 truncate mt-0.5">
                            {channel.countryFlag} {channel.countryName} · {catLabel}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavorite(channel);
                        }}
                        aria-label={isFav ? t.favoriteRemove : t.favoriteAdd}
                        className="p-2 rounded-lg text-slate-400 hover:text-amber-400 hover:bg-white/5 transition-colors shrink-0"
                      >
                        <Heart className={`w-4 h-4 ${isFav ? 'fill-amber-400 text-amber-400' : ''}`} />
                      </button>
                    </div>
                  );
                })}
              </div>

              {viewMode === 'catalog' && hasMore && (
                <div className="mt-6 flex justify-center">
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={() => setPage((p) => p + 1)}
                    className="px-6 py-2.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/15 text-sm font-semibold text-white transition-colors disabled:opacity-50"
                  >
                    {loadingMore ? t.connecting : t.loadMore}
                  </button>
                </div>
              )}
            </>
          )}

          {/* Subscription Pricing & Support Contact Section */}
          <SupportSection
            lang={lang}
            onOpenPlans={handleOpenPlans}
            onOpenAdmin={handleOpenAdmin}
          />

          {/* Minimal Footer */}
          <footer className="mt-8 pt-5 border-t border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs sm:text-sm text-slate-300">
            <div className="inline-flex items-center gap-2.5">
              <img
                src={brandLogoUrl}
                alt={brandName}
                decoding="async"
                className="w-7 h-7 rounded-lg object-cover border border-amber-400/50 shadow-sm shrink-0"
              />
              <span>
                {brandName} · {brandTagline}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setDownloadOpen(true)}
              className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200 font-semibold transition-colors"
            >
              <Download className="w-4 h-4" />
              <span>{t.downloadApp}</span>
            </button>
          </footer>
        </main>
      </div>

      {/* Offline Status Toast */}
      <OfflineIndicator lang={lang} />

      {/* Floating WhatsApp Support Button */}
      <a
        href={buildWhatsappUrl(
          lang === 'bn'
            ? 'আসসালামু আলাইকুম, 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 সম্পর্কে সাহায্য প্রয়োজন।'
            : 'Hello, I need help with 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥.',
        )}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t.supportWhatsapp}
        title={t.supportWhatsapp}
        className="fixed bottom-5 right-5 z-40 w-12 h-12 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white shadow-xl flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
      >
        <MessageCircle className="w-6 h-6" />
      </a>

      {/* Modals (lazy-loaded & mounted only when opened to reduce mobile RAM) */}
      {downloadOpen && (
        <Suspense fallback={null}>
          <DownloadAppModal
            open={downloadOpen}
            onClose={() => setDownloadOpen(false)}
            lang={lang}
            isInstallable={pwa.isInstallable}
            isInstalled={pwa.isInstalled}
            detectedPlatform={pwa.platform}
            initialPlatform={downloadPlatform}
            appSettings={appSettings}
            onInstall={pwa.install}
          />
        </Suspense>
      )}

      {addModalOpen && (
        <Suspense fallback={null}>
          <AddPlaylistModal
            open={addModalOpen}
            onClose={() => setAddModalOpen(false)}
            authToken={authSession?.token ?? null}
            onAddChannels={(added) => {
              setCustomChannels((prev) => [...added, ...prev]);
              if (added[0]) {
                selectChannel(added[0]);
              }
            }}
            lang={lang}
          />
        </Suspense>
      )}

      {subModalOpen && (
        <Suspense fallback={null}>
          <SubscriptionModal
            open={subModalOpen}
            expiredBanner={expiredNotice}
            onClose={() => setSubModalOpen(false)}
            onSwitchToAdmin={() => {
              setSubModalOpen(false);
              setAdminModalOpen(true);
            }}
            onDeviceAuthenticated={handleAuthenticated}
            brandName={brandName}
            brandLogoUrl={brandLogoUrl}
            lang={lang}
          />
        </Suspense>
      )}

      {adminModalOpen && (
        <Suspense fallback={null}>
          <AdminPanelModal
            open={adminModalOpen}
            onClose={() => setAdminModalOpen(false)}
            authSession={authSession}
            onAdminAuthenticated={handleAuthenticated}
            onRefreshAdminSession={() => refreshAdminSessionViaGoogle(true)}
            onLogout={handleLogout}
            appSettings={appSettings}
            onDataChanged={(scopes) => {
              if (scopes.includes('settings')) void fetchAppSettings();
              if (scopes.includes('catalog')) setCatalogReloadTick((n) => n + 1);
            }}
            lang={lang}
          />
        </Suspense>
      )}
    </div>
  );
}
