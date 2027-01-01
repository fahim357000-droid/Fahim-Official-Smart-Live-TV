import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { APP_CONFIG, resolveBrandLogoUrl } from '../config/appConfig.ts';
import { resolveAdminApiUrl } from './adminApi.ts';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isBootstrapAdminEmail,
  isVerifiedGoogleUser,
} from '../firebase.ts';
import type {
  AppSettings,
  PaymentRequestRecord,
  SubscriberRecord,
  TrustedDeviceRecord,
} from '../types/tv.ts';

const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const MAC_RE = /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/;
const HEX_RE = /^#[0-9A-Fa-f]{6}$/;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ALLOWED_THEMES = new Set(['midnight', 'ocean', 'royal', 'emerald', 'crimson', 'sunset']);
const ALLOWED_FONTS = new Set(['normal', 'large', 'xlarge']);
const ALLOWED_PLANS = new Set(['1m', '3m', '6m', '1y', 'custom']);
const ALLOWED_PAY_PLANS = new Set(['1m', '3m', '6m', '1y']);
const ALLOWED_METHODS = new Set(['bKash', 'Nagad', 'Bank']);
const ALLOWED_STATUSES = new Set(['pending', 'approved', 'rejected']);

export interface AdminCloudConfig {
  ownerUid: string;
  ownerEmail: string;
  adminEmails: string[];
}

export type AdminAccessState =
  | { status: 'signed_out'; config: null }
  | { status: 'unclaimed'; config: null; email: string }
  | { status: 'authorized'; config: AdminCloudConfig | null; email: string; isOwner: boolean }
  | { status: 'unauthorized'; config: null; email: string };

let cachedOwnerConfig: AdminCloudConfig | null = null;
let cachedOwnerStatus: AdminAccessState['status'] = 'signed_out';

export function getCachedAdminAccess(): { status: AdminAccessState['status']; config: AdminCloudConfig | null } {
  return { status: cachedOwnerStatus, config: cachedOwnerConfig };
}

export function isVerifiedCloudAdmin(): boolean {
  const user = auth.currentUser;
  if (!isVerifiedGoogleUser(user)) return false;
  const email = user!.email!.trim().toLowerCase();
  if (isBootstrapAdminEmail(email)) return true;
  if (cachedOwnerConfig) {
    if (cachedOwnerConfig.ownerUid === user!.uid) return true;
    if (cachedOwnerConfig.adminEmails.includes(email)) return true;
  }
  return false;
}

function normalizeEmailList(raw: unknown, requiredEmail?: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (val: unknown) => {
    if (typeof val !== 'string') return;
    const cleaned = val.trim().toLowerCase().slice(0, 120);
    if (!cleaned || !EMAIL_RE.test(cleaned) || seen.has(cleaned)) return;
    seen.add(cleaned);
    out.push(cleaned);
  };
  if (requiredEmail) push(requiredEmail);
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (out.length >= 10) break;
      push(item);
    }
  }
  return out.slice(0, 10);
}

export function isValidAdminEmail(raw: string): boolean {
  const cleaned = raw.trim().toLowerCase();
  return cleaned.length >= 5 && cleaned.length <= 120 && EMAIL_RE.test(cleaned);
}

