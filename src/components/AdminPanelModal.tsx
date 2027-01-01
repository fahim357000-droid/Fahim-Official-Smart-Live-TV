import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  ArrowLeft,
  Bot,
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  CreditCard,
  Download,
  ExternalLink,
  FileCode2,
  KeyRound,
  LayoutDashboard,
  ListOrdered,
  LogOut,
  MonitorSmartphone,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings2,
  Shield,
  Trash2,
  Tv,
  Type,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { APP_CONFIG, getEffectivePlans, resolveBrandLogoUrl } from '../config/appConfig.ts';
import { TRANSLATIONS, type Lang } from '../i18n/translations.ts';
import type {
  AdminAssistantAction,
  AdminAssistantChatTurn,
  AdminAssistantResponse,
  AdminStats,
  AppSettings,
  AuthSession,
  PaymentRequestRecord,
  SubscriberRecord,
  TrustedDeviceRecord,
} from '../types/tv.ts';
import {
  clearSavedDeviceMac,
  getSavedDeviceMac,
  guessDeviceLabel,
  normalizeMacInput,
  saveDeviceMac,
} from '../utils/deviceId.ts';
import { adminFetch } from '../utils/adminApi.ts';
import {
  auth,
  formatCloudErrorMessage,
  formatFirebaseAuthError,
  getFreshIdToken,
  isBootstrapAdminEmail,
  isRunningInIframe,
  isVerifiedGoogleUser,
  signInCloudAdmin,
  waitForAuthReady,
} from '../firebase.ts';
import {
  claimPermanentAdminOwner,
  deleteDeviceFromCloud,
  deleteSubscriberFromCloud,
  fetchAdminAccessState,
  fetchWithRetry,
  isValidAdminEmail,
  isVerifiedCloudAdmin,
  pullFullCloudSnapshot,
  pushSettingsToCloud,
  pushSnapshotToCloud,
  saveAdminEmailsToCloud,
  type AdminAccessState,
  type CloudSnapshot,
} from '../utils/cloudSync.ts';
import { AdminChannelsManager } from './AdminChannelsManager.tsx';

interface AdminPanelModalProps {
  open: boolean;
  onClose: () => void;
  authSession: AuthSession | null;
  onAdminAuthenticated: (session: AuthSession) => void;
  onRefreshAdminSession?: () => Promise<AuthSession | null>;
  onLogout: () => void;
  appSettings?: AppSettings | null;
  onDataChanged?: (scopes: Array<'admin' | 'catalog' | 'settings'>) => void;
  lang: Lang;
  inline?: boolean;
}

interface AiUiMessage extends AdminAssistantChatTurn {
  id: string;
  actions?: AdminAssistantAction[];
  isError?: boolean;
}

function formatDateShort(ts: number): string {
  try {
    return new Date(ts).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return '';
  }
}

function daysRemaining(expiresAt: number): number {
  const diff = expiresAt - Date.now();
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}

