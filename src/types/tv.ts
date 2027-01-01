export interface StreamFeed {
  url: string;
  quality: string | null;
  userAgent?: string | null;
  referrer?: string | null;
}

export interface TvChannel {
  id: string;
  name: string;
  country: string;
  countryName: string;
  countryFlag: string;
  categories: string[];
  logo: string | null;
  streams: StreamFeed[];
  isFeatured?: boolean;
  isCustom?: boolean;
}

export interface CountrySummary {
  code: string;
  name: string;
  flag: string;
  count: number;
}

export interface CategorySummary {
  id: string;
  name: string;
  count: number;
}

export interface CatalogResponse {
  channels: TvChannel[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  countries: CountrySummary[];
  categories: CategorySummary[];
  totalCatalogChannels: number;
  featuredChannelId: string;
  streamsAuthorized?: boolean;
  channelOrder?: string[];
  hiddenChannelIds?: string[];
  hiddenChannelCount?: number;
}

export interface AdminChannelItem {
  id: string;
  name: string;
  country: string;
  countryName: string;
  countryFlag: string;
  categories: string[];
  logo: string | null;
  position: number | null;
  isPinned: boolean;
  isHidden: boolean;
}

export interface AdminChannelsResponse {
  channels: AdminChannelItem[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
  totalActive: number;
  totalHidden: number;
  orderedCount: number;
  channelOrder: string[];
  hiddenChannelIds: string[];
  pinnedTop: AdminChannelItem[];
}

export interface SubscriptionPlan {
  id: '1m' | '3m' | '6m' | '1y';
  days: number;
  priceBdt: number;
  labelBn: string;
  labelEn: string;
  durationBn: string;
  durationEn: string;
  badgeBn?: string;
  badgeEn?: string;
}

export interface SubscriberRecord {
  id: string;
  phone: string;
  name: string;
  planId: string;
  amountPaid: number;
  paymentMethod: string;
  txId?: string;
  activatedAt: number;
  expiresAt: number;
  active: boolean;
  note: string;
  createdAt: number;
  updatedAt: number;
}

export interface TrustedDeviceRecord {
  id: string;
  mac: string;
  label: string;
  active: boolean;
  createdAt: number;
  lastSeenAt: number;
}

export interface AuthSession {
  role: 'admin' | 'subscriber' | 'device' | 'trial';
  token: string;
  streamTicket: string;
  expiresAt: number;
  phone?: string;
  name?: string;
  email?: string;
  planId?: string;
  deviceMac?: string;
  deviceLabel?: string;
}

export type PaymentMethod = 'bKash';
export type PaymentRequestStatus = 'pending' | 'approved' | 'rejected';

export interface PaymentRequestRecord {
  id: string;
  orderId: string;
  phone: string;
  name: string;
  planId: '1m' | '3m' | '6m' | '1y';
  days: number;
  amountBdt: number;
  method: PaymentMethod;
  senderNumber: string;
  txId: string;
  status: PaymentRequestStatus;
  createdAt: number;
  updatedAt: number;
  reviewedAt?: number;
  autoVerified?: boolean;
  gatewayPaymentId?: string;
}

export interface PaymentConfigResponse {
  bkashAutoEnabled: boolean;
  smsAutoEnabled: boolean;
}

export interface AdminStats {
  total: number;
  active: number;
  expired: number;
  disabled: number;
  totalRevenueBdt: number;
  pendingPayments?: number;
}

export type NetworkMode = 'auto' | 'saver' | 'hd';

export type QualityPreset = 'auto' | '280' | '360' | '480' | '720' | '1080';

export type ThemePreset = 'midnight' | 'ocean' | 'royal' | 'emerald' | 'crimson' | 'sunset';
export type FontScale = 'normal' | 'large' | 'xlarge';

export interface AppSettings {
  brandName: string;
  brandLogoUrl: string;
  tagline: string;
  themePreset: ThemePreset;
  bgColorHex: string;
  accentColorHex: string;
  fontScale: FontScale;
  defaultChannelId: string;
  trialEnabled: boolean;
  trialMinutes: number;
  announcementEnabled: boolean;
  announcementText: string;
  noticeBoardEnabled: boolean;
  sportsEnabled: boolean;
  floatingWhatsappEnabled: boolean;
  maintenanceMode: boolean;
  paymentLabel: string;
  bkashNumber: string;
  supportWhatsapp: string;
  helplineNumber: string;
  supportEmail: string;
  price1m: number;
  price3m: number;
  price6m: number;
  price1y: number;
  days1m: number;
  days3m: number;
  days6m: number;
  days1y: number;
  androidApkUrl: string;
  androidTvApkUrl: string;
  windowsExeUrl: string;
  iosAppUrl: string;
}

export interface AdminAssistantAction {
  tool: string;
  summary: string;
  ok: boolean;
}

export interface AdminAssistantChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AdminAssistantResponse {
  reply: string;
  actions: AdminAssistantAction[];
  refreshScopes: Array<'admin' | 'catalog' | 'settings'>;
}

export type SportKind = 'cricket' | 'football' | 'basketball';
export type MatchState = 'live' | 'upcoming' | 'recent';

export interface SportsTeam {
  name: string;
  shortName: string;
  logo: string | null;
  score: string;
}

export interface SportsFixture {
  id: string;
  sport: SportKind;
  league: string;
  title: string;
  state: MatchState;
  statusDetail: string;
  summary: string;
  startTime: string;
  homeTeam: SportsTeam;
  awayTeam: SportsTeam;
}

export interface SportsFixturesResponse {
  fixtures: SportsFixture[];
  counts: {
    all: number;
    live: number;
    upcoming: number;
    recent: number;
    cricket: number;
    football: number;
    basketball: number;
  };
  updatedAt: number;
}