export async function fetchAdminAccessState(): Promise<AdminAccessState> {
  const user = auth.currentUser;
  if (!isVerifiedGoogleUser(user)) {
    cachedOwnerConfig = null;
    cachedOwnerStatus = 'signed_out';
    return { status: 'signed_out', config: null };
  }
  const email = user!.email!.trim().toLowerCase();
  const bootstrap = isBootstrapAdminEmail(email);

  try {
    const snap = await getDoc(doc(db, 'adminConfig', 'owner'));
    if (!snap.exists()) {
      cachedOwnerConfig = null;
      if (bootstrap) {
        cachedOwnerStatus = 'authorized';
        return { status: 'authorized', config: null, email, isOwner: true };
      }
      cachedOwnerStatus = 'unclaimed';
      return { status: 'unclaimed', config: null, email };
    }
    const d = snap.data() as Record<string, unknown>;
    const ownerEmail = typeof d.ownerEmail === 'string' ? d.ownerEmail.trim().toLowerCase() : '';
    const ownerUid = typeof d.ownerUid === 'string' ? d.ownerUid : '';
    const adminEmails = normalizeEmailList(d.adminEmails, ownerEmail);
    const config: AdminCloudConfig = { ownerUid, ownerEmail, adminEmails };
    const isOwner = ownerUid === user!.uid || ownerEmail === email;
    const allowed = bootstrap || isOwner || adminEmails.includes(email);

    if (allowed) {
      cachedOwnerConfig = config;
      cachedOwnerStatus = 'authorized';
      return { status: 'authorized', config, email, isOwner: isOwner || bootstrap };
    }
    cachedOwnerConfig = null;
    cachedOwnerStatus = 'unauthorized';
    return { status: 'unauthorized', config: null, email };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (bootstrap) {
      cachedOwnerConfig = null;
      cachedOwnerStatus = 'authorized';
      return { status: 'authorized', config: null, email, isOwner: true };
    }
    if (msg.includes('permission') || msg.includes('Missing or insufficient permissions')) {
      cachedOwnerConfig = null;
      cachedOwnerStatus = 'unauthorized';
      return { status: 'unauthorized', config: null, email };
    }
    // Network/offline fallback: keep existing cached authorization if email matches
    if (cachedOwnerConfig && (cachedOwnerConfig.ownerUid === user!.uid || cachedOwnerConfig.adminEmails.includes(email))) {
      cachedOwnerStatus = 'authorized';
      return {
        status: 'authorized',
        config: cachedOwnerConfig,
        email,
        isOwner: cachedOwnerConfig.ownerUid === user!.uid,
      };
    }
    throw err;
  }
}