export function AdminPanelModal({
  open,
  onClose,
  authSession,
  onAdminAuthenticated,
  onRefreshAdminSession,
  onLogout,
  appSettings,
  onDataChanged,
  lang,
  inline = false,
}: AdminPanelModalProps) {
  const t = TRANSLATIONS[lang];
  const isAdmin = authSession?.role === 'admin';

  const [setupRequired, setSetupRequired] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [activeTab, setActiveTab] = useState<
    'menu' | 'cloud' | 'channels' | 'ai' | 'payments' | 'customers' | 'devices' | 'design' | 'settings' | 'backup'
  >('menu');
  const [channelCounts, setChannelCounts] = useState<{ orderedCount: number; totalHidden: number }>({
    orderedCount: 0,
    totalHidden: 0,
  });

  const [subscribers, setSubscribers] = useState<SubscriberRecord[]>([]);
  const [trustedDevices, setTrustedDevices] = useState<TrustedDeviceRecord[]>([]);
  const [paymentRequests, setPaymentRequests] = useState<PaymentRequestRecord[]>([]);
  const [actingPaymentId, setActingPaymentId] = useState<string | null>(null);
  const [stats, setStats] = useState<AdminStats>({
    total: 0,
    active: 0,
    expired: 0,
    disabled: 0,
    totalRevenueBdt: 0,
    pendingPayments: 0,
  });
  const [loadingList, setLoadingList] = useState(false);
  const [subSearch, setSubSearch] = useState('');

  // New subscriber form state (TxID removed per owner request)
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPlanId, setNewPlanId] = useState<'1m' | '3m' | '6m' | '1y'>('1m');
  const [newCustomDays, setNewCustomDays] = useState('');
  const [newPaymentMethod, setNewPaymentMethod] = useState('bKash');
  const [newAmount, setNewAmount] = useState('80');
  const [newNote, setNewNote] = useState('');
  const [extendExisting, setExtendExisting] = useState(true);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [formSubmitting, setFormSubmitting] = useState(false);

  // Manual Trusted MAC devices state (zero auto-generated MACs)
  const [newDeviceMac, setNewDeviceMac] = useState('');
  const [newDeviceLabel, setNewDeviceLabel] = useState(() => guessDeviceLabel());
  const [bindThisBrowser, setBindThisBrowser] = useState(false);
  const [boundLocalMac, setBoundLocalMac] = useState<string | null>(() => getSavedDeviceMac());
  const [deviceMsg, setDeviceMsg] = useState<string | null>(null);
  const [deviceMsgIsError, setDeviceMsgIsError] = useState(false);
  const [deviceSubmitting, setDeviceSubmitting] = useState(false);

  // Admin AI Assistant Chatbot state
  const [aiMessages, setAiMessages] = useState<AiUiMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text:
        lang === 'bn'
          ? 'আসসালামু আলাইকুম! আমি আপনার 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 এডমিন AI। আমাকে মেসেজ করে যেকোনো গ্রাহক চালু/বন্ধ, পেমেন্ট অনুমোদন, চ্যানেল উপরে-নিচে, ট্রায়াল সময়, নোটিশ ব্যানার অথবা আসল APK লিংক সেট করতে পারবেন।'
          : 'Hello! I am your 𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥 Admin AI. Message me to manage subscribers, approve payments, reorder channels, update trial duration, notices, or set real APK download URLs.',
    },
  ]);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const aiEndRef = useRef<HTMLDivElement | null>(null);

  const normalizeFormSettings = (raw?: Partial<AppSettings> | null): AppSettings => ({
    trialEnabled: raw?.trialEnabled !== false,
    trialMinutes:
      Number.isFinite(Number(raw?.trialMinutes)) && Number(raw?.trialMinutes) > 0
        ? Math.min(60, Math.max(1, Math.round(Number(raw!.trialMinutes))))
        : 5,
    announcementEnabled: raw?.announcementEnabled !== false && Boolean(raw?.announcementEnabled),
    announcementText: raw?.announcementText ?? '',
    noticeBoardEnabled: raw?.noticeBoardEnabled !== false,
    sportsEnabled: raw?.sportsEnabled !== false,
    floatingWhatsappEnabled: raw?.floatingWhatsappEnabled !== false,
    maintenanceMode: Boolean(raw?.maintenanceMode),
    paymentLabel: raw?.paymentLabel ?? APP_CONFIG.paymentLabel,
    bkashNumber: raw?.bkashNumber ?? APP_CONFIG.bkashNumber,
    supportWhatsapp: raw?.supportWhatsapp ?? APP_CONFIG.supportWhatsappDisplay,
    helplineNumber: raw?.helplineNumber ?? APP_CONFIG.helplineDisplay,
    supportEmail: raw?.supportEmail ?? APP_CONFIG.supportEmail,
    price1m:
      Number.isFinite(Number(raw?.price1m)) && Number(raw?.price1m) > 0
        ? Math.round(Number(raw!.price1m))
        : 80,
    price3m:
      Number.isFinite(Number(raw?.price3m)) && Number(raw?.price3m) > 0
        ? Math.round(Number(raw!.price3m))
        : 200,
    price6m:
      Number.isFinite(Number(raw?.price6m)) && Number(raw?.price6m) > 0
        ? Math.round(Number(raw!.price6m))
        : 450,
    price1y:
      Number.isFinite(Number(raw?.price1y)) && Number(raw?.price1y) > 0
        ? Math.round(Number(raw!.price1y))
        : 800,
    days1m:
      Number.isFinite(Number(raw?.days1m)) && Number(raw?.days1m) > 0
        ? Math.round(Number(raw!.days1m))
        : 30,
    days3m:
      Number.isFinite(Number(raw?.days3m)) && Number(raw?.days3m) > 0
        ? Math.round(Number(raw!.days3m))
        : 90,
    days6m:
      Number.isFinite(Number(raw?.days6m)) && Number(raw?.days6m) > 0
        ? Math.round(Number(raw!.days6m))
        : 180,
    days1y:
      Number.isFinite(Number(raw?.days1y)) && Number(raw?.days1y) > 0
        ? Math.round(Number(raw!.days1y))
        : 365,
    androidApkUrl: raw?.androidApkUrl ?? '',
    androidTvApkUrl: raw?.androidTvApkUrl ?? '',
    windowsExeUrl: raw?.windowsExeUrl ?? '',
    iosAppUrl: raw?.iosAppUrl ?? '',
    brandName: raw?.brandName ?? APP_CONFIG.brandName,
    brandLogoUrl: resolveBrandLogoUrl(raw?.brandLogoUrl),
    tagline: raw?.tagline ?? 'বিশ্বব্যাপী লাইভ টিভি নেটওয়ার্ক',
    themePreset: raw?.themePreset ?? 'midnight',
    bgColorHex: raw?.bgColorHex ?? '',
    accentColorHex: raw?.accentColorHex ?? '',
    fontScale: raw?.fontScale ?? 'large',
    defaultChannelId: raw?.defaultChannelId ?? '',
  });

  // Live App Settings, Software Profile, Theme & APK installer URLs state
  const [settingsForm, setSettingsForm] = useState<AppSettings>(() => normalizeFormSettings(appSettings));
  const DEFAULT_BRAND_LOGO = APP_CONFIG.defaultLogoUrl;
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsMsg, setSettingsMsg] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState<'save' | 'delete' | null>(null);
  const [logoNotice, setLogoNotice] = useState<{ tone: 'info' | 'success' | 'error'; text: string } | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // Admin HTML Extract Export state
  const [exportingHtml, setExportingHtml] = useState(false);
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  useEffect(() => {
    if (appSettings) {
      setSettingsForm(normalizeFormSettings(appSettings));
    }
  }, [appSettings]);

  const handleLogoFileChange = (file: File | null) => {
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/.test(file.type)) {
      setLogoNotice({
        tone: 'error',
        text:
          lang === 'bn'
            ? 'শুধু PNG, JPG, WebP বা GIF ছবি সিলেক্ট করুন।'
            : 'Please select a PNG, JPG, WebP, or GIF image.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, w, h);
        let dataUrl = canvas.toDataURL('image/png', 0.9);
        if (dataUrl.length > 430_000) {
          dataUrl = canvas.toDataURL('image/jpeg', 0.86);
        }
        if (dataUrl.length > 440_000) {
          setLogoNotice({
            tone: 'error',
            text:
              lang === 'bn'
                ? 'ছবিটি একটু বড় হয়েছে। আরও ছোট ছবি সিলেক্ট করুন।'
                : 'Image is too large after resizing. Please choose a smaller image.',
          });
          return;
        }
        setSettingsForm((prev) => ({ ...prev, brandLogoUrl: dataUrl }));
        setLogoNotice({
          tone: 'info',
          text:
            lang === 'bn'
              ? 'নতুন ছবি প্রস্তুত — "সেভ" বাটনে চাপ দিলে সব জায়গায় লোগো পরিবর্তন হবে।'
              : 'New image ready — tap Save to update the logo everywhere.',
        });
      };
      img.onerror = () => {
        setLogoNotice({
          tone: 'error',
          text:
            lang === 'bn'
              ? 'ছবিটি পড়া যায়নি। অন্য একটি ছবি চেষ্টা করুন।'
              : 'Could not read image. Please try another file.',
        });
      };
      img.src = typeof reader.result === 'string' ? reader.result : '';
    };
    reader.readAsDataURL(file);
  };

  // Firebase Permanent Cloud Vault & Multi-Gmail Admin state
  const [cloudUser, setCloudUser] = useState<FirebaseUser | null>(auth.currentUser);
  const [cloudAccess, setCloudAccess] = useState<AdminAccessState>({ status: 'signed_out', config: null });
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudMsg, setCloudMsg] = useState<string | null>(null);
  const [cloudMsgTone, setCloudMsgTone] = useState<'info' | 'success' | 'error'>('info');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [adminEmailBusy, setAdminEmailBusy] = useState(false);
  const autoCloudRestoredRef = useRef(false);
  const inPreviewIframe = useMemo(() => isRunningInIframe(), []);

  const refreshCloudAccess = useCallback(async () => {
    try {
      const state = await fetchAdminAccessState();
      setCloudAccess(state);
      return state;
    } catch (err) {
      setCloudMsgTone('error');
      setCloudMsg(formatCloudErrorMessage(err, lang));
      return null;
    }
  }, [lang]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setCloudUser(u);
      if (u && isVerifiedGoogleUser(u)) {
        void refreshCloudAccess();
      } else {
        setCloudAccess({ status: 'signed_out', config: null });
      }
    });
    return unsub;
  }, [refreshCloudAccess]);

  // Silently restore Admin backend session whenever the Admin Panel opens with a persisted verified Google login
  const [autoRestoringAdmin, setAutoRestoringAdmin] = useState(false);
  useEffect(() => {
    if (!open || authSession?.role === 'admin' || !onRefreshAdminSession) return;
    let cancelled = false;
    setAutoRestoringAdmin(true);
    void (async () => {
      try {
        const user = await waitForAuthReady();
        if (!cancelled && isVerifiedGoogleUser(user)) {
          await onRefreshAdminSession();
        }
      } finally {
        if (!cancelled) setAutoRestoringAdmin(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, authSession?.role, onRefreshAdminSession]);

  const formatCloudError = useCallback(
    (err: unknown): string => formatCloudErrorMessage(err, lang),
    [lang],
  );

  const authorizedFetch = useCallback(
    async (url: string, init: RequestInit = {}): Promise<Response> => {
      const currentToken = authSession?.token || '';
      const buildHeaders = (tok: string): HeadersInit => ({
        ...(init.headers || {}),
        Authorization: `Bearer ${tok}`,
      });
      const res = await fetchWithRetry(url, { ...init, headers: buildHeaders(currentToken) }, 1);
      if (res.status === 401 && onRefreshAdminSession) {
        const refreshed = await onRefreshAdminSession();
        if (refreshed?.token) {
          return fetchWithRetry(url, { ...init, headers: buildHeaders(refreshed.token) }, 1);
        }
      }
      return res;
    },
    [authSession?.token, onRefreshAdminSession],
  );

  const syncNowToCloud = useCallback(
    async (silent = false) => {
      if (!authSession || authSession.role !== 'admin') return;
      if (!isVerifiedCloudAdmin()) return;
      if (!silent) {
        setCloudBusy(true);
        setCloudMsg(null);
      }
      try {
        const res = await authorizedFetch('/api/admin/cloud-snapshot', { cache: 'no-store' });
        if (!res.ok) {
          if (!silent) {
            setCloudMsgTone('error');
            setCloudMsg(
              lang === 'bn'
                ? `সার্ভার থেকে ডাটা পড়া যায়নি (HTTP ${res.status})। আবার চেষ্টা করুন।`
                : `Could not read server snapshot (HTTP ${res.status}). Please try again.`,
            );
          }
          return;
        }
        const snap = (await res.json()) as CloudSnapshot;
        const counts = await pushSnapshotToCloud(snap);
        if (!silent) {
          setCloudMsgTone('success');
          setCloudMsg(
            lang === 'bn'
              ? `ক্লাউডে স্থায়ীভাবে সেভ হয়েছে: ${counts.devices}টি MAC, ${counts.subscribers}জন গ্রাহক, ${counts.payments}টি পেমেন্ট।`
              : `Saved permanently to cloud: ${counts.devices} MACs, ${counts.subscribers} subscribers, ${counts.payments} payments.`,
          );
        }
      } catch (err) {
        if (!silent) {
          setCloudMsgTone('error');
          setCloudMsg(formatCloudError(err));
        }
      } finally {
        if (!silent) setCloudBusy(false);
      }
    },
    [authSession, authorizedFetch, lang, formatCloudError],
  );

  const restoreFromCloud = useCallback(
    async (silent = false) => {
      if (!authSession || authSession.role !== 'admin') return;
      if (!isVerifiedCloudAdmin()) return;
      if (!silent) {
        setCloudBusy(true);
        setCloudMsg(null);
      }
      try {
        const cloudSnap = await pullFullCloudSnapshot();
        const hasCloudData =
          cloudSnap.trustedDevices.length > 0 ||
          cloudSnap.subscribers.length > 0 ||
          cloudSnap.paymentRequests.length > 0 ||
          cloudSnap.channelOrder.length > 0 ||
          Boolean(cloudSnap.settings);
        if (!hasCloudData) {
          if (!silent) {
            setCloudMsgTone('info');
            setCloudMsg(
              lang === 'bn'
                ? 'ক্লাউডে এখনো কোনো ব্যাকআপ নেই — আগে "এখনই সেভ করুন" চাপুন।'
                : 'No cloud backup found yet — click Save Now first.',
            );
          }
          return;
        }
        const res = await authorizedFetch('/api/admin/cloud-restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(cloudSnap),
        });
        if (!res.ok) {
          if (!silent) {
            setCloudMsgTone('error');
            setCloudMsg(
              lang === 'bn'
                ? `ডাটা পুনরুদ্ধার ব্যর্থ হয়েছে (HTTP ${res.status})।`
                : `Cloud restore failed (HTTP ${res.status}).`,
            );
          }
          return;
        }
        const data = (await res.json()) as {
          restoredDevices: number;
          restoredSubscribers: number;
          restoredPayments: number;
        };
        if (!silent || data.restoredDevices > 0 || data.restoredSubscribers > 0 || data.restoredPayments > 0) {
          setCloudMsgTone('success');
          setCloudMsg(
            lang === 'bn'
              ? `ক্লাউড থেকে পুনরুদ্ধার সম্পন্ন: ${data.restoredDevices}টি MAC, ${data.restoredSubscribers}জন গ্রাহক, ${data.restoredPayments}টি পেমেন্ট।`
              : `Restored from cloud: ${data.restoredDevices} MACs, ${data.restoredSubscribers} subscribers, ${data.restoredPayments} payments.`,
          );
          onDataChanged?.(['settings', 'catalog', 'admin']);
        }
      } catch (err) {
        if (!silent) {
          setCloudMsgTone('error');
          setCloudMsg(formatCloudError(err));
        }
      } finally {
        if (!silent) setCloudBusy(false);
      }
    },
    [authSession, authorizedFetch, lang, onDataChanged, formatCloudError],
  );

  const exchangeGoogleTokenForAdminSession = useCallback(
    async (): Promise<AuthSession | null> => {
      const idToken = await getFreshIdToken(true);
      if (!idToken) return null;
      const res = await fetchWithRetry('/api/admin/google-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }, 1);
      if (!res.ok) {
        return null;
      }
      const data = (await res.json()) as AuthSession;
      if (data?.token && data.role === 'admin') {
        onAdminAuthenticated(data);
        return data;
      }
      return null;
    },
    [onAdminAuthenticated],
  );

  const handleLoginWithGoogle = async () => {
    setAuthError(null);
    setAuthSubmitting(true);
    try {
      await signInCloudAdmin();
      const access = await refreshCloudAccess();
      if (access?.status === 'unclaimed') {
        await claimPermanentAdminOwner();
        await refreshCloudAccess();
      } else if (access?.status === 'unauthorized') {
        setAuthError(
          lang === 'bn'
            ? `এই জিমেইল (${access.email}) এখনো অনুমোদিত এডমিন তালিকায় নেই। মালিকের জিমেইল দিয়ে সাইন ইন করুন অথবা মালিককে এই জিমেইলটি এডমিন তালিকায় যোগ করতে বলুন।`
            : `This Gmail (${access.email}) is not in the authorized admin list yet. Sign in with the owner Gmail or add this Gmail in the Admin Gmail settings.`,
        );
        return;
      }
      const session = await exchangeGoogleTokenForAdminSession();
      if (!session) {
        setAuthError(
          lang === 'bn'
            ? 'Google যাচাই সম্পন্ন হয়েছে, কিন্তু সার্ভার সেশন তৈরি হয়নি। আবার চেষ্টা করুন।'
            : 'Google sign-in succeeded, but could not start the admin session. Please try again.',
        );
      }
    } catch (err) {
      setAuthError(formatFirebaseAuthError(err, lang));
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleCloudGoogleSignIn = async () => {
    setCloudBusy(true);
    setCloudMsg(null);
    try {
      await signInCloudAdmin();
      const access = await refreshCloudAccess();
      if (!access || access.status === 'signed_out') return;
      if (access.status === 'unclaimed') {
        setCloudMsgTone('info');
        setCloudMsg(
          lang === 'bn'
            ? `সংযুক্ত: ${access.email} — এখন "এই জিমেইলটি স্থায়ী এডমিন বানান" বাটনে চাপ দিয়ে লক করুন।`
            : `Signed in as ${access.email}. Click "Set as Permanent Admin Owner" below to claim ownership.`,
        );
        return;
      }
      if (access.status === 'unauthorized') {
        setCloudMsgTone('error');
        setCloudMsg(
          lang === 'bn'
            ? `এই জিমেইলটি (${access.email}) অনুমোদিত এডমিন তালিকায় নেই। অন্য অনুমোদিত জিমেইল দিয়ে সাইন ইন করুন অথবা মালিকের অ্যাকাউন্ট থেকে এটি যোগ করুন।`
            : `This Gmail (${access.email}) is not on the authorized admin list. Switch to an authorized Gmail or add this one from the owner account.`,
        );
        return;
      }
      setCloudMsgTone('info');
      setCloudMsg(
        lang === 'bn'
          ? 'ক্লাউড যুক্ত হয়েছে! ডাটা মিলিয়ে নেওয়া হচ্ছে...'
          : 'Cloud connected! Syncing records...',
      );
      autoCloudRestoredRef.current = true;
      await restoreFromCloud(true);
      await syncNowToCloud(false);
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code ?? '')
          : '';
      if (code !== 'auth/popup-closed-by-user' && code !== 'auth/cancelled-popup-request') {
        console.error('Cloud Google sign-in error:', err);
      }
      setCloudMsgTone('error');
      setCloudMsg(formatFirebaseAuthError(err, lang));
    } finally {
      setCloudBusy(false);
    }
  };

  const handleClaimOwner = async () => {
    setCloudBusy(true);
    setCloudMsg(null);
    try {
      const cfg = await claimPermanentAdminOwner();
      setCloudAccess({ status: 'authorized', config: cfg, email: cfg.ownerEmail, isOwner: true });
      setCloudMsgTone('success');
      setCloudMsg(
        lang === 'bn'
          ? `${cfg.ownerEmail} সফলভাবে স্থায়ী এডমিন মালিক হিসেবে সেটআপ হয়েছে! এখন আর বারবার লগআউট হবে না।`
          : `${cfg.ownerEmail} is now permanently set as the Admin Owner!`,
      );
      autoCloudRestoredRef.current = true;
      await syncNowToCloud(false);
    } catch (err) {
      setCloudMsgTone('error');
      setCloudMsg(formatCloudError(err));
    } finally {
      setCloudBusy(false);
    }
  };

  const handleAddAdminEmail = async (e: FormEvent) => {
    e.preventDefault();
    const email = newAdminEmail.trim().toLowerCase();
    if (!isValidAdminEmail(email)) {
      setCloudMsgTone('error');
      setCloudMsg(
        lang === 'bn'
          ? 'সঠিক একটি জিমেইল বা ইমেইল ঠিকানা লিখুন।'
          : 'Enter a valid Gmail / email address.',
      );
      return;
    }
    setAdminEmailBusy(true);
    setCloudMsg(null);
    try {
      const existingList = cloudAccess.config?.adminEmails ?? (cloudUser?.email ? [cloudUser.email.toLowerCase()] : []);
      if (existingList.length >= 10 && !existingList.includes(email)) {
        setCloudMsgTone('error');
        setCloudMsg(
          lang === 'bn'
            ? 'সর্বোচ্চ ১০টি স্থায়ী এডমিন জিমেইল যোগ করা যাবে।'
            : 'You can add up to 10 permanent admin Gmails.',
        );
        return;
      }
      const next = Array.from(new Set([...existingList, email]));
      const updated = await saveAdminEmailsToCloud(next, true);
      setCloudAccess({
        status: 'authorized',
        config: updated,
        email: cloudUser?.email?.toLowerCase() ?? updated.ownerEmail,
        isOwner: true,
      });
      setNewAdminEmail('');
      setCloudMsgTone('success');
      setCloudMsg(
        lang === 'bn'
          ? `${email} স্থায়ী এডমিন তালিকায় যুক্ত হয়েছে!`
          : `${email} added to permanent admins!`,
      );
    } catch (err) {
      setCloudMsgTone('error');
      setCloudMsg(formatCloudError(err));
    } finally {
      setAdminEmailBusy(false);
    }
  };

  const handleRemoveAdminEmail = async (targetEmail: string) => {
    if (!cloudAccess.config) return;
    if (targetEmail === cloudAccess.config.ownerEmail) return;
    setAdminEmailBusy(true);
    setCloudMsg(null);
    try {
      const next = cloudAccess.config.adminEmails.filter((e) => e !== targetEmail);
      const updated = await saveAdminEmailsToCloud(next, false);
      setCloudAccess({
        status: 'authorized',
        config: updated,
        email: cloudUser?.email?.toLowerCase() ?? updated.ownerEmail,
        isOwner: true,
      });
      setCloudMsgTone('info');
      setCloudMsg(
        lang === 'bn'
          ? `${targetEmail} এডমিন তালিকা থেকে সরানো হয়েছে।`
          : `${targetEmail} removed from permanent admins.`,
      );
    } catch (err) {
      setCloudMsgTone('error');
      setCloudMsg(formatCloudError(err));
    } finally {
      setAdminEmailBusy(false);
    }
  };

  useEffect(() => {
    if (!open || !authSession || authSession.role !== 'admin') return;
    if (cloudAccess.status !== 'authorized') return;
    if (autoCloudRestoredRef.current) return;
    autoCloudRestoredRef.current = true;
    void restoreFromCloud(true)
      .then(() => fetchSubscribers())
      .catch((err) => {
        setCloudMsgTone('error');
        setCloudMsg(formatCloudError(err));
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, authSession, cloudAccess.status]);

  useEffect(() => {
    aiEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [aiMessages, aiLoading]);

  const fetchAuthStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const res = await fetchWithRetry('/api/auth/status', { cache: 'no-store' }, 1);
      if (res.ok) {
        const data = (await res.json()) as { adminSetupRequired: boolean };
        setSetupRequired(Boolean(data.adminSetupRequired));
      }
    } catch {
      // Ignore network failure
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const fetchSubscribers = useCallback(async () => {
    if (!authSession || authSession.role !== 'admin') return;
    setLoadingList(true);
    try {
      const [subsRes, devsRes, paysRes] = await Promise.all([
        authorizedFetch('/api/admin/subscribers'),
        authorizedFetch('/api/admin/devices'),
        authorizedFetch('/api/admin/payments'),
      ]);
      if (subsRes.status === 401 || devsRes.status === 401 || paysRes.status === 401) {
        // Attempt silent Google re-auth instead of calling explicit onLogout()
        if (onRefreshAdminSession) {
          await onRefreshAdminSession();
        }
        return;
      }
      if (subsRes.ok) {
        const data = (await subsRes.json()) as {
          subscribers: SubscriberRecord[];
          stats: AdminStats;
        };
        setSubscribers(data.subscribers);
        setStats(data.stats);
      }
      if (devsRes.ok) {
        const devData = (await devsRes.json()) as { devices: TrustedDeviceRecord[] };
        setTrustedDevices(devData.devices);
      }
      if (paysRes.ok) {
        const payData = (await paysRes.json()) as {
          payments: PaymentRequestRecord[];
        };
        setPaymentRequests(payData.payments);
      }
    } catch {
      // Keep current data visible on transient offline errors
    } finally {
      setLoadingList(false);
    }
  }, [authSession, authorizedFetch, onRefreshAdminSession]);

  useEffect(() => {
    if (!open) return;
    if (isAdmin) {
      void fetchSubscribers();
    } else {
      void fetchAuthStatus();
    }
  }, [open, isAdmin, fetchAuthStatus, fetchSubscribers]);

  const filteredSubs = useMemo(() => {
    const q = subSearch.trim().toLowerCase();
    if (!q) return subscribers;
    return subscribers.filter(
      (s) => s.name.toLowerCase().includes(q) || s.phone.includes(q),
    );
  }, [subscribers, subSearch]);

  if (!open) return null;

  const effectivePlans = getEffectivePlans(settingsForm);

  const handlePlanChange = (planId: '1m' | '3m' | '6m' | '1y') => {
    setNewPlanId(planId);
    const plan = effectivePlans.find((p) => p.id === planId);
    if (plan) {
      setNewAmount(String(plan.priceBdt));
      setNewCustomDays(String(plan.days));
    }
  };

  const handleAdminAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const trimmed = passcode.trim();
    if (!trimmed) return;

    setAuthSubmitting(true);
    try {
      const endpoint = setupRequired ? '/api/admin/setup' : '/api/admin/login';
      const requestInit: RequestInit = {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
        cache: 'no-store',
      };

      let res = await fetchWithRetry(endpoint, requestInit, 2);
      // Retry briefly if the backend container is waking up or restarting behind a proxy
      for (let retry = 0; retry < 2 && (res.status === 502 || res.status === 503 || res.status === 504); retry += 1) {
        await new Promise((resolve) => setTimeout(resolve, 900 * (retry + 1)));
        res = await fetchWithRetry(endpoint, requestInit, 1);
      }

      const contentType = res.headers.get('content-type') || '';
      const isJson = contentType.includes('application/json');
      const data = isJson ? await res.json().catch(() => null) : null;

      if (!isJson && (res.status === 404 || res.status === 405)) {
        setAuthError(
          lang === 'bn'
            ? 'এই হোস্টিংয়ে (যেমন GitHub Pages) ব্যাকএন্ড সার্ভার চালু নেই, তাই এডমিন প্যানেল লগইন করা যাচ্ছে না। অনুগ্রহ করে পূর্ণ সার্ভারসহ পাবলিশ করা লিংকটি ব্যবহার করুন।'
            : 'Backend server is not running on this static host (e.g. GitHub Pages). Please open the published full-stack app URL to use the Admin Panel.',
        );
        return;
      }

      if (!isJson && res.status >= 500) {
        setAuthError(
          lang === 'bn'
            ? 'সার্ভারটি এখন চালু হচ্ছে বা সাময়িকভাবে ব্যস্ত। ২–৩ সেকেন্ড পর আবার চেষ্টা করুন।'
            : 'The server is waking up or restarting. Please wait a few seconds and try again.',
        );
        return;
      }

      if (!res.ok) {
        if (data?.setupRequired) {
          setSetupRequired(true);
        }
        setAuthError(data?.error || t.adminInvalidPasscode);
        return;
      }
      if (!data?.token) {
        setAuthError(
          lang === 'bn'
            ? 'সার্ভার থেকে সঠিক তথ্য পাওয়া যায়নি।'
            : 'Unexpected response from server.',
        );
        return;
      }
      setPasscode('');
      setSetupRequired(false);
      onAdminAuthenticated(data as AuthSession);
    } catch {
      setAuthError(
        lang === 'bn'
          ? 'সার্ভারে এই মুহূর্তে সংযোগ হচ্ছে না। ইন্টারনেট সংযোগ চেক করে অথবা পেজটি রিলোড দিয়ে কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
          : 'Temporarily unable to reach the server. Please check your connection or refresh the page, then try again in a few seconds.',
      );
    } finally {
      setAuthSubmitting(false);
    }
  };

  const handleAddSubscriber = async (e: FormEvent) => {
    e.preventDefault();
    if (!authSession || authSession.role !== 'admin') return;
    setFormMsg(null);
    setFormSubmitting(true);
    try {
      const body = {
        name: newName.trim(),
        phone: newPhone.trim(),
        planId: newPlanId,
        days: newCustomDays.trim() ? Number(newCustomDays) : undefined,
        paymentMethod: newPaymentMethod,
        amountPaid: Number(newAmount) || 0,
        note: newNote.trim(),
        extendExisting,
      };
      const res = await adminFetch('/api/admin/subscribers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormMsg(data?.error || 'Error activating customer');
        return;
      }
      setNewName('');
      setNewPhone('');
      setNewCustomDays('');
      setNewNote('');
      setFormMsg(
        lang === 'bn'
          ? `সফলভাবে একটিভ হয়েছে: ${data.subscriber.phone}`
          : `Activated: ${data.subscriber.phone}`,
      );
      await fetchSubscribers();
      void syncNowToCloud(true);
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleSaveDevice = async (macRaw: string, labelRaw: string) => {
    if (!authSession || authSession.role !== 'admin') return;
    const normalized = normalizeMacInput(macRaw);
    if (!normalized) {
      setDeviceMsgIsError(true);
      setDeviceMsg(
        lang === 'bn'
          ? 'সঠিক MAC Address দিন (যেমন AA:BB:CC:DD:EE:FF)।'
          : 'Enter a valid MAC address (e.g. AA:BB:CC:DD:EE:FF).',
      );
      return;
    }
    setDeviceSubmitting(true);
    setDeviceMsg(null);
    setDeviceMsgIsError(false);
    try {
      const res = await adminFetch('/api/admin/devices', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({ mac: normalized, label: labelRaw.trim() || 'Admin Device' }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDeviceMsgIsError(true);
        setDeviceMsg(data?.error || 'Failed to add device');
        return;
      }
      if (bindThisBrowser) {
        saveDeviceMac(normalized);
        setBoundLocalMac(normalized);
      }
      setNewDeviceMac('');
      setBindThisBrowser(false);
      setDeviceMsg(
        lang === 'bn'
          ? `স্থায়ীভাবে সেভ হয়েছে: ${normalized}`
          : `Permanently saved: ${normalized}`,
      );
      await fetchSubscribers();
      void syncNowToCloud(true);
    } finally {
      setDeviceSubmitting(false);
    }
  };

  const handleToggleDevice = async (id: string, nextActive: boolean) => {
    if (!authSession || authSession.role !== 'admin') return;
    const res = await adminFetch(`/api/admin/devices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authSession.token}`,
      },
      body: JSON.stringify({ active: nextActive }),
    });
    if (res.ok) {
      await fetchSubscribers();
      void syncNowToCloud(true);
    }
  };

  const handleDeleteDevice = async (id: string, mac?: string) => {
    if (!authSession || authSession.role !== 'admin') return;
    const res = await adminFetch(`/api/admin/devices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authSession.token}` },
    });
    if (res.ok) {
      if (mac && boundLocalMac === mac) {
        clearSavedDeviceMac();
        setBoundLocalMac(null);
      }
      if (isVerifiedCloudAdmin()) {
        void deleteDeviceFromCloud(id).catch(() => {});
      }
      await fetchSubscribers();
    }
  };

  const handlePatchSubscriber = async (
    id: string,
    payload: { active?: boolean; addDays?: number },
  ) => {
    if (!authSession || authSession.role !== 'admin') return;
    const res = await adminFetch(`/api/admin/subscribers/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${authSession.token}`,
      },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      await fetchSubscribers();
      void syncNowToCloud(true);
    }
  };

  const handleDeleteSubscriber = async (id: string) => {
    if (!authSession || authSession.role !== 'admin') return;
    const res = await adminFetch(`/api/admin/subscribers/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${authSession.token}` },
    });
    if (res.ok) {
      if (isVerifiedCloudAdmin()) {
        void deleteSubscriberFromCloud(id).catch(() => {});
      }
      await fetchSubscribers();
    }
  };

  const handlePaymentAction = async (id: string, action: 'approve' | 'reject') => {
    if (!authSession || authSession.role !== 'admin' || actingPaymentId) return;
    setActingPaymentId(id);
    try {
      const res = await adminFetch(`/api/admin/payments/${encodeURIComponent(id)}/${action}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${authSession.token}` },
      });
      if (res.ok) {
        await fetchSubscribers();
        void syncNowToCloud(true);
      }
    } finally {
      setActingPaymentId(null);
    }
  };

  const sendAiMessage = async (customText?: string) => {
    if (!authSession || authSession.role !== 'admin' || aiLoading) return;
    const text = (customText ?? aiInput).trim();
    if (!text) return;

    const history: AdminAssistantChatTurn[] = aiMessages
      .filter((m) => !m.isError && m.id !== 'welcome')
      .slice(-8)
      .map((m) => ({ role: m.role, text: m.text }));

    const userMsg: AiUiMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
    };
    setAiMessages((prev) => [...prev, userMsg]);
    if (!customText) setAiInput('');
    setAiLoading(true);

    try {
      const res = await authorizedFetch('/api/admin/assistant', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ message: text, history }),
      });
      const data = (await res.json().catch(() => null)) as
        | (AdminAssistantResponse & { message?: string; error?: string })
        | null;

      if (res.status === 401) {
        if (onRefreshAdminSession) {
          await onRefreshAdminSession();
        }
        setAiMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            isError: true,
            text:
              lang === 'bn'
                ? 'সেশন যাচাই হচ্ছে। অনুগ্রহ করে কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
                : 'Refreshing admin session. Please try again in a few seconds.',
          },
        ]);
        return;
      }

      if (!res.ok || !data?.reply) {
        setAiMessages((prev) => [
          ...prev,
          {
            id: `e_${Date.now()}`,
            role: 'assistant',
            isError: true,
            text:
              data?.message ||
              data?.error ||
              (lang === 'bn'
                ? 'AI থেকে উত্তর পাওয়া যায়নি। আবার চেষ্টা করুন।'
                : 'Could not get a response from AI. Please try again.'),
          },
        ]);
        return;
      }

      setAiMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: 'assistant',
          text: data.reply,
          actions: Array.isArray(data.actions) ? data.actions : [],
        },
      ]);

      const scopes = Array.isArray(data.refreshScopes) ? data.refreshScopes : [];
      if (scopes.includes('admin')) {
        await fetchSubscribers();
      }
      if (scopes.length > 0 && onDataChanged) {
        onDataChanged(scopes);
      }
      if (scopes.length > 0) {
        void syncNowToCloud(true);
      }
    } catch {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: 'assistant',
          isError: true,
          text:
            lang === 'bn'
              ? 'নেটওয়ার্ক সমস্যার কারণে AI সার্ভারে সংযোগ করা যায়নি।'
              : 'Network error while reaching the AI server.',
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!authSession || authSession.role !== 'admin') return;
    setSettingsSaving(true);
    setSettingsMsg(null);
    try {
      const res = await adminFetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify(settingsForm),
      });
      const data = (await res.json().catch(() => null)) as { settings?: AppSettings; error?: string } | null;
      if (!res.ok || !data?.settings) {
        setSettingsMsg(data?.error || 'Failed to save settings.');
        return;
      }
      setSettingsForm(data.settings);
      setSettingsMsg(lang === 'bn' ? 'অ্যাপ সেটিংস সফলভাবে সেভ হয়েছে!' : 'App settings saved!');
      onDataChanged?.(['settings']);
      if (isVerifiedCloudAdmin()) {
        void pushSettingsToCloud(data.settings).catch(() => {});
      }
      void syncNowToCloud(true);
    } finally {
      setSettingsSaving(false);
    }
  };

  const savedLogoUrl = resolveBrandLogoUrl(appSettings?.brandLogoUrl);
  const currentLogoPreview = resolveBrandLogoUrl(settingsForm.brandLogoUrl);
  const hasUnsavedLogo = currentLogoPreview !== savedLogoUrl;
  const hasCustomLogo = currentLogoPreview !== DEFAULT_BRAND_LOGO || savedLogoUrl !== DEFAULT_BRAND_LOGO;

  const persistLogoUrl = async (nextLogoUrl: string, action: 'save' | 'delete') => {
    if (!authSession || authSession.role !== 'admin' || logoBusy) return;
    setLogoBusy(action);
    setLogoNotice(null);
    try {
      const res = await adminFetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authSession.token}`,
        },
        body: JSON.stringify({ brandLogoUrl: nextLogoUrl }),
      });
      const data = (await res.json().catch(() => null)) as { settings?: AppSettings; error?: string } | null;
      if (!res.ok || !data?.settings) {
        setLogoNotice({
          tone: 'error',
          text:
            data?.error ||
            (lang === 'bn' ? 'লোগো আপডেট করা যায়নি। আবার চেষ্টা করুন।' : 'Could not update logo. Please try again.'),
        });
        return;
      }
      setSettingsForm((prev) => ({ ...prev, brandLogoUrl: data.settings!.brandLogoUrl }));
      setLogoNotice({
        tone: 'success',
        text:
          action === 'save'
            ? lang === 'bn'
              ? 'লোগো সেভ হয়েছে — সফটওয়্যারের সব জায়গায় অটো পরিবর্তন হয়ে গেছে!'
              : 'Logo saved — updated automatically everywhere in the app!'
            : lang === 'bn'
              ? 'কাস্টম লোগো ডিলিট হয়েছে — মেইন ডিফল্ট লোগো চালু আছে।'
              : 'Custom logo deleted — default main logo restored everywhere.',
      });
      onDataChanged?.(['settings']);
      if (isVerifiedCloudAdmin()) {
        void pushSettingsToCloud(data.settings).catch(() => {});
      }
      void syncNowToCloud(true);
    } catch {
      setLogoNotice({
        tone: 'error',
        text: lang === 'bn' ? 'নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।' : 'Network error. Please try again.',
      });
    } finally {
      setLogoBusy(null);
    }
  };

  const handleDeleteLogo = () => {
    if (savedLogoUrl === DEFAULT_BRAND_LOGO) {
      setSettingsForm((prev) => ({ ...prev, brandLogoUrl: DEFAULT_BRAND_LOGO }));
      setLogoNotice({
        tone: 'info',
        text: lang === 'bn' ? 'সিলেক্ট করা ছবি বাদ দেওয়া হয়েছে।' : 'Selected image removed.',
      });
      return;
    }
    void persistLogoUrl(DEFAULT_BRAND_LOGO, 'delete');
  };

  const handleExportHtml = async () => {
    if (!authSession || authSession.role !== 'admin' || exportingHtml) return;
    setExportingHtml(true);
    setExportMsg(null);
    try {
      const res = await authorizedFetch('/api/admin/export-html');
      if (res.status === 401) {
        if (onRefreshAdminSession) {
          await onRefreshAdminSession();
        }
        setExportMsg(
          lang === 'bn'
            ? 'সেশন যাচাই হচ্ছে। কয়েক সেকেন্ড পর আবার চেষ্টা করুন।'
            : 'Refreshing admin session. Please try again in a few seconds.',
        );
        return;
      }
      if (!res.ok) {
        setExportMsg(lang === 'bn' ? 'HTML ফাইল এক্সপোর্ট ব্যর্থ হয়েছে।' : 'HTML export failed.');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'Fahim-Official-Smart-Live-TV-Extracted.html';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      setExportMsg(
        lang === 'bn'
          ? 'সম্পূর্ণ HTML Extract ফাইল (SSF-SMART-LIVE-TV-Extracted.html) ডাউনলোড হয়েছে!'
          : 'Extracted HTML backup downloaded!',
      );
    } catch {
      setExportMsg(lang === 'bn' ? 'নেটওয়ার্ক সমস্যার কারণে ডাউনলোড হয়নি।' : 'Download failed due to network error.');
    } finally {
      setExportingHtml(false);
    }
  };

  const pendingPaymentsCount = paymentRequests.filter((p) => p.status === 'pending').length;

  const shapeTiles: {
    id: 'cloud' | 'channels' | 'ai' | 'payments' | 'customers' | 'devices' | 'design' | 'settings' | 'backup';
    label: string;
    subtitle: string;
    icon: typeof LayoutDashboard;
    gradient: string;
    glow: string;
    badge?: string | number;
    badgeClass?: string;
  }[] = [
    {
      id: 'cloud',
      label: lang === 'bn' ? 'ক্লাউড ও জিমেইল' : 'Cloud & Gmail',
      subtitle: lang === 'bn' ? 'স্থায়ী ব্যাকআপ ও লগইন' : 'Permanent sync & login',
      icon: Cloud,
      gradient: 'from-emerald-400 via-teal-500 to-cyan-600',
      glow: 'shadow-[0_10px_24px_-6px_rgba(16,185,129,0.55)]',
      badge: cloudAccess.status === 'authorized' ? (lang === 'bn' ? 'চালু' : 'ON') : undefined,
      badgeClass: 'bg-white text-emerald-700',
    },
    {
      id: 'channels',
      label: lang === 'bn' ? 'চ্যানেল ও বিন' : 'Channels & Bin',
      subtitle: lang === 'bn' ? 'সার্চ, সিরিয়াল ও রিসাইকেল বিন' : 'Search, order & recycle bin',
      icon: ListOrdered,
      gradient: 'from-sky-400 via-blue-500 to-indigo-600',
      glow: 'shadow-[0_10px_24px_-6px_rgba(14,165,233,0.55)]',
      badge:
        channelCounts.totalHidden > 0
          ? `${channelCounts.totalHidden} বিন`
          : channelCounts.orderedCount > 0
            ? channelCounts.orderedCount
            : undefined,
      badgeClass: channelCounts.totalHidden > 0 ? 'bg-white text-rose-600' : 'bg-white text-sky-700',
    },
    {
      id: 'ai',
      label: lang === 'bn' ? 'AI সহায়ক' : 'AI Assistant',
      subtitle: lang === 'bn' ? 'লিখেই সব নিয়ন্ত্রণ করুন' : 'Chat to manage app',
      icon: Bot,
      gradient: 'from-violet-500 via-fuchsia-500 to-pink-500',
      glow: 'shadow-[0_10px_24px_-6px_rgba(217,70,239,0.55)]',
    },
    {
      id: 'payments',
      label: lang === 'bn' ? 'পেমেন্ট' : 'Payments',
      subtitle: lang === 'bn' ? 'অর্ডার অনুমোদন করুন' : 'Approve bKash requests',
      icon: CreditCard,
      gradient: 'from-orange-400 via-amber-500 to-rose-500',
      glow: 'shadow-[0_10px_24px_-6px_rgba(249,115,22,0.55)]',
      badge: pendingPaymentsCount > 0 ? pendingPaymentsCount : undefined,
      badgeClass: 'bg-white text-rose-600',
    },
    {
      id: 'customers',
      label: lang === 'bn' ? 'গ্রাহক' : 'Customers',
      subtitle: lang === 'bn' ? 'যোগ করুন ও তালিকা দেখুন' : 'Add & manage users',
      icon: Users,
      gradient: 'from-blue-500 via-indigo-500 to-cyan-500',
      glow: 'shadow-[0_10px_24px_-6px_rgba(59,130,246,0.55)]',
      badge: subscribers.length > 0 ? subscribers.length : undefined,
      badgeClass: 'bg-white/95 text-indigo-700',
    },
    {
      id: 'devices',
      label: lang === 'bn' ? 'ডিভাইস' : 'Devices',
      subtitle: lang === 'bn' ? 'অনুমোদিত MAC তালিকা' : 'Trusted MAC addresses',
      icon: MonitorSmartphone,
      gradient: 'from-cyan-400 via-sky-500 to-blue-600',
      glow: 'shadow-[0_10px_24px_-6px_rgba(6,182,212,0.55)]',
      badge: trustedDevices.length > 0 ? trustedDevices.length : undefined,
      badgeClass: 'bg-white/95 text-sky-700',
    },
    {
      id: 'design',
      label: lang === 'bn' ? 'লোগো ও ডিজাইন' : 'Logo & Design',
      subtitle: lang === 'bn' ? 'নাম, ছবি ও থিম কালার' : 'Logo, brand & theme',
      icon: Palette,
      gradient: 'from-pink-500 via-rose-500 to-purple-600',
      glow: 'shadow-[0_10px_24px_-6px_rgba(244,63,94,0.55)]',
    },
    {
      id: 'settings',
      label: lang === 'bn' ? 'অ্যাপ সেটিংস' : 'App Settings',
      subtitle: lang === 'bn' ? 'ট্রায়াল, নোটিশ ও APK লিংক' : 'Trial, notice & links',
      icon: Settings2,
      gradient: 'from-lime-500 via-emerald-500 to-teal-600',
      glow: 'shadow-[0_10px_24px_-6px_rgba(132,204,22,0.5)]',
    },
    {
      id: 'backup',
      label: lang === 'bn' ? 'HTML ব্যাকআপ' : 'HTML Backup',
      subtitle: lang === 'bn' ? 'ফাইল ও ডিভাইস শর্টকাট' : 'Export & launchers',
      icon: Download,
      gradient: 'from-amber-400 via-orange-500 to-pink-600',
      glow: 'shadow-[0_10px_24px_-6px_rgba(245,158,11,0.55)]',
    },
  ];

  const activeShape = shapeTiles.find((s) => s.id === activeTab) ?? null;

  return (
    <div
      className={
        inline
          ? 'w-full flex flex-col items-center justify-center'
          : 'fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-[#09061B]/85 overflow-y-auto'
      }
      role={inline ? 'region' : 'dialog'}
      aria-modal={inline ? undefined : 'true'}
      aria-labelledby="admin-modal-title"
    >
      {!isAdmin ? (
        <div className="w-full max-w-md p-[2px] rounded-2xl bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-amber-400 shadow-[0_0_40px_rgba(168,85,247,0.45)]">
          <div className="w-full bg-gradient-to-br from-[#1C144D] via-[#1B2259] to-[#2B1055] rounded-[14px] p-5 sm:p-6 overflow-hidden">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 via-fuchsia-500 to-amber-400 p-[1px] shrink-0 shadow-[0_0_16px_rgba(56,189,248,0.45)]">
                  <div className="w-full h-full rounded-[11px] bg-[#16103C] flex items-center justify-center text-cyan-300">
                    <KeyRound className="w-4 h-4" />
                  </div>
                </div>
                <h2
                  id="admin-modal-title"
                  className="font-display text-base sm:text-lg font-bold text-white truncate"
                >
                  {setupRequired ? t.adminSetupTitle : t.adminLoginTitle}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 rounded-lg flex items-center justify-center text-indigo-200 hover:text-white hover:bg-white/15 shrink-0 transition-colors"
                aria-label={t.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-indigo-100/85 mt-3 leading-relaxed">
              {statusLoading || autoRestoringAdmin
                ? lang === 'bn'
                  ? 'সংরক্ষিত Google এডমিন সেশন স্বয়ংক্রিয়ভাবে চালু হচ্ছে...'
                  : 'Restoring saved Google admin session...'
                : setupRequired
                  ? t.adminSetupDesc
                  : t.adminLoginDesc}
            </p>

            {/* 1-Tap Permanent Google Admin Sign-In */}
            <div className="mt-4 space-y-2.5">
              <button
                type="button"
                disabled={authSubmitting || autoRestoringAdmin}
                onClick={() => void handleLoginWithGoogle()}
                className="w-full min-h-[46px] py-2.5 px-4 rounded-xl bg-gradient-to-r from-emerald-400 via-teal-500 to-cyan-500 hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white border border-white/30 text-sm font-bold inline-flex items-center justify-center gap-2 transition-all text-center shadow-[0_8px_22px_-4px_rgba(16,185,129,0.55)]"
              >
                <Cloud className="w-4 h-4 shrink-0" />
                <span>
                  {autoRestoringAdmin
                    ? lang === 'bn'
                      ? 'সেশন রিস্টোর হচ্ছে...'
                      : 'Restoring session...'
                    : lang === 'bn'
                      ? 'Google দিয়ে স্থায়ী লগইন'
                      : 'Continue with Google'}
                </span>
              </button>
              {inPreviewIframe && typeof window !== 'undefined' && (
                <a
                  href={window.location.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[42px] py-2 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/25 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 text-center transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0 text-cyan-300" />
                  <span>
                    {lang === 'bn' ? 'নতুন ট্যাবে খুলে সাইন ইন করুন' : 'Open in Browser to Sign In'}
                  </span>
                </a>
              )}
              <div className="flex items-center gap-3 py-1">
                <div className="h-px flex-1 bg-gradient-to-r from-transparent via-cyan-300/40 to-fuchsia-400/40" />
                <span className="text-[11px] font-medium text-indigo-200/80 whitespace-nowrap">
                  {lang === 'bn' ? 'অথবা পাসকোড' : 'or passcode'}
                </span>
                <div className="h-px flex-1 bg-gradient-to-l from-transparent via-amber-300/40 to-fuchsia-400/40" />
              </div>
            </div>

            <form onSubmit={(e) => void handleAdminAuthSubmit(e)} className="mt-2 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-cyan-200 mb-1.5">
                  {t.adminPasscodeLabel}
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={passcode}
                  onChange={(e) => setPasscode(e.target.value)}
                  placeholder="•••••••"
                  className="w-full min-h-[44px] bg-[#0F0A2F] border border-cyan-400/40 rounded-xl px-3.5 py-2.5 text-sm font-mono text-white placeholder:text-indigo-300/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-fuchsia-500/35"
                />
              </div>

              {authError && (
                <p className="text-xs text-rose-100 bg-rose-500/25 border border-rose-300/45 rounded-xl px-3 py-2.5 leading-relaxed break-words">
                  {authError}
                </p>
              )}

              <button
                type="submit"
                disabled={authSubmitting || statusLoading}
                className="w-full min-h-[46px] py-2.5 rounded-xl bg-gradient-to-r from-fuchsia-500 via-purple-500 to-cyan-500 hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white border border-white/30 text-sm font-bold transition-all shadow-[0_8px_22px_-4px_rgba(217,70,239,0.55)]"
              >
                {authSubmitting
                  ? t.checkingAccess
                  : setupRequired
                    ? t.adminSetPasscodeBtn
                    : t.adminLoginBtn}
              </button>
            </form>

            {setupRequired && (
              <p className="text-[11px] text-indigo-200/75 mt-4 leading-relaxed">{t.adminEnvNote}</p>
            )}
          </div>
        </div>
      ) : (
        <div
          className={
            inline
              ? 'w-full max-w-6xl min-h-[calc(100vh-88px)] p-[1.5px] rounded-2xl bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-amber-400 shadow-[0_0_45px_rgba(168,85,247,0.35)] flex flex-col'
              : 'w-full max-w-5xl max-h-[92vh] sm:max-h-[90vh] p-[2px] rounded-2xl bg-gradient-to-r from-cyan-400 via-fuchsia-500 to-amber-400 shadow-[0_0_45px_rgba(168,85,247,0.42)] flex flex-col'
          }
        >
          <div className="w-full flex-1 min-h-0 flex flex-col bg-gradient-to-br from-[#1A1347] via-[#1B2259] to-[#26114D] rounded-[14px] overflow-hidden">
            {/* Luminous Glass Header */}
            <div className="px-3.5 sm:px-5 py-3 border-b border-white/15 flex items-center justify-between gap-2 shrink-0 bg-[#120D35]/95">
              <div className="flex items-center gap-2.5 min-w-0">
                {activeTab !== 'menu' ? (
                  <button
                    type="button"
                    onClick={() => setActiveTab('menu')}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-2.5 rounded-xl bg-gradient-to-r from-cyan-500/30 to-fuchsia-500/30 hover:from-cyan-500/45 hover:to-fuchsia-500/45 border border-white/25 text-white text-xs font-bold shrink-0 transition-all active:scale-95"
                    aria-label={lang === 'bn' ? 'মেনুতে ফিরুন' : 'Back to Menu'}
                  >
                    <ArrowLeft className="w-4 h-4 shrink-0" />
                    <span className="hidden sm:inline">{lang === 'bn' ? 'মেনু' : 'Menu'}</span>
                  </button>
                ) : (
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 via-fuchsia-500 to-amber-400 p-[1px] shrink-0 shadow-[0_0_14px_rgba(232,121,249,0.5)]">
                    <div className="w-full h-full rounded-[11px] bg-[#16103C] flex items-center justify-center text-cyan-300">
                      <Shield className="w-4 h-4" />
                    </div>
                  </div>
                )}
                <h2
                  id="admin-modal-title"
                  className="font-display text-sm sm:text-base font-bold text-white truncate"
                >
                  {activeShape
                    ? activeShape.label
                    : lang === 'bn'
                      ? 'এডমিন প্যানেল'
                      : 'Admin Panel'}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {!inline && (
                  <a
                    href="/admin"
                    onClick={(e) => {
                      e.preventDefault();
                      onClose();
                      window.dispatchEvent(new CustomEvent('ssf:navigate', { detail: '/admin' }));
                    }}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-cyan-500/25 hover:bg-cyan-500/40 border border-cyan-300/45 text-cyan-100 text-xs font-bold transition-colors whitespace-nowrap"
                    title={lang === 'bn' ? 'আলাদা এডমিন সফটওয়্যার খুলুন' : 'Open Separate Admin App'}
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden sm:inline">
                      {lang === 'bn' ? 'এডমিন অ্যাপ' : 'Admin App'}
                    </span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 hover:brightness-110 active:scale-95 text-white border border-white/30 text-xs font-bold transition-all whitespace-nowrap shadow-[0_4px_14px_rgba(245,158,11,0.45)]"
                >
                  <Tv className="w-3.5 h-3.5 shrink-0" />
                  <span className="hidden sm:inline">{t.adminFreeWatch}</span>
                  <span className="sm:hidden">{lang === 'bn' ? 'টিভি' : 'TV'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onLogout();
                    if (!inline) onClose();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 min-h-[38px] px-2.5 sm:px-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white transition-colors whitespace-nowrap"
                  title={t.logout}
                  aria-label={t.logout}
                >
                  <LogOut className="w-3.5 h-3.5 shrink-0 text-pink-300" />
                  <span className="hidden sm:inline">{t.logout}</span>
                </button>
                {!inline && (
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-9 h-9 rounded-xl flex items-center justify-center text-indigo-100 hover:text-white hover:bg-white/15 shrink-0 transition-colors"
                    aria-label={t.close}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>

            {/* Main Scrollable Viewport */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden p-3.5 sm:p-5 space-y-4 sm:space-y-5">
              {/* Sub-panel Top RGB Banner + Quick Back Button */}
              {activeShape && (
                <div
                  className={`rounded-2xl bg-gradient-to-r ${activeShape.gradient} p-3.5 sm:p-4 border border-white/30 flex items-center justify-between gap-3 ${activeShape.glow}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-white/20 border border-white/35 flex items-center justify-center text-white shrink-0">
                      <activeShape.icon className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm sm:text-base font-bold text-white truncate">
                        {activeShape.label}
                      </p>
                      <p className="text-xs text-white/90 truncate">{activeShape.subtitle}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('menu')}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-black/25 hover:bg-black/35 border border-white/30 text-white text-xs font-bold shrink-0 whitespace-nowrap transition-colors"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'মেনুতে ফিরুন' : 'All Shapes'}</span>
                  </button>
                </div>
              )}

              {/* MAIN HOME: EXCEL-STYLE RGB GLOSSY SHAPE BUTTONS */}
              {activeTab === 'menu' && (
                <div className="space-y-4 sm:space-y-5 min-w-0">
                  {/* 4 Vibrant Glossy KPI Stat Shapes */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-cyan-400 via-sky-500 to-blue-600 p-3.5 sm:p-4 border border-white/30 shadow-[0_8px_20px_-6px_rgba(14,165,233,0.55)] min-w-0">
                      <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/25 to-transparent pointer-events-none" />
                      <p className="relative text-[11px] sm:text-xs font-semibold text-white/90 truncate">
                        {t.adminTotalUsers}
                      </p>
                      <p className="relative font-display text-2xl sm:text-3xl font-extrabold text-white tabular-nums mt-0.5 drop-shadow-xs">
                        {stats.total}
                      </p>
                    </div>
                    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-400 via-green-500 to-teal-600 p-3.5 sm:p-4 border border-white/30 shadow-[0_8px_20px_-6px_rgba(16,185,129,0.55)] min-w-0">
                      <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/25 to-transparent pointer-events-none" />
                      <p className="relative text-[11px] sm:text-xs font-semibold text-white/90 truncate">
                        {t.adminActiveUsers}
                      </p>
                      <p className="relative font-display text-2xl sm:text-3xl font-extrabold text-white tabular-nums mt-0.5 drop-shadow-xs">
                        {stats.active}
                      </p>
                    </div>
                    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-rose-500 via-red-500 to-orange-500 p-3.5 sm:p-4 border border-white/30 shadow-[0_8px_20px_-6px_rgba(244,63,94,0.55)] min-w-0">
                      <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/25 to-transparent pointer-events-none" />
                      <p className="relative text-[11px] sm:text-xs font-semibold text-white/90 truncate">
                        {t.adminExpiredUsers}
                      </p>
                      <p className="relative font-display text-2xl sm:text-3xl font-extrabold text-white tabular-nums mt-0.5 drop-shadow-xs">
                        {stats.expired + stats.disabled}
                      </p>
                    </div>
                    <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-amber-400 via-yellow-500 to-orange-500 p-3.5 sm:p-4 border border-white/30 shadow-[0_8px_20px_-6px_rgba(245,158,11,0.55)] min-w-0">
                      <div className="absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/25 to-transparent pointer-events-none" />
                      <p className="relative text-[11px] sm:text-xs font-semibold text-slate-950/85 truncate">
                        {t.adminRevenue}
                      </p>
                      <p className="relative font-display text-2xl sm:text-3xl font-extrabold text-slate-950 tabular-nums mt-0.5">
                        ৳{stats.totalRevenueBdt}
                      </p>
                    </div>
                  </div>

                  {/* Section Label */}
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <p className="text-xs sm:text-sm font-bold text-cyan-200">
                      {lang === 'bn'
                        ? 'যেকোনো রঙিন বাটনে ক্লিক করে ফাংশন ওপেন করুন'
                        : 'Tap any colorful button to open a tool'}
                    </p>
                  </div>

                  {/* 9 Glossy 3D Excel-Style RGB Shape Buttons */}
                  <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
                    {shapeTiles.map((tile) => {
                      const Icon = tile.icon;
                      return (
                        <button
                          key={tile.id}
                          type="button"
                          onClick={() => setActiveTab(tile.id)}
                          className={`group relative overflow-hidden rounded-2xl bg-gradient-to-br ${tile.gradient} p-4 sm:p-5 border border-white/35 text-left flex flex-col justify-between min-h-[118px] sm:min-h-[132px] transition-all duration-150 hover:-translate-y-0.5 hover:brightness-110 active:scale-[0.96] cursor-pointer ${tile.glow}`}
                        >
                          {/* Top glossy bevel highlight (Excel Shape look) */}
                          <div className="absolute inset-x-0 top-0 h-[48%] bg-gradient-to-b from-white/30 to-white/0 pointer-events-none" />
                          <div className="absolute -right-5 -bottom-5 w-24 h-24 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.28)_0%,transparent_70%)] pointer-events-none" />

                          <div className="relative flex items-start justify-between gap-2 w-full">
                            <div className="w-11 h-11 rounded-xl bg-white/25 border border-white/40 flex items-center justify-center text-white shadow-inner group-hover:scale-105 transition-transform shrink-0">
                              <Icon className="w-5 h-5" />
                            </div>
                            {tile.badge !== undefined && (
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold tabular-nums shadow-xs shrink-0 ${
                                  tile.badgeClass ?? 'bg-white text-slate-900'
                                }`}
                              >
                                {tile.badge}
                              </span>
                            )}
                          </div>

                          <div className="relative mt-3 min-w-0">
                            <p className="text-sm sm:text-[15px] font-extrabold text-white leading-snug drop-shadow-xs truncate">
                              {tile.label}
                            </p>
                            <p className="text-[11px] sm:text-xs font-medium text-white/90 mt-0.5 leading-tight truncate">
                              {tile.subtitle}
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* PANEL: CLOUD BACKUP & PERMANENT ADMIN GMAIL */}
              {activeTab === 'cloud' && (
                <section className="rounded-2xl bg-[#14103B]/90 border border-emerald-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(16,185,129,0.35)] space-y-4 min-w-0">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-400 to-cyan-500 flex items-center justify-center text-white shrink-0 mt-0.5 shadow-md">
                      <Cloud className="w-5 h-5" />
                    </div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
                        {lang === 'bn'
                          ? 'ক্লাউড ব্যাকআপ ও স্থায়ী এডমিন জিমেইল'
                          : 'Cloud Backup & Permanent Admin Gmail'}
                      </h3>
                      <p className="text-xs sm:text-sm text-indigo-100/85 leading-relaxed break-words">
                        {cloudAccess.status === 'authorized' && cloudUser?.email
                          ? lang === 'bn'
                            ? `সংযুক্ত: ${cloudUser.email} — রিস্টার্ট হলেও লগআউট হবে না।`
                            : `Connected: ${cloudUser.email} — stays signed in across restarts.`
                          : cloudAccess.status === 'unclaimed' && cloudUser?.email
                            ? lang === 'bn'
                              ? `সংযুক্ত: ${cloudUser.email} — স্থায়ী এডমিন মালিক হিসেবে সেট করুন।`
                              : `Signed in as ${cloudUser.email} — claim permanent owner access below.`
                            : cloudAccess.status === 'unauthorized' && cloudUser?.email
                              ? lang === 'bn'
                                ? `সংযুক্ত: ${cloudUser.email} (অনুমোদিত এডমিন নয়)। অন্য জিমেইল বেছে নিন।`
                                : `Signed in as ${cloudUser.email} (not yet authorized as admin).`
                              : lang === 'bn'
                                ? 'Google জিমেইল একবার কানেক্ট করলে এডমিন লগইন ও সব তথ্য স্থায়ীভাবে সেভ থাকবে।'
                                : 'Connect your Google Gmail once to keep admin signed in and back up all records.'}
                      </p>
                    </div>
                  </div>

                  {/* Cloud Action Buttons */}
                  {cloudAccess.status === 'authorized' ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => void syncNowToCloud(false)}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white border border-white/25 text-xs font-bold transition-all shadow-md"
                      >
                        <CloudUpload className="w-4 h-4 shrink-0" />
                        <span>{lang === 'bn' ? 'এখনই সেভ করুন' : 'Save Now'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => void restoreFromCloud(false).then(() => fetchSubscribers())}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white border border-white/25 text-xs font-bold transition-all shadow-md"
                      >
                        <CloudDownload className="w-4 h-4 shrink-0" />
                        <span>{lang === 'bn' ? 'ফিরিয়ে আনুন' : 'Restore Backup'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => void handleCloudGoogleSignIn()}
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-xs text-white font-semibold transition-colors"
                      >
                        <span>{lang === 'bn' ? 'জিমেইল বদলান' : 'Switch Gmail'}</span>
                      </button>
                    </div>
                  ) : cloudAccess.status === 'unclaimed' ? (
                    <button
                      type="button"
                      disabled={cloudBusy}
                      onClick={() => void handleClaimOwner()}
                      className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 hover:brightness-110 disabled:opacity-50 text-white border border-white/30 text-xs sm:text-sm font-bold transition-all shadow-md"
                    >
                      <Shield className="w-4 h-4 shrink-0" />
                      <span>
                        {lang === 'bn' ? 'এই জিমেইল স্থায়ী এডমিন বানান' : 'Set as Permanent Admin Owner'}
                      </span>
                    </button>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={cloudBusy}
                        onClick={() => void handleCloudGoogleSignIn()}
                        className="min-h-[44px] w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-400 via-teal-500 to-cyan-500 hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white border border-white/30 text-xs sm:text-sm font-bold transition-all shadow-[0_8px_20px_-4px_rgba(16,185,129,0.5)]"
                      >
                        <Cloud className="w-4 h-4 shrink-0" />
                        <span className="truncate">
                          {cloudUser
                            ? lang === 'bn'
                              ? 'অন্য জিমেইল চেষ্টা করুন'
                              : 'Switch Google Account'
                            : lang === 'bn'
                              ? 'Google দিয়ে কানেক্ট করুন'
                              : 'Connect Google Cloud'}
                        </span>
                      </button>
                      {inPreviewIframe && typeof window !== 'undefined' && (
                        <a
                          href={window.location.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-white text-xs font-semibold transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0 text-cyan-300" />
                          <span className="truncate">
                            {lang === 'bn' ? 'ব্রাউজারে খুলে সাইন ইন' : 'Open in Browser'}
                          </span>
                        </a>
                      )}
                    </div>
                  )}

                  {/* Authorized Permanent Admin Gmails */}
                  {cloudAccess.status === 'authorized' && (
                    <div className="pt-3 border-t border-white/15 space-y-2.5 min-w-0">
                      <p className="text-xs font-semibold text-cyan-200">
                        {lang === 'bn'
                          ? 'অনুমোদিত এডমিন জিমেইল তালিকা'
                          : 'Authorized Admin Gmails'}
                      </p>
                      <div className="divide-y divide-white/10 rounded-xl bg-[#0E0B2D] border border-white/15">
                        {(cloudAccess.config?.adminEmails ??
                          (cloudUser?.email ? [cloudUser.email.toLowerCase()] : [])
                        ).map((email) => {
                          const isPrimary =
                            email === cloudAccess.config?.ownerEmail ||
                            (!cloudAccess.config && isBootstrapAdminEmail(email));
                          return (
                            <div
                              key={email}
                              className="flex items-center justify-between gap-2 px-3 py-2.5 min-w-0"
                            >
                              <span className="text-xs font-mono text-white truncate min-w-0">
                                {email}
                              </span>
                              {isPrimary ? (
                                <span className="text-[11px] font-bold text-amber-300 shrink-0">
                                  {lang === 'bn' ? 'মূল মালিক' : 'Owner'}
                                </span>
                              ) : (
                                cloudAccess.config && (
                                  <button
                                    type="button"
                                    disabled={adminEmailBusy}
                                    onClick={() => void handleRemoveAdminEmail(email)}
                                    className="p-1 text-rose-300 hover:text-rose-200 shrink-0"
                                    aria-label={`Remove ${email}`}
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )
                              )}
                            </div>
                          );
                        })}
                      </div>
                      <form onSubmit={(e) => void handleAddAdminEmail(e)} className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="email"
                          value={newAdminEmail}
                          onChange={(e) => setNewAdminEmail(e.target.value)}
                          placeholder={lang === 'bn' ? 'নতুন জিমেইল (name@gmail.com)' : 'Add Gmail (name@gmail.com)'}
                          className="flex-1 min-w-0 min-h-[42px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs text-white placeholder:text-indigo-200/50 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        />
                        <button
                          type="submit"
                          disabled={adminEmailBusy || !newAdminEmail.trim()}
                          className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-600 hover:brightness-110 disabled:opacity-50 text-white border border-white/25 text-xs font-bold whitespace-nowrap shrink-0 shadow-md"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'যোগ করুন' : 'Add Gmail'}</span>
                        </button>
                      </form>
                    </div>
                  )}

                  {cloudMsg && (
                    <p
                      className={`text-xs rounded-xl px-3 py-2.5 border break-words whitespace-pre-wrap ${
                        cloudMsgTone === 'error'
                          ? 'text-rose-100 bg-rose-500/25 border-rose-300/45'
                          : cloudMsgTone === 'success'
                            ? 'text-emerald-100 bg-emerald-500/25 border-emerald-300/45'
                            : 'text-indigo-100 bg-white/10 border-white/20'
                      }`}
                    >
                      {cloudMsg}
                    </p>
                  )}
                </section>
              )}

              {/* PANEL: CHANNELS, ORDERING & RECYCLE BIN */}
              {activeTab === 'channels' && (
                <AdminChannelsManager
                  lang={lang}
                  authorizedFetch={authorizedFetch}
                  onDataChanged={onDataChanged}
                  onSyncCloud={() => {
                    void syncNowToCloud(true);
                  }}
                  onCountsChange={setChannelCounts}
                />
              )}

              {/* PANEL: AI ADMIN ASSISTANT */}
              {activeTab === 'ai' && (
                <section className="rounded-2xl bg-[#14103B]/90 border border-fuchsia-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(217,70,239,0.35)] space-y-3.5 min-w-0">
                  <div className="flex items-start justify-between gap-3 min-w-0">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 via-fuchsia-500 to-pink-500 flex items-center justify-center text-white shrink-0 mt-0.5 shadow-md">
                        <Bot className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-white leading-snug">
                          {lang === 'bn' ? 'AI এডমিন সহায়ক' : 'AI Admin Assistant'}
                        </h3>
                        <p className="text-xs text-indigo-100/80 mt-0.5 leading-relaxed">
                          {lang === 'bn'
                            ? 'লিখেই গ্রাহক, পেমেন্ট, নোটিশ বা ট্রায়াল সময় নিয়ন্ত্রণ করুন।'
                            : 'Manage subscribers, payments, notices, and trial minutes by chat.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setAiMessages([
                          {
                            id: 'welcome',
                            role: 'assistant',
                            text:
                              lang === 'bn'
                                ? 'চ্যাট রিসেট হয়েছে। এখন নতুন নির্দেশ লিখুন!'
                                : 'Chat cleared. Send a new instruction!',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 min-h-[34px] px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white shrink-0 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-fuchsia-300" />
                      <span>{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
                    </button>
                  </div>

                  {/* Quick Prompts */}
                  <div className="flex flex-wrap gap-2">
                    {(lang === 'bn'
                      ? [
                          'মোট হিসাব দেখাও',
                          'পেন্ডিং পেমেন্ট দেখাও',
                          'চ্যানেল সিরিয়াল দেখাও',
                          'রিসাইকেল বিন দেখাও',
                          'এক্টিভ গ্রাহক তালিকা',
                          'ট্রায়াল ১০ মিনিট করো',
                        ]
                      : [
                          'Show dashboard overview',
                          'List pending payments',
                          'Show channel order',
                          'Show recycle bin',
                          'List active subscribers',
                          'Set trial to 10 minutes',
                        ]
                    ).map((chip, idx) => {
                      const chipGrads = [
                        'from-cyan-500/35 to-blue-500/35 border-cyan-300/40',
                        'from-amber-500/35 to-rose-500/35 border-amber-300/40',
                        'from-emerald-500/35 to-teal-500/35 border-emerald-300/40',
                        'from-fuchsia-500/35 to-purple-500/35 border-fuchsia-300/40',
                      ];
                      return (
                        <button
                          key={chip}
                          type="button"
                          disabled={aiLoading}
                          onClick={() => void sendAiMessage(chip)}
                          className={`px-3 py-1.5 rounded-xl bg-gradient-to-r ${chipGrads[idx % chipGrads.length]} hover:brightness-125 border text-xs font-semibold text-white transition-all disabled:opacity-50`}
                        >
                          {chip}
                        </button>
                      );
                    })}
                  </div>

                  {/* Chat Messages */}
                  <div className="max-h-64 overflow-y-auto rounded-xl bg-[#0E0B2D] border border-white/15 p-3 space-y-2.5">
                    {aiMessages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap break-words ${
                            msg.role === 'user'
                              ? 'bg-gradient-to-r from-fuchsia-500 to-cyan-500 text-white font-semibold shadow-md'
                              : msg.isError
                                ? 'bg-rose-500/25 border border-rose-300/40 text-rose-100'
                                : 'bg-white/10 border border-white/15 text-indigo-50'
                          }`}
                        >
                          {msg.text}
                          {msg.actions && msg.actions.length > 0 && (
                            <div className="mt-2 pt-2 border-t border-white/15 space-y-1">
                              {msg.actions.map((act, i) => (
                                <div
                                  key={`${msg.id}_${i}`}
                                  className={`flex items-center gap-1.5 text-[11px] font-semibold ${
                                    act.ok ? 'text-emerald-300' : 'text-rose-300'
                                  }`}
                                >
                                  {act.ok ? (
                                    <Check className="w-3 h-3 shrink-0" />
                                  ) : (
                                    <X className="w-3 h-3 shrink-0" />
                                  )}
                                  <span className="break-words min-w-0">{act.summary}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                    {aiLoading && (
                      <div className="flex justify-start">
                        <div className="rounded-xl px-3.5 py-2 bg-white/10 border border-white/15 text-xs text-cyan-200">
                          {lang === 'bn' ? 'কাজ করছে...' : 'Working...'}
                        </div>
                      </div>
                    )}
                    <div ref={aiEndRef} />
                  </div>

                  {/* Input Row */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void sendAiMessage();
                    }}
                    className="flex items-center gap-2 min-w-0"
                  >
                    <input
                      type="text"
                      value={aiInput}
                      onChange={(e) => setAiInput(e.target.value)}
                      placeholder={
                        lang === 'bn'
                          ? 'নির্দেশ লিখুন...'
                          : 'Ask AI... e.g. activate 017XXXXXXXX for 1 month'
                      }
                      className="flex-1 min-w-0 min-h-[44px] bg-[#0E0B2D] border border-fuchsia-400/40 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-indigo-200/50 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-fuchsia-500/30"
                    />
                    <button
                      type="submit"
                      disabled={aiLoading || !aiInput.trim()}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-violet-500 via-fuchsia-500 to-pink-500 hover:brightness-110 disabled:opacity-50 text-white border border-white/30 text-xs sm:text-sm font-bold shrink-0 shadow-md"
                    >
                      <Send className="w-4 h-4 shrink-0" />
                      <span className="hidden sm:inline">{lang === 'bn' ? 'পাঠান' : 'Send'}</span>
                    </button>
                  </form>
                </section>
              )}

              {/* PANEL: ONLINE PAYMENT REQUESTS */}
              {activeTab === 'payments' && (
                <section className="rounded-2xl bg-[#14103B]/90 border border-orange-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(249,115,22,0.35)] space-y-3.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <CreditCard className="w-4 h-4 text-amber-300 shrink-0" />
                      <h3 className="text-sm sm:text-base font-bold text-white truncate">
                        {t.adminPaymentsTitle}
                      </h3>
                      <span className="text-xs text-indigo-200/80 tabular-nums shrink-0">
                        · {paymentRequests.length}
                      </span>
                      {pendingPaymentsCount > 0 && (
                        <span className="text-xs font-bold text-amber-300 tabular-nums shrink-0">
                          · {pendingPaymentsCount} {t.adminPendingBadge}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void fetchSubscribers()}
                      disabled={loadingList}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white disabled:opacity-50 shrink-0"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 text-amber-300 ${loadingList ? 'animate-spin' : ''}`} />
                      <span>{lang === 'bn' ? 'রিফ্রেশ' : 'Refresh'}</span>
                    </button>
                  </div>

                  {paymentRequests.length === 0 ? (
                    <p className="text-xs text-indigo-200/80 py-6 text-center rounded-xl border border-white/15 bg-[#0E0B2D]">
                      {t.adminNoPayments}
                    </p>
                  ) : (
                    <>
                      {/* Mobile Cards */}
                      <div className="md:hidden divide-y divide-white/10 rounded-xl border border-white/15 bg-[#0E0B2D]">
                        {paymentRequests.map((pay) => (
                          <div key={pay.id} className="p-3.5 space-y-2.5 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-sm font-bold text-white truncate">{pay.name}</p>
                                <p className="text-xs font-mono text-cyan-300">{pay.orderId}</p>
                              </div>
                              <div className="text-right shrink-0">
                                <p className="text-sm font-mono font-bold text-emerald-300 tabular-nums">
                                  ৳{pay.amountBdt}
                                </p>
                                <p
                                  className={`text-[11px] font-bold ${
                                    pay.status === 'approved'
                                      ? 'text-emerald-300'
                                      : pay.status === 'rejected'
                                        ? 'text-rose-300'
                                        : 'text-amber-300'
                                  }`}
                                >
                                  {pay.status === 'approved'
                                    ? t.adminApprovedBadge
                                    : pay.status === 'rejected'
                                      ? t.adminRejectedBadge
                                      : t.adminPendingBadge}
                                </p>
                              </div>
                            </div>
                            <div className="text-xs text-indigo-200/80 space-y-0.5 font-mono break-all">
                              <p>{t.adminPhone}: <span className="text-white">{pay.phone}</span></p>
                              <p>{pay.method}: <span className="text-white">{pay.senderNumber}</span></p>
                              <p>TrxID: <span className="text-amber-200 font-semibold">{pay.txId}</span> · {pay.days}d</p>
                            </div>
                            {pay.status === 'pending' && (
                              <div className="grid grid-cols-2 gap-2 pt-1">
                                <button
                                  type="button"
                                  disabled={actingPaymentId === pay.id}
                                  onClick={() => void handlePaymentAction(pay.id, 'approve')}
                                  className="min-h-[38px] inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 hover:brightness-110 disabled:opacity-50 text-white border border-white/25 text-xs font-bold shadow-md"
                                >
                                  <Check className="w-3.5 h-3.5" />
                                  {t.adminApproveBtn}
                                </button>
                                <button
                                  type="button"
                                  disabled={actingPaymentId === pay.id}
                                  onClick={() => void handlePaymentAction(pay.id, 'reject')}
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-500/25 hover:bg-rose-500/40 border border-rose-300/40 disabled:opacity-50 text-rose-100 text-xs font-bold"
                                >
                                  {t.adminRejectBtn}
                                </button>
                              </div>
                            )}
                          </div>
                        ))}
                      </div>

                      {/* Desktop Table */}
                      <div className="hidden md:block overflow-x-auto rounded-xl border border-white/15 bg-[#0E0B2D]">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-white/15 text-cyan-200 bg-white/5">
                            <tr>
                              <th className="px-3.5 py-2.5 font-bold">{t.onlinePayOrderIdLabel}</th>
                              <th className="px-3.5 py-2.5 font-bold">{t.adminPhone}</th>
                              <th className="px-3.5 py-2.5 font-bold">{t.adminSenderCol}</th>
                              <th className="px-3.5 py-2.5 font-bold">TrxID</th>
                              <th className="px-3.5 py-2.5 font-bold">{t.adminAmount}</th>
                              <th className="px-3.5 py-2.5 font-bold">Status</th>
                              <th className="px-3.5 py-2.5 font-bold text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/10">
                            {paymentRequests.map((pay) => (
                              <tr key={pay.id} className="hover:bg-white/5">
                                <td className="px-3.5 py-2.5 font-mono text-cyan-300 font-semibold whitespace-nowrap">
                                  {pay.orderId}
                                  <span className="block text-[11px] text-indigo-200/80 font-sans font-normal">
                                    {pay.name}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-white whitespace-nowrap">
                                  {pay.phone}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono text-indigo-100 whitespace-nowrap">
                                  {pay.senderNumber}
                                  <span className="block text-[11px] text-indigo-200/65 font-sans">
                                    {pay.method}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 font-mono font-bold text-amber-200 whitespace-nowrap">
                                  {pay.txId}
                                </td>
                                <td className="px-3.5 py-2.5 font-mono tabular-nums font-bold text-emerald-300 whitespace-nowrap">
                                  ৳{pay.amountBdt}
                                  <span className="block text-[11px] text-indigo-200/65 font-sans font-normal">
                                    {pay.days}d
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 whitespace-nowrap">
                                  <span
                                    className={`font-bold ${
                                      pay.status === 'approved'
                                        ? 'text-emerald-300'
                                        : pay.status === 'rejected'
                                          ? 'text-rose-300'
                                          : 'text-amber-300'
                                    }`}
                                  >
                                    {pay.status === 'approved'
                                      ? t.adminApprovedBadge
                                      : pay.status === 'rejected'
                                        ? t.adminRejectedBadge
                                        : t.adminPendingBadge}
                                  </span>
                                </td>
                                <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                  {pay.status === 'pending' ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={actingPaymentId === pay.id}
                                        onClick={() => void handlePaymentAction(pay.id, 'approve')}
                                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-400 to-teal-500 hover:brightness-110 disabled:opacity-50 text-white text-[11px] font-bold"
                                      >
                                        <Check className="w-3 h-3" />
                                        {t.adminApproveBtn}
                                      </button>
                                      <button
                                        type="button"
                                        disabled={actingPaymentId === pay.id}
                                        onClick={() => void handlePaymentAction(pay.id, 'reject')}
                                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-300/40 disabled:opacity-50 text-rose-100 text-[11px] font-semibold"
                                      >
                                        {t.adminRejectBtn}
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-indigo-300/50">—</span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>
              )}

              {/* PANEL: CUSTOMERS */}
              {activeTab === 'customers' && (
                <div className="space-y-4 sm:space-y-5 min-w-0">
                  {/* Add / Activate Customer Form */}
                  <form
                    onSubmit={(e) => void handleAddSubscriber(e)}
                    className="rounded-2xl bg-[#14103B]/90 border border-blue-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(59,130,246,0.35)] space-y-4 min-w-0"
                  >
                    <h3 className="text-sm sm:text-base font-bold text-white">{t.adminAddSubscriber}</h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-cyan-200 mb-1">{t.adminPhone} *</label>
                        <input
                          type="tel"
                          required
                          value={newPhone}
                          onChange={(e) => setNewPhone(e.target.value)}
                          placeholder="01XXXXXXXXX"
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-cyan-200 mb-1">{t.adminCustomerName}</label>
                        <input
                          type="text"
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="Karim Ahmed"
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-cyan-200 mb-1">{t.adminPlan}</label>
                        <select
                          value={newPlanId}
                          onChange={(e) => handlePlanChange(e.target.value as '1m' | '3m' | '6m' | '1y')}
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        >
                          {effectivePlans.map((p) => (
                            <option key={p.id} value={p.id} className="bg-[#14103B] text-white">
                              {lang === 'bn' ? `${p.labelBn} (${p.priceBdt} টাকা)` : `${p.labelEn} (${p.priceBdt} BDT)`}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-cyan-200 mb-1">{t.adminCustomDays}</label>
                        <input
                          type="number"
                          min={1}
                          max={3650}
                          value={newCustomDays}
                          onChange={(e) => setNewCustomDays(e.target.value)}
                          placeholder="30"
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-cyan-200 mb-1">{t.adminPaymentMethod}</label>
                        <select
                          value={newPaymentMethod}
                          onChange={(e) => setNewPaymentMethod(e.target.value)}
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        >
                          <option value="bKash" className="bg-[#14103B] text-white">bKash</option>
                          <option value="Free" className="bg-[#14103B] text-white">Complimentary / Gift</option>
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-cyan-200 mb-1">{t.adminAmount}</label>
                        <input
                          type="number"
                          min={0}
                          value={newAmount}
                          onChange={(e) => setNewAmount(e.target.value)}
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                      <div className="sm:col-span-2 min-w-0">
                        <label className="block text-xs font-semibold text-cyan-200 mb-1">{t.adminNote}</label>
                        <input
                          type="text"
                          value={newNote}
                          onChange={(e) => setNewNote(e.target.value)}
                          placeholder="..."
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs font-medium text-indigo-100 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={extendExisting}
                          onChange={(e) => setExtendExisting(e.target.checked)}
                          className="accent-cyan-400 w-4 h-4 shrink-0"
                        />
                        <span>{t.adminExtendExisting}</span>
                      </label>

                      <div className="flex items-center justify-between sm:justify-end gap-3">
                        {formMsg && <span className="text-xs font-semibold text-emerald-300">{formMsg}</span>}
                        <button
                          type="submit"
                          disabled={formSubmitting}
                          className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-gradient-to-r from-blue-500 via-indigo-500 to-cyan-500 hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white border border-white/30 text-xs font-bold transition-all whitespace-nowrap shadow-md"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          {t.adminActivateBtn}
                        </button>
                      </div>
                    </div>
                  </form>

                  {/* Subscribers List */}
                  <section className="rounded-2xl bg-[#14103B]/90 border border-cyan-400/30 p-4 sm:p-5 shadow-md space-y-3.5 min-w-0">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <h3 className="text-sm sm:text-base font-bold text-white">
                        {t.adminTotalUsers}
                        <span className="ml-1.5 text-xs font-normal text-cyan-200 tabular-nums">
                          · {subscribers.length}
                        </span>
                      </h3>
                      <div className="relative w-full sm:w-64">
                        <Search className="w-3.5 h-3.5 text-cyan-300 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={subSearch}
                          onChange={(e) => setSubSearch(e.target.value)}
                          placeholder={t.adminSearchSub}
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl pl-8 pr-3 py-2 text-xs text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                    </div>

                    {loadingList ? (
                      <p className="text-xs text-cyan-200 py-6 text-center">{t.checkingAccess}</p>
                    ) : filteredSubs.length === 0 ? (
                      <p className="text-xs text-indigo-200/80 py-6 text-center rounded-xl border border-white/15 bg-[#0E0B2D]">
                        {t.adminNoSubs}
                      </p>
                    ) : (
                      <>
                        {/* Mobile Cards */}
                        <div className="md:hidden divide-y divide-white/10 rounded-xl border border-white/15 bg-[#0E0B2D]">
                          {filteredSubs.map((sub) => {
                            const rem = daysRemaining(sub.expiresAt);
                            const isExpired = sub.expiresAt <= Date.now();
                            const statusText = !sub.active
                              ? t.adminStatusDisabled
                              : isExpired
                                ? t.adminStatusExpired
                                : t.adminStatusActive;
                            const statusColor = !sub.active
                              ? 'text-amber-300'
                              : isExpired
                                ? 'text-rose-300'
                                : 'text-emerald-300';

                            return (
                              <div key={sub.id} className="p-3.5 space-y-2.5 min-w-0">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <p className="text-sm font-bold text-white truncate">{sub.name}</p>
                                    <p className="text-xs font-mono text-cyan-200 tabular-nums">{sub.phone}</p>
                                  </div>
                                  <span className={`text-xs font-bold shrink-0 ${statusColor}`}>
                                    {statusText}
                                  </span>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-indigo-200/80">
                                  <span>{sub.paymentMethod}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums font-semibold text-amber-200">৳{sub.amountPaid}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono tabular-nums">
                                    {formatDateShort(sub.expiresAt)} ({rem > 0 ? `${rem}d` : '0d'})
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 pt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => void handlePatchSubscriber(sub.id, { addDays: 30 })}
                                    className="flex-1 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-blue-500/40 to-cyan-500/40 hover:brightness-125 border border-cyan-300/35 text-white text-xs font-bold"
                                  >
                                    {t.adminExtend30}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handlePatchSubscriber(sub.id, { active: !sub.active })}
                                    className="flex-1 min-h-[36px] px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold"
                                  >
                                    {sub.active ? t.adminDisable : t.adminEnable}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleDeleteSubscriber(sub.id)}
                                    className="w-9 h-9 rounded-lg flex items-center justify-center bg-rose-500/25 hover:bg-rose-500/40 border border-rose-300/35 text-rose-200 shrink-0"
                                    aria-label={t.adminDelete}
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Desktop Table */}
                        <div className="hidden md:block overflow-x-auto rounded-xl border border-white/15 bg-[#0E0B2D]">
                          <table className="w-full text-left text-xs">
                            <thead className="border-b border-white/15 text-cyan-200 bg-white/5">
                              <tr>
                                <th className="px-3.5 py-2.5 font-bold">{t.adminCustomerName}</th>
                                <th className="px-3.5 py-2.5 font-bold">{t.adminPhone}</th>
                                <th className="px-3.5 py-2.5 font-bold">{t.adminPaymentMethod}</th>
                                <th className="px-3.5 py-2.5 font-bold">{t.activeUntil}</th>
                                <th className="px-3.5 py-2.5 font-bold">Status</th>
                                <th className="px-3.5 py-2.5 font-bold text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-white/10">
                              {filteredSubs.map((sub) => {
                                const rem = daysRemaining(sub.expiresAt);
                                const isExpired = sub.expiresAt <= Date.now();
                                const statusText = !sub.active
                                  ? t.adminStatusDisabled
                                  : isExpired
                                    ? t.adminStatusExpired
                                    : t.adminStatusActive;
                                const statusColor = !sub.active
                                  ? 'text-amber-300'
                                  : isExpired
                                    ? 'text-rose-300'
                                    : 'text-emerald-300';

                                return (
                                  <tr key={sub.id} className="hover:bg-white/5">
                                    <td className="px-3.5 py-2.5 text-white font-bold whitespace-nowrap">
                                      {sub.name}
                                    </td>
                                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-cyan-200 whitespace-nowrap">
                                      {sub.phone}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-indigo-100 whitespace-nowrap">
                                      {sub.paymentMethod} · <span className="font-mono tabular-nums font-semibold text-amber-200">৳{sub.amountPaid}</span>
                                    </td>
                                    <td className="px-3.5 py-2.5 font-mono tabular-nums text-indigo-100 whitespace-nowrap">
                                      {formatDateShort(sub.expiresAt)} ({rem > 0 ? `${rem}d` : '0d'})
                                    </td>
                                    <td className={`px-3.5 py-2.5 font-bold whitespace-nowrap ${statusColor}`}>
                                      {statusText}
                                    </td>
                                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                      <div className="inline-flex items-center gap-1.5">
                                        <button
                                          type="button"
                                          onClick={() => void handlePatchSubscriber(sub.id, { addDays: 30 })}
                                          className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-blue-500/40 to-cyan-500/40 hover:brightness-125 border border-cyan-300/35 text-white font-bold text-[11px]"
                                        >
                                          {t.adminExtend30}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handlePatchSubscriber(sub.id, { active: !sub.active })}
                                          className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white font-semibold text-[11px]"
                                        >
                                          {sub.active ? t.adminDisable : t.adminEnable}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => void handleDeleteSubscriber(sub.id)}
                                          className="p-1.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-300/35 text-rose-200"
                                          aria-label={t.adminDelete}
                                        >
                                          <Trash2 className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </>
                    )}
                  </section>
                </div>
              )}

              {/* PANEL: TRUSTED DEVICES */}
              {activeTab === 'devices' && (
                <section className="rounded-2xl bg-[#14103B]/90 border border-cyan-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(6,182,212,0.35)] space-y-4 min-w-0">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 via-sky-500 to-blue-600 flex items-center justify-center text-white shrink-0 mt-0.5 shadow-md">
                      <MonitorSmartphone className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-white">
                        {t.adminTrustedDevicesTitle}
                      </h3>
                      <p className="text-xs text-indigo-100/80 mt-1 leading-relaxed">
                        {lang === 'bn'
                          ? 'আপনার মোবাইল বা টিভির সঠিক MAC Address ম্যানুয়ালি বসিয়ে সেভ করুন — সেটি স্থায়ীভাবে সংরক্ষিত থাকবে।'
                          : 'Enter your exact device MAC address manually and save to keep it permanently authorized.'}
                      </p>
                    </div>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSaveDevice(newDeviceMac, newDeviceLabel);
                    }}
                    className="space-y-3"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-cyan-200 mb-1">
                          {t.adminMacAddressLabel} *
                        </label>
                        <input
                          type="text"
                          required
                          value={newDeviceMac}
                          onChange={(e) => setNewDeviceMac(e.target.value)}
                          placeholder="AA:BB:CC:DD:EE:FF"
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-cyan-200 mb-1">
                          {t.adminDeviceLabel}
                        </label>
                        <input
                          type="text"
                          value={newDeviceLabel}
                          onChange={(e) => setNewDeviceLabel(e.target.value)}
                          placeholder="My Phone / Smart TV"
                          className="w-full min-h-[40px] bg-[#0E0B2D] border border-cyan-400/35 rounded-xl px-3 py-2 text-xs text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/25"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={deviceSubmitting}
                        className="min-h-[42px] w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-400 via-sky-500 to-blue-600 hover:brightness-110 active:scale-[0.98] disabled:opacity-50 text-white border border-white/30 text-xs font-bold transition-all whitespace-nowrap shadow-md"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {t.adminAddDeviceBtn}
                      </button>
                    </div>

                    <label className="inline-flex items-start gap-2 text-xs font-medium text-indigo-100 cursor-pointer leading-relaxed">
                      <input
                        type="checkbox"
                        checked={bindThisBrowser}
                        onChange={(e) => setBindThisBrowser(e.target.checked)}
                        className="accent-cyan-400 w-4 h-4 mt-0.5 shrink-0"
                      />
                      <span>
                        {lang === 'bn'
                          ? 'এই ব্রাউজারেও এই MAC Address টি স্থায়ীভাবে সেভ রাখুন'
                          : 'Also save this MAC address on this browser so it stays unlocked'}
                      </span>
                    </label>
                  </form>

                  {deviceMsg && (
                    <p className={`text-xs font-semibold ${deviceMsgIsError ? 'text-rose-300' : 'text-emerald-300'}`}>
                      {deviceMsg}
                    </p>
                  )}

                  {trustedDevices.length === 0 ? (
                    <p className="text-xs text-indigo-200/80 py-5 text-center rounded-xl border border-white/15 bg-[#0E0B2D]">
                      {t.adminNoDevices}
                    </p>
                  ) : (
                    <>
                      {/* Mobile Cards */}
                      <div className="md:hidden divide-y divide-white/10 rounded-xl border border-white/15 bg-[#0E0B2D]">
                        {trustedDevices.map((dev) => {
                          const isOwnerDefault = dev.mac.toUpperCase() === 'FC:2A:46:A3:FB:17';
                          return (
                            <div key={dev.id} className="p-3.5 space-y-2 min-w-0">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-sm font-bold text-white truncate">
                                    {dev.label}
                                    {isOwnerDefault && (
                                      <span className="ml-1.5 text-[11px] font-semibold text-amber-300">
                                        · {lang === 'bn' ? 'মালিক' : 'Owner'}
                                      </span>
                                    )}
                                  </p>
                                  <p className="text-xs font-mono text-cyan-300 tabular-nums break-all">
                                    {dev.mac}
                                  </p>
                                </div>
                                <span
                                  className={`text-xs font-bold shrink-0 ${
                                    dev.active ? 'text-emerald-300' : 'text-amber-300'
                                  }`}
                                >
                                  {dev.active ? t.adminStatusActive : t.adminStatusDisabled}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => void handleToggleDevice(dev.id, !dev.active)}
                                  className="flex-1 min-h-[36px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white text-xs font-semibold"
                                >
                                  {dev.active ? t.adminDisable : t.adminEnable}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteDevice(dev.id, dev.mac)}
                                  className="w-9 h-9 rounded-lg flex items-center justify-center bg-rose-500/25 hover:bg-rose-500/40 border border-rose-300/35 text-rose-200 shrink-0"
                                  aria-label={t.adminDelete}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop Table */}
                      <div className="hidden md:block overflow-x-auto rounded-xl border border-white/15 bg-[#0E0B2D]">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-white/15 text-cyan-200 bg-white/5">
                            <tr>
                              <th className="px-3.5 py-2.5 font-bold">{t.adminDeviceLabel}</th>
                              <th className="px-3.5 py-2.5 font-bold">{t.adminMacAddressLabel}</th>
                              <th className="px-3.5 py-2.5 font-bold">Status</th>
                              <th className="px-3.5 py-2.5 font-bold text-right">Actions</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/10">
                            {trustedDevices.map((dev) => {
                              const isOwnerDefault = dev.mac.toUpperCase() === 'FC:2A:46:A3:FB:17';
                              return (
                                <tr key={dev.id} className="hover:bg-white/5">
                                  <td className="px-3.5 py-2.5 text-white font-bold whitespace-nowrap">
                                    {dev.label}
                                    {isOwnerDefault && (
                                      <span className="ml-2 text-[11px] font-semibold text-amber-300">
                                        · {lang === 'bn' ? 'মালিকের ডিফল্ট' : 'Owner Default'}
                                      </span>
                                    )}
                                  </td>
                                  <td className="px-3.5 py-2.5 font-mono tabular-nums text-cyan-300 font-semibold whitespace-nowrap">
                                    {dev.mac}
                                  </td>
                                  <td
                                    className={`px-3.5 py-2.5 font-bold whitespace-nowrap ${
                                      dev.active ? 'text-emerald-300' : 'text-amber-300'
                                    }`}
                                  >
                                    {dev.active ? t.adminStatusActive : t.adminStatusDisabled}
                                  </td>
                                  <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                    <div className="inline-flex items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => void handleToggleDevice(dev.id, !dev.active)}
                                        className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-white font-semibold text-[11px]"
                                      >
                                        {dev.active ? t.adminDisable : t.adminEnable}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteDevice(dev.id, dev.mac)}
                                        className="p-1.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-300/35 text-rose-200"
                                        aria-label={t.adminDelete}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </section>
              )}

              {/* PANEL: LOGO, BRAND & THEME DESIGN */}
              {activeTab === 'design' && (
                <form
                  onSubmit={(e) => void handleSaveSettings(e)}
                  className="space-y-4 min-w-0"
                >
                  <section className="rounded-2xl bg-[#14103B]/90 border border-pink-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(244,63,94,0.35)] space-y-4 min-w-0">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-pink-500 via-rose-500 to-purple-600 flex items-center justify-center text-white shrink-0 mt-0.5 shadow-md">
                        <Palette className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-white">
                          {lang === 'bn' ? 'লোগো, নাম ও থিম ডিজাইন' : 'Logo, Brand & Theme'}
                        </h3>
                        <p className="text-xs text-indigo-100/80 mt-0.5">
                          {lang === 'bn'
                            ? 'এখানে পরিবর্তন করলে পুরো সফটওয়্যারে সাথে সাথে আপডেট হবে।'
                            : 'Updates apply live across the entire app.'}
                        </p>
                      </div>
                    </div>

                    {/* Logo Picker */}
                    <div className="rounded-xl bg-[#0E0B2D] border border-white/15 p-3.5 space-y-3">
                      <input
                        ref={logoInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          handleLogoFileChange(e.target.files?.[0] ?? null);
                          e.currentTarget.value = '';
                        }}
                      />
                      <div className="flex items-center gap-3.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => logoInputRef.current?.click()}
                          title={lang === 'bn' ? 'ছবি পরিবর্তন করতে ট্যাপ করুন' : 'Tap to choose logo image'}
                          className="relative w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-slate-900 border-2 border-pink-400 hover:border-cyan-300 overflow-hidden flex items-center justify-center shrink-0 transition-colors cursor-pointer shadow-md"
                        >
                          <img
                            src={currentLogoPreview}
                            alt="Software logo"
                            className="w-full h-full object-cover"
                          />
                          <span className="absolute inset-x-0 bottom-0 bg-slate-950/85 py-0.5 flex items-center justify-center gap-1 text-[10px] font-bold text-amber-300">
                            <Upload className="w-2.5 h-2.5" />
                            {lang === 'bn' ? 'বদলান' : 'Edit'}
                          </span>
                        </button>
                        <div className="min-w-0 flex-1 space-y-2">
                          <p className="text-xs text-indigo-100/85 leading-relaxed">
                            {lang === 'bn'
                              ? 'ছবিতে ট্যাপ করে নতুন লোগো বেছে নিন, তারপর সেভ করুন।'
                              : 'Tap the image to select a new logo, then Save.'}
                          </p>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={logoBusy !== null || !hasUnsavedLogo}
                              onClick={() => void persistLogoUrl(currentLogoPreview, 'save')}
                              className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-emerald-400 to-teal-500 hover:brightness-110 disabled:opacity-45 disabled:cursor-not-allowed text-white border border-white/25 text-xs font-bold transition-all shadow-md"
                            >
                              {logoBusy === 'save' ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Check className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {logoBusy === 'save'
                                  ? lang === 'bn'
                                    ? 'সেভ হচ্ছে...'
                                    : 'Saving...'
                                  : lang === 'bn'
                                    ? 'সেভ'
                                    : 'Save'}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={logoBusy !== null || !hasCustomLogo}
                              onClick={handleDeleteLogo}
                              className="min-h-[36px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-rose-500/25 hover:bg-rose-500/40 border border-rose-300/40 disabled:opacity-40 disabled:cursor-not-allowed text-rose-100 text-xs font-bold transition-colors"
                            >
                              {logoBusy === 'delete' ? (
                                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {logoBusy === 'delete'
                                  ? lang === 'bn'
                                    ? 'ডিলিট হচ্ছে...'
                                    : 'Deleting...'
                                  : lang === 'bn'
                                    ? 'ডিলিট'
                                    : 'Delete'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                      {logoNotice && (
                        <p
                          className={`text-xs font-semibold px-3 py-2 rounded-lg border break-words ${
                            logoNotice.tone === 'success'
                              ? 'bg-emerald-500/25 border-emerald-300/40 text-emerald-100'
                              : logoNotice.tone === 'error'
                                ? 'bg-rose-500/25 border-rose-300/40 text-rose-100'
                                : 'bg-amber-500/25 border-amber-300/40 text-amber-100'
                          }`}
                        >
                          {logoNotice.text}
                        </p>
                      )}
                    </div>

                    {/* Brand Name & Tagline */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-pink-200 mb-1">
                          {lang === 'bn' ? 'সফটওয়্যারের মূল নাম' : 'Software Name'}
                        </label>
                        <input
                          type="text"
                          value={settingsForm.brandName}
                          onChange={(e) => setSettingsForm((prev) => ({ ...prev, brandName: e.target.value }))}
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-pink-400/35 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-pink-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-pink-200 mb-1">
                          {lang === 'bn' ? 'সাব-টাইটেল / ট্যাগলাইন' : 'Tagline / Subtitle'}
                        </label>
                        <input
                          type="text"
                          value={settingsForm.tagline}
                          onChange={(e) => setSettingsForm((prev) => ({ ...prev, tagline: e.target.value }))}
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-pink-400/35 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-pink-400/25"
                        />
                      </div>
                    </div>

                    {/* Theme Presets */}
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-pink-200">
                        {lang === 'bn' ? 'ব্যাকগ্রাউন্ড থিম' : 'Background Theme'}
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {(
                          [
                            { id: 'midnight', label: 'Midnight Indigo', grad: 'from-[#162447] via-[#1f4068] to-[#533483]' },
                            { id: 'ocean', label: 'Ocean Blue', grad: 'from-[#062c43] via-[#054569] to-[#0e7490]' },
                            { id: 'royal', label: 'Royal Purple', grad: 'from-[#2e1065] via-[#581c87] to-[#be185d]' },
                            { id: 'emerald', label: 'Emerald Teal', grad: 'from-[#064e3b] via-[#0f766e] to-[#047857]' },
                            { id: 'crimson', label: 'Crimson Ruby', grad: 'from-[#4c0519] via-[#9f1239] to-[#c2410c]' },
                            { id: 'sunset', label: 'Warm Sunset', grad: 'from-[#431407] via-[#9a3412] to-[#ca8a04]' },
                          ] as const
                        ).map((theme) => {
                          const active = settingsForm.themePreset === theme.id;
                          return (
                            <button
                              key={theme.id}
                              type="button"
                              onClick={() =>
                                setSettingsForm((prev) => ({ ...prev, themePreset: theme.id, bgColorHex: '' }))
                              }
                              className={`min-h-[44px] rounded-xl px-3 py-2 border text-left transition-all shadow-md ${
                                active
                                  ? 'border-cyan-300 ring-2 ring-cyan-300/60 scale-[1.01]'
                                  : 'border-white/25 hover:border-white/50'
                              } bg-gradient-to-br ${theme.grad}`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-white truncate">
                                  {theme.label}
                                </span>
                                {active && <Check className="w-3.5 h-3.5 text-amber-300 shrink-0" />}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Custom Colors + Text Size */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="rounded-xl bg-[#0E0B2D] border border-white/15 p-3 space-y-2 min-w-0">
                        <label className="block text-xs font-semibold text-pink-200">
                          {lang === 'bn' ? 'ব্যাকগ্রাউন্ড কালার' : 'Custom BG Color'}
                        </label>
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="color"
                            value={settingsForm.bgColorHex || '#0F1A36'}
                            onChange={(e) =>
                              setSettingsForm((prev) => ({ ...prev, bgColorHex: e.target.value.toUpperCase() }))
                            }
                            className="w-9 h-9 rounded-lg border border-white/30 bg-transparent cursor-pointer shrink-0"
                          />
                          <span className="text-xs font-mono text-white flex-1 truncate">
                            {settingsForm.bgColorHex || (lang === 'bn' ? 'ডিফল্ট' : 'Theme')}
                          </span>
                          {settingsForm.bgColorHex && (
                            <button
                              type="button"
                              onClick={() => setSettingsForm((prev) => ({ ...prev, bgColorHex: '' }))}
                              className="text-[11px] font-bold text-cyan-300 hover:underline shrink-0"
                            >
                              {lang === 'bn' ? 'রিসেট' : 'Clear'}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#0E0B2D] border border-white/15 p-3 space-y-2 min-w-0">
                        <label className="block text-xs font-semibold text-pink-200">
                          {lang === 'bn' ? 'অ্যাকসেন্ট কালার' : 'Custom Accent'}
                        </label>
                        <div className="flex items-center gap-2 min-w-0">
                          <input
                            type="color"
                            value={settingsForm.accentColorHex || '#F59E0B'}
                            onChange={(e) =>
                              setSettingsForm((prev) => ({ ...prev, accentColorHex: e.target.value.toUpperCase() }))
                            }
                            className="w-9 h-9 rounded-lg border border-white/30 bg-transparent cursor-pointer shrink-0"
                          />
                          <span className="text-xs font-mono text-white flex-1 truncate">
                            {settingsForm.accentColorHex || (lang === 'bn' ? 'ডিফল্ট' : 'Theme')}
                          </span>
                          {settingsForm.accentColorHex && (
                            <button
                              type="button"
                              onClick={() => setSettingsForm((prev) => ({ ...prev, accentColorHex: '' }))}
                              className="text-[11px] font-bold text-cyan-300 hover:underline shrink-0"
                            >
                              {lang === 'bn' ? 'রিসেট' : 'Clear'}
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="rounded-xl bg-[#0E0B2D] border border-white/15 p-3 space-y-2 min-w-0">
                        <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-pink-200">
                          <Type className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                          <span>{lang === 'bn' ? 'লেখার সাইজ' : 'Text Size'}</span>
                        </label>
                        <div className="grid grid-cols-3 gap-1.5">
                          {(
                            [
                              { id: 'normal', label: lang === 'bn' ? 'সাধারণ' : 'Normal' },
                              { id: 'large', label: lang === 'bn' ? 'বড়' : 'Large' },
                              { id: 'xlarge', label: lang === 'bn' ? 'আরও বড়' : 'XL' },
                            ] as const
                          ).map((sz) => (
                            <button
                              key={sz.id}
                              type="button"
                              onClick={() => setSettingsForm((prev) => ({ ...prev, fontScale: sz.id }))}
                              className={`min-h-[36px] rounded-lg text-xs font-bold border transition-all ${
                                settingsForm.fontScale === sz.id
                                  ? 'bg-gradient-to-r from-pink-500 to-purple-600 text-white border-white/35 shadow-md'
                                  : 'bg-white/10 text-indigo-100 border-white/15 hover:bg-white/20'
                              }`}
                            >
                              {sz.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/15">
                      {settingsMsg ? (
                        <span className="text-xs text-emerald-300 font-bold">{settingsMsg}</span>
                      ) : (
                        <span className="text-xs text-indigo-200/75">
                          {lang === 'bn'
                            ? 'নাম, থিম ও কালার সেভ করতে বাটনে চাপ দিন।'
                            : 'Tap Save Design to apply all changes live.'}
                        </span>
                      )}
                      <button
                        type="submit"
                        disabled={settingsSaving}
                        className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-pink-500 via-rose-500 to-purple-600 hover:brightness-110 disabled:opacity-50 text-white border border-white/30 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 shadow-md"
                      >
                        <Check className="w-4 h-4" />
                        <span>
                          {settingsSaving
                            ? lang === 'bn'
                              ? 'সেভ হচ্ছে...'
                              : 'Saving...'
                            : lang === 'bn'
                              ? 'ডিজাইন সেভ করুন'
                              : 'Save Design'}
                        </span>
                      </button>
                    </div>
                  </section>
                </form>
              )}

              {/* PANEL: APP SETTINGS, SUBSCRIPTION PRICES, CONTACTS & DOWNLOAD LINKS */}
              {activeTab === 'settings' && (
                <form
                  onSubmit={(e) => void handleSaveSettings(e)}
                  className="space-y-4 min-w-0"
                >
                  {/* 1. DYNAMIC SUBSCRIPTION PRICES & DURATIONS */}
                  <section className="rounded-2xl bg-[#14103B]/90 border border-amber-400/40 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(245,158,11,0.3)] space-y-4 min-w-0">
                    <div className="flex flex-wrap items-start justify-between gap-3 min-w-0">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-pink-500 flex items-center justify-center text-slate-950 shrink-0 mt-0.5 shadow-md">
                          <CreditCard className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-sm sm:text-base font-bold text-white">
                            {lang === 'bn'
                              ? 'সাবস্ক্রিপশন প্যাকেজের টাকা ও মেয়াদ পরিবর্তন'
                              : 'Subscription Plan Prices & Durations'}
                          </h3>
                          <p className="text-xs text-indigo-100/80 mt-0.5">
                            {lang === 'bn'
                              ? 'এখান থেকে যেকোনো প্যাকেজের দাম বাড়াতে বা কমাতে এবং দিনের সংখ্যা বদলাতে পারবেন। সেভ করলেই অ্যাপ ও পেমেন্ট সিস্টেমে সাথে সাথে আপডেট হবে।'
                              : 'Increase or decrease any plan price and adjust validity days. Saving updates the app and server-side checkout immediately.'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setSettingsForm((prev) => ({
                            ...prev,
                            price1m: 80,
                            price3m: 200,
                            price6m: 450,
                            price1y: 800,
                            days1m: 30,
                            days3m: 90,
                            days6m: 180,
                            days1y: 365,
                          }))
                        }
                        className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-amber-200 whitespace-nowrap shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ডিফল্ট দাম' : 'Reset Defaults'}</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {(
                        [
                          {
                            id: '1m',
                            titleBn: '১ মাস প্যাকেজ',
                            titleEn: '1 Month Plan',
                            priceKey: 'price1m',
                            daysKey: 'days1m',
                            border: 'border-sky-400/40',
                            accent: 'text-sky-200',
                          },
                          {
                            id: '3m',
                            titleBn: '৩ মাস প্যাকেজ',
                            titleEn: '3 Months Plan',
                            priceKey: 'price3m',
                            daysKey: 'days3m',
                            border: 'border-amber-400/45',
                            accent: 'text-amber-200',
                          },
                          {
                            id: '6m',
                            titleBn: '৬ মাস প্যাকেজ',
                            titleEn: '6 Months Plan',
                            priceKey: 'price6m',
                            daysKey: 'days6m',
                            border: 'border-fuchsia-400/40',
                            accent: 'text-fuchsia-200',
                          },
                          {
                            id: '1y',
                            titleBn: '১ বছর প্যাকেজ',
                            titleEn: '1 Year Plan',
                            priceKey: 'price1y',
                            daysKey: 'days1y',
                            border: 'border-emerald-400/45',
                            accent: 'text-emerald-200',
                          },
                        ] as const
                      ).map((plan) => (
                        <div
                          key={plan.id}
                          className={`rounded-xl bg-[#0E0B2D] border ${plan.border} p-3 space-y-2.5 min-w-0`}
                        >
                          <p className={`text-xs font-extrabold ${plan.accent}`}>
                            {lang === 'bn' ? plan.titleBn : plan.titleEn}
                          </p>
                          <div className="min-w-0">
                            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                              {lang === 'bn' ? 'দাম (টাকা / ৳)' : 'Price (BDT / ৳)'}
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={100000}
                              value={settingsForm[plan.priceKey]}
                              onChange={(e) =>
                                setSettingsForm((prev) => ({
                                  ...prev,
                                  [plan.priceKey]: Math.max(1, Math.min(100000, Number(e.target.value) || 1)),
                                }))
                              }
                              className="w-full min-h-[40px] bg-[#14103B] border border-amber-400/40 rounded-lg px-3 py-1.5 text-sm font-mono font-bold text-amber-200 focus:outline-none focus:border-amber-300 focus:ring-2 focus:ring-amber-400/25"
                            />
                          </div>
                          <div className="min-w-0">
                            <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                              {lang === 'bn' ? 'মেয়াদ (দিন)' : 'Duration (Days)'}
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={3650}
                              value={settingsForm[plan.daysKey]}
                              onChange={(e) =>
                                setSettingsForm((prev) => ({
                                  ...prev,
                                  [plan.daysKey]: Math.max(1, Math.min(3650, Number(e.target.value) || 1)),
                                }))
                              }
                              className="w-full min-h-[38px] bg-[#14103B] border border-white/20 rounded-lg px-3 py-1.5 text-xs font-mono text-white focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-cyan-400/20"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>

                  {/* 2. PAYMENT & CONTACT NUMBERS */}
                  <section className="rounded-2xl bg-[#14103B]/90 border border-pink-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(236,72,153,0.28)] space-y-4 min-w-0">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-pink-500 via-rose-500 to-orange-500 flex items-center justify-center text-white shrink-0 mt-0.5 shadow-md">
                        <Send className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-white">
                          {lang === 'bn'
                            ? 'পেমেন্ট ও যোগাযোগের নাম্বার'
                            : 'Payment & Contact Details'}
                        </h3>
                        <p className="text-xs text-indigo-100/80 mt-0.5">
                          {lang === 'bn'
                            ? 'নোটিশ বোর্ড, সাবস্ক্রিপশন পেজ ও সাপোর্ট সেকশনের সব নাম্বার ও ইমেইল এখান থেকেই বদলান।'
                            : 'Control the payment label, number, WhatsApp, helpline, and support email shown across the entire app.'}
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2 min-w-0">
                        <label className="block text-xs font-semibold text-pink-200 mb-1">
                          {lang === 'bn' ? 'পেমেন্ট পদ্ধতির নাম (লেবেল)' : 'Payment Method Label'}
                        </label>
                        <input
                          type="text"
                          maxLength={60}
                          value={settingsForm.paymentLabel}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, paymentLabel: e.target.value }))
                          }
                          placeholder="bKash / Standard Chartered"
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-pink-400/35 rounded-xl px-3 py-2 text-sm text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-pink-300 focus:ring-2 focus:ring-pink-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-pink-200 mb-1">
                          {lang === 'bn' ? 'পেমেন্ট নাম্বার (bKash / Bank)' : 'Payment Number'}
                        </label>
                        <input
                          type="text"
                          maxLength={22}
                          value={settingsForm.bkashNumber}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, bkashNumber: e.target.value }))
                          }
                          placeholder="+88018-42630091"
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-pink-400/35 rounded-xl px-3 py-2 text-sm font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-pink-300 focus:ring-2 focus:ring-pink-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-emerald-200 mb-1">
                          {lang === 'bn' ? 'WhatsApp সাপোর্ট নাম্বার' : 'WhatsApp Support Number'}
                        </label>
                        <input
                          type="text"
                          maxLength={22}
                          value={settingsForm.supportWhatsapp}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, supportWhatsapp: e.target.value }))
                          }
                          placeholder="+8801842630091"
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-emerald-400/35 rounded-xl px-3 py-2 text-sm font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-emerald-300 focus:ring-2 focus:ring-emerald-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-sky-200 mb-1">
                          {lang === 'bn' ? 'হেল্পলাইন নাম্বার (যেকোনো সময় কল)' : 'Helpline Number (24/7)'}
                        </label>
                        <input
                          type="text"
                          maxLength={22}
                          value={settingsForm.helplineNumber}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, helplineNumber: e.target.value }))
                          }
                          placeholder="+8809611290610"
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-sky-400/35 rounded-xl px-3 py-2 text-sm font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-sky-300 focus:ring-2 focus:ring-sky-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-sky-200 mb-1">
                          {lang === 'bn' ? 'সাপোর্ট ইমেইল' : 'Support Email'}
                        </label>
                        <input
                          type="email"
                          maxLength={120}
                          value={settingsForm.supportEmail}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, supportEmail: e.target.value }))
                          }
                          placeholder="Fahim53500@gmail.com"
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-sky-400/35 rounded-xl px-3 py-2 text-sm text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-sky-300 focus:ring-2 focus:ring-sky-400/25"
                        />
                      </div>
                    </div>
                  </section>

                  {/* 3. SOFTWARE FEATURE TOGGLES & DOWNLOAD LINKS */}
                  <section className="rounded-2xl bg-[#14103B]/90 border border-lime-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(132,204,22,0.3)] space-y-4 min-w-0">
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-lime-500 via-emerald-500 to-teal-600 flex items-center justify-center text-white shrink-0 mt-0.5 shadow-md">
                        <Settings2 className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm sm:text-base font-bold text-white">
                          {lang === 'bn'
                            ? 'সফটওয়্যার ফাংশন কন্ট্রোল ও ডাউনলোড লিংক'
                            : 'Feature Controls & Download Links'}
                        </h3>
                        <p className="text-xs text-indigo-100/80 mt-0.5">
                          {lang === 'bn'
                            ? 'ট্রায়াল, নোটিশ টিকার, নিচের নোটিশ বোর্ড, স্পোর্টস সূচি, ভাসমান WhatsApp বাটন, মেইনটেনেন্স ও APK লিংক চালু/বন্ধ করুন।'
                            : 'Turn app features ON/OFF and manage announcement text plus native APK/EXE URLs.'}
                        </p>
                      </div>
                    </div>

                    {/* All Feature ON/OFF Toggles */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                      {(
                        [
                          {
                            key: 'trialEnabled',
                            labelBn: 'ট্রায়াল সুবিধা চালু',
                            labelEn: 'Enable Trial Mode',
                            descBn: 'বন্ধ করলে শুধু সাবস্ক্রাইবাররা দেখতে পারবে',
                            descEn: 'Hide trial button & block trial starts',
                            tone: 'text-amber-200 border-amber-400/35',
                            accent: 'accent-amber-400',
                          },
                          {
                            key: 'announcementEnabled',
                            labelBn: 'উপরের স্ক্রলিং নোটিশ বার',
                            labelEn: 'Top Notice Ticker',
                            descBn: 'ভিডিও প্লেয়ারের নিচের চলমান নোটিশ',
                            descEn: 'Scrolling ticker under video player',
                            tone: 'text-pink-200 border-pink-400/35',
                            accent: 'accent-pink-400',
                          },
                          {
                            key: 'noticeBoardEnabled',
                            labelBn: 'নিচের নোটিশ বোর্ড',
                            labelEn: 'Bottom Notice Board',
                            descBn: 'পেজের নিচের ইংরেজি নোটিশ কার্ড',
                            descEn: 'English subscription notice card',
                            tone: 'text-emerald-200 border-emerald-400/35',
                            accent: 'accent-emerald-400',
                          },
                          {
                            key: 'sportsEnabled',
                            labelBn: 'খেলার সূচি ও স্পোর্টস হাব',
                            labelEn: 'Live Sports Fixtures',
                            descBn: 'লাইভ ম্যাচ সূচি বাটন ও প্যানেল',
                            descEn: 'Show match fixtures button & panel',
                            tone: 'text-cyan-200 border-cyan-400/35',
                            accent: 'accent-cyan-400',
                          },
                          {
                            key: 'floatingWhatsappEnabled',
                            labelBn: 'ভাসমান WhatsApp বাটন',
                            labelEn: 'Floating WhatsApp Button',
                            descBn: 'স্ক্রিনের নিচের ডানদিকের বাটন',
                            descEn: 'Corner WhatsApp support button',
                            tone: 'text-green-200 border-green-400/35',
                            accent: 'accent-green-400',
                          },
                          {
                            key: 'maintenanceMode',
                            labelBn: 'মেইনটেনেন্স সতর্কতা মোড',
                            labelEn: 'Maintenance Banner',
                            descBn: 'চালু করলে লাল মেইনটেনেন্স নোটিশ দেখাবে',
                            descEn: 'Display maintenance alert banner',
                            tone: 'text-rose-200 border-rose-400/40',
                            accent: 'accent-rose-500',
                          },
                        ] as const
                      ).map((toggle) => (
                        <label
                          key={toggle.key}
                          className={`flex items-start gap-2.5 rounded-xl bg-[#0E0B2D] border ${toggle.tone} p-3 cursor-pointer hover:bg-white/[0.06] transition-colors`}
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(settingsForm[toggle.key])}
                            onChange={(e) =>
                              setSettingsForm((prev) => ({ ...prev, [toggle.key]: e.target.checked }))
                            }
                            className={`${toggle.accent} w-4 h-4 mt-0.5 shrink-0`}
                          />
                          <div className="min-w-0">
                            <span className="block text-xs font-bold leading-snug">
                              {lang === 'bn' ? toggle.labelBn : toggle.labelEn}
                            </span>
                            <span className="block text-[11px] text-indigo-200/75 mt-0.5 leading-snug">
                              {lang === 'bn' ? toggle.descBn : toggle.descEn}
                            </span>
                          </div>
                        </label>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-lime-200 mb-1">
                          {lang === 'bn' ? 'ট্রায়াল সময় (মিনিট)' : 'Trial Duration (Minutes)'}
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={settingsForm.trialMinutes}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({
                              ...prev,
                              trialMinutes: Math.max(1, Math.min(60, Number(e.target.value) || 5)),
                            }))
                          }
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-emerald-400/35 rounded-xl px-3 py-2 text-sm font-mono text-white focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-emerald-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-lime-200 mb-1">
                          {lang === 'bn' ? 'অতিরিক্ত কাস্টম নোটিশ বার্তা' : 'Custom Announcement Text'}
                        </label>
                        <input
                          type="text"
                          value={settingsForm.announcementText}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, announcementText: e.target.value }))
                          }
                          placeholder={lang === 'bn' ? 'যেমন: আজ রাত ৮টায় লাইভ খেলা দেখুন!' : 'e.g. Live match tonight at 8 PM!'}
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-emerald-400/35 rounded-xl px-3 py-2 text-sm text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-emerald-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-lime-200 mb-1">Android Mobile APK URL</label>
                        <input
                          type="url"
                          value={settingsForm.androidApkUrl}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, androidApkUrl: e.target.value }))
                          }
                          placeholder="https://.../SSF-TV.apk"
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-emerald-400/35 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-emerald-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-lime-200 mb-1">Android TV APK URL</label>
                        <input
                          type="url"
                          value={settingsForm.androidTvApkUrl}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, androidTvApkUrl: e.target.value }))
                          }
                          placeholder="https://.../SSF-TV-Box.apk"
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-emerald-400/35 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-emerald-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-lime-200 mb-1">Windows / PC Installer URL</label>
                        <input
                          type="url"
                          value={settingsForm.windowsExeUrl}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, windowsExeUrl: e.target.value }))
                          }
                          placeholder="https://.../SSF-TV-Setup.exe"
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-emerald-400/35 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-emerald-400/25"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="block text-xs font-semibold text-lime-200 mb-1">iPhone App / Store URL</label>
                        <input
                          type="url"
                          value={settingsForm.iosAppUrl}
                          onChange={(e) =>
                            setSettingsForm((prev) => ({ ...prev, iosAppUrl: e.target.value }))
                          }
                          placeholder="https://apps.apple.com/..."
                          className="w-full min-h-[42px] bg-[#0E0B2D] border border-emerald-400/35 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-indigo-200/45 focus:outline-none focus:border-cyan-300 focus:ring-2 focus:ring-emerald-400/25"
                        />
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#0E0B2D] border border-cyan-400/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <p className="text-xs text-indigo-100/85 leading-relaxed min-w-0">
                        {lang === 'bn'
                          ? 'আসল Android .apk / Windows প্যাকেজ বানাতে PWABuilder ব্যবহার করে লিংক উপরে বসান।'
                          : 'Generate signed Android .apk / Windows packages on PWABuilder, then paste the URLs above.'}
                      </p>
                      <a
                        href={`https://www.pwabuilder.com/reportcard?site=${encodeURIComponent(
                          typeof window !== 'undefined' ? `${window.location.origin}/` : '',
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:brightness-110 border border-white/25 text-white text-xs font-bold whitespace-nowrap shrink-0 shadow-md"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>PWABuilder</span>
                      </a>
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/15">
                      {settingsMsg ? (
                        <span className="text-xs text-emerald-300 font-bold">{settingsMsg}</span>
                      ) : (
                        <span className="text-xs text-indigo-200/75">
                          {lang === 'bn'
                            ? 'উপরের সব দাম, নাম্বার ও ফাংশন পরিবর্তন সংরক্ষণ করতে সেভ বাটনে চাপ দিন।'
                            : 'Click Save All Settings to apply prices, contacts, and toggles live.'}
                        </span>
                      )}
                      <button
                        type="submit"
                        disabled={settingsSaving}
                        className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-lime-500 via-emerald-500 to-teal-600 hover:brightness-110 disabled:opacity-50 text-white border border-white/30 text-xs sm:text-sm font-bold whitespace-nowrap shrink-0 shadow-md"
                      >
                        <Check className="w-4 h-4" />
                        <span>
                          {settingsSaving
                            ? lang === 'bn'
                              ? 'সেভ হচ্ছে...'
                              : 'Saving...'
                            : lang === 'bn'
                              ? 'সব সেটিংস সেভ করুন'
                              : 'Save All Settings'}
                        </span>
                      </button>
                    </div>
                  </section>
                </form>
              )}

              {/* PANEL: BACKUP & LAUNCHERS */}
              {activeTab === 'backup' && (
                <section className="rounded-2xl bg-[#14103B]/90 border border-amber-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(245,158,11,0.35)] space-y-4 min-w-0">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 via-orange-500 to-pink-600 flex items-center justify-center text-white shrink-0 mt-0.5 shadow-md">
                      <FileCode2 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm sm:text-base font-bold text-white">
                        {lang === 'bn'
                          ? 'HTML Extract ও ডিভাইস লঞ্চার'
                          : 'HTML Backup & Device Launchers'}
                      </h3>
                      <p className="text-xs text-indigo-100/80 mt-1 leading-relaxed">
                        {lang === 'bn'
                          ? 'সম্পূর্ণ অ্যাপের ব্যাকআপ HTML ফাইল বা যেকোনো ডিভাইসের শর্টকাট এখান থেকে ডাউনলোড করুন।'
                          : 'Download the full extracted HTML snapshot or device-specific launcher shortcuts.'}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={exportingHtml}
                    onClick={() => void handleExportHtml()}
                    className="w-full min-h-[48px] flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-gradient-to-r from-amber-400 via-orange-500 to-pink-600 hover:brightness-110 active:scale-[0.98] disabled:opacity-60 text-white border border-white/30 text-sm font-bold transition-all shadow-md"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>
                      {exportingHtml
                        ? lang === 'bn'
                          ? 'তৈরি হচ্ছে...'
                          : 'Preparing...'
                        : lang === 'bn'
                          ? 'সম্পূর্ণ HTML Extract ডাউনলোড (.html)'
                          : 'Download Full Extracted HTML (.html)'}
                    </span>
                  </button>

                  {exportMsg && (
                    <p className="text-xs text-emerald-300 font-bold break-words">{exportMsg}</p>
                  )}

                  <div className="pt-3 border-t border-white/15 space-y-2.5">
                    <p className="text-xs font-semibold text-amber-200">
                      {lang === 'bn' ? 'ডিভাইস শর্টকাট লঞ্চার' : 'Device Shortcuts'}
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                      <a
                        href="/api/download/launcher?device=android"
                        download="SSF-SMART-LIVE-TV-Android-Mobile.html"
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-emerald-500/35 to-teal-500/35 hover:brightness-125 border border-emerald-300/35 text-xs font-bold text-white transition-all"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                        <span className="truncate">Android (.html)</span>
                      </a>
                      <a
                        href="/api/download/launcher?device=tv"
                        download="SSF-SMART-LIVE-TV-Android-TV.html"
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-cyan-500/35 to-blue-500/35 hover:brightness-125 border border-cyan-300/35 text-xs font-bold text-white transition-all"
                      >
                        <Download className="w-3.5 h-3.5 text-cyan-200 shrink-0" />
                        <span className="truncate">Android TV (.html)</span>
                      </a>
                      <a
                        href="/api/download/launcher?device=pc"
                        download="SSF-SMART-LIVE-TV-Laptop-PC.html"
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-indigo-500/35 to-purple-500/35 hover:brightness-125 border border-indigo-300/35 text-xs font-bold text-white transition-all"
                      >
                        <Download className="w-3.5 h-3.5 text-indigo-200 shrink-0" />
                        <span className="truncate">PC / Laptop (.html)</span>
                      </a>
                      <a
                        href="/api/download/launcher?device=ios"
                        download="SSF-SMART-LIVE-TV-iPhone.html"
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-pink-500/35 to-rose-500/35 hover:brightness-125 border border-pink-300/35 text-xs font-bold text-white transition-all"
                      >
                        <Download className="w-3.5 h-3.5 text-pink-200 shrink-0" />
                        <span className="truncate">iPhone (.html)</span>
                      </a>
                      <a
                        href="/api/download/windows-shortcut"
                        download="SSF-SMART-LIVE-TV.url"
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-sky-500/35 to-blue-600/35 hover:brightness-125 border border-sky-300/35 text-xs font-bold text-white transition-all"
                      >
                        <Download className="w-3.5 h-3.5 text-sky-200 shrink-0" />
                        <span className="truncate">Windows (.url)</span>
                      </a>
                      <a
                        href="/api/download/mac-shortcut"
                        download="SSF-SMART-LIVE-TV.webloc"
                        className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500/35 to-orange-500/35 hover:brightness-125 border border-amber-300/35 text-xs font-bold text-white transition-all"
                      >
                        <Download className="w-3.5 h-3.5 text-amber-200 shrink-0" />
                        <span className="truncate">Mac (.webloc)</span>
                      </a>
                    </div>
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