export async function claimPermanentAdminOwner(): Promise<AdminCloudConfig> {
  const user = auth.currentUser;
  if (!isVerifiedGoogleUser(user)) {
    throw new Error('Please sign in with a verified Gmail account first.');
  }
  const email = user!.email!.trim().toLowerCase();
  const path = 'adminConfig/owner';
  const adminEmails = normalizeEmailList([email], email);
  try {
    await setDoc(doc(db, 'adminConfig', 'owner'), {
      ownerUid: user!.uid,
      ownerEmail: email,
      adminEmails,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const config: AdminCloudConfig = { ownerUid: user!.uid, ownerEmail: email, adminEmails };
    cachedOwnerConfig = config;
    cachedOwnerStatus = 'authorized';
    return config;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveAdminEmailsToCloud(
  nextEmailsRaw: string[],
  makeCurrentUserOwnerIfMissing = true,
): Promise<AdminCloudConfig> {
  const user = auth.currentUser;
  if (!isVerifiedGoogleUser(user)) {
    throw new Error('Please sign in with an authorized Gmail account first.');
  }
  const callerEmail = user!.email!.trim().toLowerCase();
  const path = 'adminConfig/owner';
  const existingSnap = await getDoc(doc(db, 'adminConfig', 'owner'));

  if (!existingSnap.exists()) {
    if (!makeCurrentUserOwnerIfMissing && !isBootstrapAdminEmail(callerEmail)) {
      throw new Error('Owner record not created yet.');
    }
    const adminEmails = normalizeEmailList(nextEmailsRaw, callerEmail);
    try {
      await setDoc(doc(db, 'adminConfig', 'owner'), {
        ownerUid: user!.uid,
        ownerEmail: callerEmail,
        adminEmails,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      const config: AdminCloudConfig = { ownerUid: user!.uid, ownerEmail: callerEmail, adminEmails };
      cachedOwnerConfig = config;
      cachedOwnerStatus = 'authorized';
      return config;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const d = existingSnap.data() as Record<string, unknown>;
  const ownerUid = typeof d.ownerUid === 'string' && d.ownerUid ? d.ownerUid : user!.uid;
  const ownerEmail =
    typeof d.ownerEmail === 'string' && EMAIL_RE.test(d.ownerEmail)
      ? d.ownerEmail.trim().toLowerCase()
      : callerEmail;
  const adminEmails = normalizeEmailList(nextEmailsRaw, ownerEmail);
  try {
    await updateDoc(doc(db, 'adminConfig', 'owner'), {
      ownerUid,
      ownerEmail,
      adminEmails,
      updatedAt: serverTimestamp(),
    });
    const config: AdminCloudConfig = { ownerUid, ownerEmail, adminEmails };
    cachedOwnerConfig = config;
    cachedOwnerStatus = 'authorized';
    return config;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  retries = 2,
): Promise<Response> {
  const targetInput = typeof input === 'string' ? resolveAdminApiUrl(input) : input;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await fetch(targetInput, init);
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to fetch');
}

function safeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return ID_RE.test(cleaned) ? cleaned : '';
}

function clampNum(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= min ? Math.min(max, Math.round(n)) : fallback;
}

function sanitizeSettingsPayload(raw: AppSettings) {
  const trimmedBrand = (raw.brandName || '').trim().slice(0, 120);
  return {
    brandName: trimmedBrand || '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥',
    brandLogoUrl:
      typeof raw.brandLogoUrl === 'string' && raw.brandLogoUrl.length <= 450_000
        ? resolveBrandLogoUrl(raw.brandLogoUrl)
        : APP_CONFIG.defaultLogoUrl,
    tagline: (raw.tagline || '').trim().slice(0, 120),
    themePreset: ALLOWED_THEMES.has(raw.themePreset) ? raw.themePreset : 'midnight',
    bgColorHex: HEX_RE.test(raw.bgColorHex || '') ? raw.bgColorHex.toUpperCase() : '',
    accentColorHex: HEX_RE.test(raw.accentColorHex || '') ? raw.accentColorHex.toUpperCase() : '',
    fontScale: ALLOWED_FONTS.has(raw.fontScale) ? raw.fontScale : 'large',
    trialEnabled: raw.trialEnabled !== false,
    trialMinutes: clampNum(raw.trialMinutes, 5, 1, 60),
    announcementEnabled: Boolean(raw.announcementEnabled),
    announcementText: (raw.announcementText || '').trim().slice(0, 220),
    noticeBoardEnabled: raw.noticeBoardEnabled !== false,
    sportsEnabled: raw.sportsEnabled !== false,
    floatingWhatsappEnabled: raw.floatingWhatsappEnabled !== false,
    maintenanceMode: Boolean(raw.maintenanceMode),
    paymentLabel: (raw.paymentLabel || APP_CONFIG.paymentLabel).trim().slice(0, 60),
    bkashNumber: (raw.bkashNumber || '').trim().slice(0, 22),
    supportWhatsapp: (raw.supportWhatsapp || '').trim().slice(0, 22),
    helplineNumber: (raw.helplineNumber || APP_CONFIG.helplineDisplay).trim().slice(0, 22),
    supportEmail: (raw.supportEmail || APP_CONFIG.supportEmail).trim().slice(0, 120),
    price1m: clampNum(raw.price1m, 80, 1, 100000),
    price3m: clampNum(raw.price3m, 200, 1, 100000),
    price6m: clampNum(raw.price6m, 450, 1, 100000),
    price1y: clampNum(raw.price1y, 800, 1, 100000),
    days1m: clampNum(raw.days1m, 30, 1, 3650),
    days3m: clampNum(raw.days3m, 90, 1, 3650),
    days6m: clampNum(raw.days6m, 180, 1, 3650),
    days1y: clampNum(raw.days1y, 365, 1, 3650),
    androidApkUrl: (raw.androidApkUrl || '').trim().slice(0, 500),
    androidTvApkUrl: (raw.androidTvApkUrl || '').trim().slice(0, 500),
    windowsExeUrl: (raw.windowsExeUrl || '').trim().slice(0, 500),
    iosAppUrl: (raw.iosAppUrl || '').trim().slice(0, 500),
    defaultChannelId: (raw.defaultChannelId || '').trim().slice(0, 120),
    updatedAt: serverTimestamp(),
  };
}

export interface CloudSnapshot {
  settings: AppSettings | null;
  channelOrder: string[];
  hiddenChannelIds?: string[];
  trustedDevices: TrustedDeviceRecord[];
  subscribers: SubscriberRecord[];
  paymentRequests: PaymentRequestRecord[];
}

function parseCloudAppSettings(d: Record<string, unknown>): AppSettings {
  return {
    brandName: String(d.brandName ?? APP_CONFIG.brandName),
    brandLogoUrl: resolveBrandLogoUrl(typeof d.brandLogoUrl === 'string' ? d.brandLogoUrl : null),
    tagline: String(d.tagline ?? 'বিশ্বব্যাপী লাইভ টিভি নেটওয়ার্ক'),
    themePreset: (ALLOWED_THEMES.has(String(d.themePreset))
      ? String(d.themePreset)
      : 'midnight') as AppSettings['themePreset'],
    bgColorHex: String(d.bgColorHex ?? ''),
    accentColorHex: String(d.accentColorHex ?? ''),
    fontScale: (ALLOWED_FONTS.has(String(d.fontScale))
      ? String(d.fontScale)
      : 'large') as AppSettings['fontScale'],
    trialEnabled: d.trialEnabled !== false,
    trialMinutes: clampNum(d.trialMinutes, 5, 1, 60),
    announcementEnabled: Boolean(d.announcementEnabled),
    announcementText: String(d.announcementText ?? ''),
    noticeBoardEnabled: d.noticeBoardEnabled !== false,
    sportsEnabled: d.sportsEnabled !== false,
    floatingWhatsappEnabled: d.floatingWhatsappEnabled !== false,
    maintenanceMode: Boolean(d.maintenanceMode),
    paymentLabel: String(d.paymentLabel ?? APP_CONFIG.paymentLabel) || APP_CONFIG.paymentLabel,
    bkashNumber: String(d.bkashNumber ?? APP_CONFIG.bkashNumber),
    supportWhatsapp: String(d.supportWhatsapp ?? APP_CONFIG.supportWhatsappDisplay),
    helplineNumber: String(d.helplineNumber ?? APP_CONFIG.helplineDisplay),
    supportEmail: String(d.supportEmail ?? APP_CONFIG.supportEmail),
    price1m: clampNum(d.price1m, 80, 1, 100000),
    price3m: clampNum(d.price3m, 200, 1, 100000),
    price6m: clampNum(d.price6m, 450, 1, 100000),
    price1y: clampNum(d.price1y, 800, 1, 100000),
    days1m: clampNum(d.days1m, 30, 1, 3650),
    days3m: clampNum(d.days3m, 90, 1, 3650),
    days6m: clampNum(d.days6m, 180, 1, 3650),
    days1y: clampNum(d.days1y, 365, 1, 3650),
    androidApkUrl: String(d.androidApkUrl ?? ''),
    androidTvApkUrl: String(d.androidTvApkUrl ?? ''),
    windowsExeUrl: String(d.windowsExeUrl ?? ''),
    iosAppUrl: String(d.iosAppUrl ?? ''),
    defaultChannelId: String(d.defaultChannelId ?? ''),
  };
}

export function subscribeToPublicSettings(
  onSettings: (settings: AppSettings) => void,
): () => void {
  return onSnapshot(
    doc(db, 'appConfig', 'settings'),
    (snap) => {
      if (!snap.exists()) return;
      onSettings(parseCloudAppSettings(snap.data() as Record<string, unknown>));
    },
    () => {
      // Ignore offline/permission errors for public settings fallback
    },
  );
}

export async function loadPublicCloudConfig(): Promise<{
  settings: AppSettings | null;
  channelOrder: string[] | null;
  hiddenChannelIds: string[] | null;
}> {
  let settings: AppSettings | null = null;
  let channelOrder: string[] | null = null;
  let hiddenChannelIds: string[] | null = null;
  try {
    const snap = await getDoc(doc(db, 'appConfig', 'settings'));
    if (snap.exists()) {
      settings = parseCloudAppSettings(snap.data() as Record<string, unknown>);
    }
  } catch {
    // Public config falls back gracefully to server settings if offline or not yet seeded
  }
  try {
    const ordSnap = await getDoc(doc(db, 'channelConfig', 'order'));
    if (ordSnap.exists()) {
      const ordData = ordSnap.data();
      const list = ordData?.order;
      if (Array.isArray(list)) {
        channelOrder = list.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 500);
      }
      const hidden = ordData?.hiddenIds;
      if (Array.isArray(hidden)) {
        hiddenChannelIds = hidden.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).slice(0, 1000);
      }
    }
  } catch {
    // Optional public fallback
  }
  return { settings, channelOrder, hiddenChannelIds };
}

export async function pushSettingsToCloud(settings: AppSettings): Promise<boolean> {
  if (!isVerifiedCloudAdmin()) return false;
  const path = 'appConfig/settings';
  try {
    await setDoc(doc(db, 'appConfig', 'settings'), sanitizeSettingsPayload(settings));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushChannelOrderToCloud(
  order: string[],
  hiddenChannelIds?: string[],
): Promise<boolean> {
  if (!isVerifiedCloudAdmin()) return false;
  const path = 'channelConfig/order';
  const cleanedOrder = order
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
    .map((x) => x.trim().slice(0, 120))
    .slice(0, 500);
  const payload: { order: string[]; hiddenIds?: string[]; updatedAt: ReturnType<typeof serverTimestamp> } = {
    order: cleanedOrder,
    updatedAt: serverTimestamp(),
  };
  if (Array.isArray(hiddenChannelIds)) {
    payload.hiddenIds = hiddenChannelIds
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .map((x) => x.trim().slice(0, 120))
      .slice(0, 1000);
  }
  try {
    await setDoc(doc(db, 'channelConfig', 'order'), payload);
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pushDeviceToCloud(dev: TrustedDeviceRecord): Promise<boolean> {
  if (!isVerifiedCloudAdmin()) return false;
  const id = safeId(dev.id);
  const mac = dev.mac.trim().toUpperCase();
  if (!id || !MAC_RE.test(mac)) return false;
  const path = `trustedDevices/${id}`;
  try {
    await setDoc(doc(db, 'trustedDevices', id), {
      id,
      mac,
      label: (dev.label || '').trim().slice(0, 80) || 'Saved Device',
      active: Boolean(dev.active),
      createdAtMs: Math.max(0, Number(dev.createdAt) || Date.now()),
      lastSeenAtMs: Math.max(0, Number(dev.lastSeenAt) || Date.now()),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDeviceFromCloud(deviceId: string): Promise<boolean> {
  if (!isVerifiedCloudAdmin()) return false;
  const id = safeId(deviceId);
  if (!id) return false;
  const path = `trustedDevices/${id}`;
  try {
    await deleteDoc(doc(db, 'trustedDevices', id));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pushSubscriberToCloud(sub: SubscriberRecord): Promise<boolean> {
  if (!isVerifiedCloudAdmin()) return false;
  const id = safeId(sub.id);
  const phone = (sub.phone || '').trim().slice(0, 20);
  if (!id || phone.length < 8) return false;
  const path = `subscribers/${id}`;
  try {
    await setDoc(doc(db, 'subscribers', id), {
      id,
      name: (sub.name || '').trim().slice(0, 80),
      phone,
      planId: ALLOWED_PLANS.has(sub.planId) ? sub.planId : 'custom',
      amountPaid: Math.max(0, Math.min(1_000_000, Number(sub.amountPaid) || 0)),
      note: (sub.note || '').trim().slice(0, 200),
      active: Boolean(sub.active),
      expiresAtMs: Math.max(0, Number(sub.expiresAt) || Date.now()),
      createdAtMs: Math.max(0, Number(sub.createdAt) || Date.now()),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSubscriberFromCloud(subId: string): Promise<boolean> {
  if (!isVerifiedCloudAdmin()) return false;
  const id = safeId(subId);
  if (!id) return false;
  const path = `subscribers/${id}`;
  try {
    await deleteDoc(doc(db, 'subscribers', id));
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function pushPaymentToCloud(pay: PaymentRequestRecord): Promise<boolean> {
  if (!isVerifiedCloudAdmin()) return false;
  const id = safeId(pay.id);
  const phone = (pay.phone || '').trim().slice(0, 20);
  if (!id || phone.length < 8 || !pay.txId) return false;
  const path = `paymentRequests/${id}`;
  try {
    await setDoc(doc(db, 'paymentRequests', id), {
      id,
      orderId: (pay.orderId || id).trim().slice(0, 40),
      name: (pay.name || '').trim().slice(0, 80),
      phone,
      senderNumber: (pay.senderNumber || '').trim().slice(0, 22),
      txId: pay.txId.trim().slice(0, 40),
      method: ALLOWED_METHODS.has(pay.method) ? pay.method : 'bKash',
      planId: ALLOWED_PAY_PLANS.has(pay.planId) ? pay.planId : '1m',
      days: Math.max(1, Math.min(3650, Math.round(Number(pay.days) || 30))),
      amountBdt: Math.max(0, Math.min(1_000_000, Number(pay.amountBdt) || 0)),
      status: ALLOWED_STATUSES.has(pay.status) ? pay.status : 'pending',
      createdAtMs: Math.max(0, Number(pay.createdAt) || Date.now()),
      reviewedAtMs: Math.max(0, Number(pay.reviewedAt) || 0),
      updatedAt: serverTimestamp(),
    });
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function pullFullCloudSnapshot(): Promise<CloudSnapshot> {
  if (!isVerifiedCloudAdmin()) {
    throw new Error('Admin Google verification required.');
  }
  const pub = await loadPublicCloudConfig();

  const trustedDevices: TrustedDeviceRecord[] = [];
  try {
    const devSnap = await getDocs(query(collection(db, 'trustedDevices'), limit(500)));
    devSnap.forEach((docItem) => {
      const d = docItem.data() as Record<string, unknown>;
      trustedDevices.push({
        id: String(d.id ?? docItem.id),
        mac: String(d.mac ?? ''),
        label: String(d.label ?? 'Saved Device'),
        active: Boolean(d.active),
        createdAt: Number(d.createdAtMs) || Date.now(),
        lastSeenAt: Number(d.lastSeenAtMs) || Date.now(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'trustedDevices');
  }

  const subscribers: SubscriberRecord[] = [];
  try {
    const subSnap = await getDocs(query(collection(db, 'subscribers'), limit(500)));
    subSnap.forEach((docItem) => {
      const d = docItem.data() as Record<string, unknown>;
      subscribers.push({
        id: String(d.id ?? docItem.id),
        name: String(d.name ?? ''),
        phone: String(d.phone ?? ''),
        planId: (ALLOWED_PLANS.has(String(d.planId)) ? String(d.planId) : 'custom') as SubscriberRecord['planId'],
        paymentMethod: 'bKash',
        amountPaid: Number(d.amountPaid) || 0,
        note: String(d.note ?? ''),
        active: Boolean(d.active),
        activatedAt: Number(d.createdAtMs) || Date.now(),
        expiresAt: Number(d.expiresAtMs) || Date.now(),
        createdAt: Number(d.createdAtMs) || Date.now(),
        updatedAt: Date.now(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'subscribers');
  }

  const paymentRequests: PaymentRequestRecord[] = [];
  try {
    const paySnap = await getDocs(query(collection(db, 'paymentRequests'), limit(500)));
    paySnap.forEach((docItem) => {
      const d = docItem.data() as Record<string, unknown>;
      paymentRequests.push({
        id: String(d.id ?? docItem.id),
        orderId: String(d.orderId ?? docItem.id),
        name: String(d.name ?? ''),
        phone: String(d.phone ?? ''),
        senderNumber: String(d.senderNumber ?? ''),
        txId: String(d.txId ?? ''),
        method: (ALLOWED_METHODS.has(String(d.method)) ? String(d.method) : 'bKash') as PaymentRequestRecord['method'],
        planId: (ALLOWED_PAY_PLANS.has(String(d.planId)) ? String(d.planId) : '1m') as PaymentRequestRecord['planId'],
        days: Number(d.days) || 30,
        amountBdt: Number(d.amountBdt) || 0,
        status: (ALLOWED_STATUSES.has(String(d.status)) ? String(d.status) : 'pending') as PaymentRequestRecord['status'],
        createdAt: Number(d.createdAtMs) || Date.now(),
        reviewedAt: Number(d.reviewedAtMs) || undefined,
        updatedAt: Date.now(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'paymentRequests');
  }

  return {
    settings: pub.settings,
    channelOrder: pub.channelOrder ?? [],
    hiddenChannelIds: pub.hiddenChannelIds ?? [],
    trustedDevices,
    subscribers,
    paymentRequests,
  };
}

export async function pushSnapshotToCloud(snapshot: CloudSnapshot): Promise<{
  devices: number;
  subscribers: number;
  payments: number;
}> {
  if (!isVerifiedCloudAdmin()) {
    throw new Error('Admin Google verification required.');
  }
  if (snapshot.settings) {
    await pushSettingsToCloud(snapshot.settings);
  }
  await pushChannelOrderToCloud(snapshot.channelOrder ?? [], snapshot.hiddenChannelIds ?? []);
  let devices = 0;
  for (const dev of snapshot.trustedDevices.slice(0, 500)) {
    if (await pushDeviceToCloud(dev)) devices += 1;
  }
  let subscribers = 0;
  for (const sub of snapshot.subscribers.slice(0, 500)) {
    if (await pushSubscriberToCloud(sub)) subscribers += 1;
  }
  let payments = 0;
  for (const pay of snapshot.paymentRequests.slice(0, 500)) {
    if (await pushPaymentToCloud(pay)) payments += 1;
  }
  return { devices, subscribers, payments };
}
