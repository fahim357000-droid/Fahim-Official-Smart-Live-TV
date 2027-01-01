import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type Hls from 'hls.js';

let cachedHlsPromise: Promise<typeof import('hls.js').default> | null = null;
function loadHlsClass(): Promise<typeof import('hls.js').default> {
  if (!cachedHlsPromise) {
    cachedHlsPromise = import('hls.js').then((mod) => mod.default);
  }
  return cachedHlsPromise;
}
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Delete,
  Gamepad2,
  Heart,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RefreshCw,
  Shield,
  Signal,
  Trophy,
  Tv,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { APP_CONFIG, getEffectivePlans, resolveBrandLogoUrl, toBengaliDigits } from '../config/appConfig.ts';
import { TRANSLATIONS, type Lang } from '../i18n/translations.ts';
import type { AuthSession, QualityPreset, StreamFeed, SubscriptionPlan, TvChannel } from '../types/tv.ts';
import { ChannelLogo } from './ChannelLogo.tsx';
import broadcastStudioBackdrop from '../assets/images/broadcast_studio_backdrop_1796783408616.jpg';

interface VideoPlayerProps {
  channel: TvChannel | null;
  lang: Lang;
  isFavorite: boolean;
  onToggleFavorite: (channel: TvChannel) => void;
  onPrevChannel: () => void;
  onNextChannel: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  channelNumber?: number;
  totalChannels?: number;
  onSelectChannelByNumber?: (num: number) => boolean;
  getChannelNameByNumber?: (num: number) => string | null;
  authSession: AuthSession | null;
  onOpenSubscribe: (tab?: 'login' | 'plans') => void;
  onSessionExpired: () => void;
  onStartTrial: () => void;
  startingTrial?: boolean;
  trialError?: string | null;
  trialExpired?: boolean;
  trialRemainingSec?: number;
  trialTotalMinutes?: number;
  trialEnabled?: boolean;
  plans?: SubscriptionPlan[];
  brandName?: string;
  brandLogoUrl?: string;
  embeddedInFrame?: boolean;
  topRailSlot?: ReactNode;
  bottomRailSlot?: ReactNode;
  noticeSlot?: ReactNode;
  onOpenSportsSchedule?: () => void;
}

type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

interface QualityOption {
  index: number;
  label: string;
  height: number;
  bitrate: number;
}

interface NetworkInformationLike {
  effectiveType?: string;
  downlink?: number;
  saveData?: boolean;
}

const QUALITY_PRESETS: QualityPreset[] = ['auto', '280', '360', '480', '720', '1080'];
const QUALITY_STORAGE_KEY = 'ssf_tv_quality_preset_v1';
const DATA_SAVER_STORAGE_KEY = 'ssf_tv_data_saver_v1';
const TV_MODE_STORAGE_KEY = 'ssf_tv_remote_mode_v1';

function detectSmartTv(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get('tv') === '1') return true;
    const saved = localStorage.getItem(TV_MODE_STORAGE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // Ignore storage errors
  }
  const ua = navigator.userAgent || '';
  return /SmartTV|SMART-TV|Android\s*TV|AFT[A-Z0-9]|BRAVIA|Tizen|Web0S|webOS|NetCast|AppleTV|Roku|GoogleTV|HbbTV|Viera|CrKey|Shield|MIBOX|TV\s*Bro|Puffin\s*TV/i.test(
    ua,
  );
}

function getInitialBandwidthEstimate(): number {
  if (typeof navigator === 'undefined') return 380000;
  const conn = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  if (!conn) return 380000;
  if (conn.saveData) return 220000;
  if (typeof conn.downlink === 'number' && conn.downlink > 0) {
    // Convert Mbps to bps conservatively so frame 1 loads fast without starving weak networks
    return Math.max(180000, Math.min(4000000, Math.round(conn.downlink * 550000)));
  }
  const type = conn.effectiveType ?? '';
  if (type === 'slow-2g' || type === '2g') return 180000;
  if (type === '3g') return 350000;
  return 380000;
}

function detectLowNetwork(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
  if (!conn) return false;
  if (conn.saveData) return true;
  if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 1.2) return true;
  const type = conn.effectiveType ?? '';
  return type === 'slow-2g' || type === '2g' || type === '3g';
}

function formatBandwidthMbps(bps: number | null): string | null {
  if (!bps || !Number.isFinite(bps) || bps <= 0) return null;
  if (bps < 1_000_000) {
    return `${Math.round(bps / 1000)} Kbps`;
  }
  return `${(bps / 1_000_000).toFixed(1)} Mbps`;
}

function resolveLevelForPreset(preset: QualityPreset, levels: QualityOption[]): number {
  if (preset === 'auto' || levels.length === 0) return -1;
  const target = Number(preset);
  const withHeight = levels.filter((l) => l.height > 0);
  if (withHeight.length === 0) {
    // Fall back to sorting by bitrate when manifest omits height
    const sorted = [...levels].sort((a, b) => a.bitrate - b.bitrate);
    if (target <= 360) return sorted[0].index;
    if (target <= 480) return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.4))].index;
    if (target <= 720) return sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.7))].index;
    return sorted[sorted.length - 1].index;
  }

  // Exact or near match (e.g. 280p matches 288p/270p/240p cleanly)
  const exact = withHeight.find((l) => Math.abs(l.height - target) <= 24);
  if (exact) return exact.index;

  // Prefer the best stream at or below the requested target
  const underOrEqual = withHeight
    .filter((l) => l.height <= target)
    .sort((a, b) => b.height - a.height);
  if (underOrEqual.length > 0) return underOrEqual[0].index;

  // If all available levels exceed target (e.g., user chose 280p on a 480p-only stream), pick lowest
  const lowest = [...withHeight].sort((a, b) => a.height - b.height)[0];
  return lowest.index;
}

const NO_CORS_HOSTS = [
  'ekusheyserver.com',
  'app.ncare.live',
  'd3qs3d2rkhfqrt.cloudfront.net',
  'd2l4ar6y3mrs4k.cloudfront.net',
  'r.eu.cdn-redge.media',
  'playout.now3.amagi.tv',
  'dzkyvlfyge.erbvr.com',
  '3d46w.doyeltv.com',
  'stream.ads.ottera.tv',
];

function isAppleNativeHlsOnly(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Android|Edg|OPR|Firefox|FxiOS/i.test(ua);
  return isIos || isSafari;
}

function shouldAutoProxy(feed: StreamFeed): boolean {
  if (typeof window === 'undefined') return false;
  if (feed.userAgent || feed.referrer) return true;
  if (window.location.protocol === 'https:' && feed.url.startsWith('http://')) {
    return true;
  }
  try {
    const parsed = new URL(feed.url);
    const host = parsed.hostname.toLowerCase();
    if (NO_CORS_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
      return true;
    }
    // Non-standard HTTP ports frequently block browser CORS or fail mobile firewalls
    if (parsed.protocol === 'http:' && parsed.port && parsed.port !== '80') {
      return true;
    }
  } catch {
    // Ignore malformed URL
  }
  return false;
}

function buildStreamSrc(feed: StreamFeed, viaProxy: boolean, streamTicket?: string): string {
  if (!viaProxy) return feed.url;
  const params = new URLSearchParams({ url: feed.url });
  if (feed.userAgent) params.set('ua', feed.userAgent);
  if (feed.referrer) params.set('ref', feed.referrer);
  if (streamTicket) params.set('st', streamTicket);
  return `/api/stream-proxy?${params.toString()}`;
}

export function VideoPlayer({
  channel,
  lang,
  isFavorite,
  onToggleFavorite,
  onPrevChannel,
  onNextChannel,
  hasPrev,
  hasNext,
  channelNumber = 0,
  totalChannels = 0,
  onSelectChannelByNumber,
  getChannelNameByNumber,
  authSession,
  onOpenSubscribe,
  onSessionExpired,
  onStartTrial,
  startingTrial = false,
  trialError = null,
  trialExpired = false,
  trialRemainingSec: _trialRemainingSec = 0,
  trialTotalMinutes = 5,
  trialEnabled = true,
  plans,
  brandName = '𝓕𝓪𝓱𝓲𝓶 𝓞𝓯𝓯𝓲𝓬𝓲𝓪𝓵 𝓢𝓶𝓪𝓻𝓽 𝓛𝓲𝓿𝓮 𝓣𝓥',
  brandLogoUrl = APP_CONFIG.defaultLogoUrl,
  embeddedInFrame = false,
  topRailSlot,
  bottomRailSlot,
  noticeSlot,
  onOpenSportsSchedule,
}: VideoPlayerProps) {
  const [localTrialRemainingSec, setLocalTrialRemainingSec] = useState<number>(() =>
    authSession?.role === 'trial'
      ? Math.max(0, Math.ceil((authSession.expiresAt - Date.now()) / 1000))
      : _trialRemainingSec,
  );

  useEffect(() => {
    if (authSession?.role !== 'trial') {
      setLocalTrialRemainingSec(0);
      return;
    }
    const tick = () => {
      setLocalTrialRemainingSec(Math.max(0, Math.ceil((authSession.expiresAt - Date.now()) / 1000)));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [authSession?.role, authSession?.expiresAt]);
  const t = TRANSLATIONS[lang];
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const watchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstFrameDecodedRef = useRef(false);
  const stallRecoveryCountRef = useRef(0);
  const lastAdvancingTimeRef = useRef(0);
  const lastProgressAtRef = useRef(0);
  const failoverRef = useRef<() => void>(() => {});
  const triedFeedsRef = useRef<Set<number>>(new Set());
  const channelRef = useRef<TvChannel | null>(channel);
  const authSessionRef = useRef<AuthSession | null>(authSession);
  channelRef.current = channel;
  authSessionRef.current = authSession;

  const channelId = channel?.id ?? null;
  const primaryStreamUrl = channel?.streams[0]?.url ?? '';
  const authToken = authSession?.token ?? '';
  const streamTicket = authSession?.streamTicket ?? '';

  const [feedIndex, setFeedIndex] = useState(0);
  const [useProxy, setUseProxy] = useState(false);
  const [status, setStatus] = useState<PlaybackStatus>('idle');
  const [hasFirstFrame, setHasFirstFrame] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [muted, setMuted] = useState(false);
  const [autoplayMutedHint, setAutoplayMutedHint] = useState(false);
  const [volume, setVolume] = useState(0.85);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  const [tvMode, setTvMode] = useState<boolean>(() => detectSmartTv());
  const tvAutoFsDismissedRef = useRef(false);
  const osdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const digitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showChannelOsd, setShowChannelOsd] = useState(false);
  const [digitBuffer, setDigitBuffer] = useState('');
  const [remoteOpen, setRemoteOpen] = useState(false);
  const [remoteDigits, setRemoteDigits] = useState('');
  const [videoFitMode, setVideoFitMode] = useState<'fill' | 'cover' | 'crop' | 'contain'>(() => {
    try {
      const saved = localStorage.getItem('ssf_tv_fit_mode_v2');
      return saved === 'fill' || saved === 'cover' || saved === 'crop' || saved === 'contain'
        ? saved
        : 'fill';
    } catch {
      return 'fill';
    }
  });
  const [qualities, setQualities] = useState<QualityOption[]>([]);
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>(() => {
    try {
      const saved = localStorage.getItem(QUALITY_STORAGE_KEY) as QualityPreset | null;
      return saved && QUALITY_PRESETS.includes(saved) ? saved : 'auto';
    } catch {
      return 'auto';
    }
  });
  const [isLowNetwork] = useState<boolean>(() => detectLowNetwork());
  const [dataSaver, setDataSaver] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem(DATA_SAVER_STORAGE_KEY);
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch {
      // Ignore storage errors
    }
    return detectLowNetwork();
  });
  const [activeResolution, setActiveResolution] = useState<string | null>(null);
  const [estimatedBps, setEstimatedBps] = useState<number | null>(null);
  const lastErrorDetailRef = useRef<string | null>(null);
  const [lastErrorDetail, setLastErrorDetail] = useState<string | null>(null);
  const [preferNativeHls, setPreferNativeHls] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  // Sync clean channel title, brand name, and crisp official logo with mobile Chrome/OS media controls
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!channel || !authSession || status === 'idle' || status === 'error') {
      try {
        ms.playbackState = 'none';
        ms.metadata = null;
      } catch {
        // Ignore browsers with partial MediaSession support
      }
      return;
    }

    const logoSrc = (() => {
      try {
        const raw = brandLogoUrl || APP_CONFIG.defaultLogoUrl;
        return new URL(raw, window.location.origin).href;
      } catch {
        return APP_CONFIG.defaultLogoUrl;
      }
    })();

    try {
      if (typeof MediaMetadata !== 'undefined') {
        ms.metadata = new MediaMetadata({
          title: channel.name,
          artist: brandName,
          album: channel.countryName || channel.categories[0] || 'Live TV',
          artwork: [
            { src: logoSrc, sizes: '192x192', type: 'image/png' },
            { src: logoSrc, sizes: '512x512', type: 'image/png' },
          ],
        });
      }
      ms.playbackState = status === 'playing' ? 'playing' : status === 'paused' ? 'paused' : 'none';
      ms.setActionHandler('play', () => {
        void videoRef.current?.play().catch(() => {});
      });
      ms.setActionHandler('pause', () => {
        videoRef.current?.pause();
      });
      ms.setActionHandler('previoustrack', hasPrev ? () => onPrevChannel() : null);
      ms.setActionHandler('nexttrack', hasNext ? () => onNextChannel() : null);
    } catch {
      // Ignore unsupported action handlers on older browsers
    }

    return () => {
      try {
        ms.setActionHandler('play', null);
        ms.setActionHandler('pause', null);
        ms.setActionHandler('previoustrack', null);
        ms.setActionHandler('nexttrack', null);
      } catch {
        // Ignore
      }
    };
  }, [channel, authSession, status, brandName, brandLogoUrl, hasPrev, hasNext, onPrevChannel, onNextChannel]);

  const scheduleHideControls = useCallback((currentlyPlaying: boolean) => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (!currentlyPlaying) return;
    hideTimerRef.current = setTimeout(() => {
      setShowControls(false);
    }, 2800);
  }, []);

  const revealControls = useCallback(
    (currentlyPlaying: boolean) => {
      setShowControls(true);
      scheduleHideControls(currentlyPlaying);
    },
    [scheduleHideControls],
  );

  useEffect(() => {
    if (status === 'playing' && hasFirstFrame) {
      scheduleHideControls(true);
    } else {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      setShowControls(true);
    }
    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
    };
  }, [status, hasFirstFrame, scheduleHideControls]);

  // Reset feed index & proxy heuristic ONLY when actual channel ID, primary stream, or auth token changes
  useEffect(() => {
    const ch = channelRef.current;
    const auth = authSessionRef.current;
    if (!channelId || !ch || !auth || !authToken) {
      setStatus('idle');
      setHasFirstFrame(false);
      setIsBuffering(false);
      return;
    }
    // Always start on feed 0 (verified primary HTTPS feed). Data Saver caps bitrate/resolution
    // cleanly inside hls.js instead of jumping to an unverified low-res backup URL.
    const initialFeedIdx = 0;
    const firstFeed = ch.streams[initialFeedIdx];
    triedFeedsRef.current = new Set([initialFeedIdx]);
    setFeedIndex(initialFeedIdx);
    setUseProxy(firstFeed ? shouldAutoProxy(firstFeed) : false);
    setPreferNativeHls(false);
    setLastErrorDetail(null);
    lastErrorDetailRef.current = null;
    setQualities([]);
    setActiveResolution(null);
    setEstimatedBps(null);
    setHasFirstFrame(false);
    setIsBuffering(false);
    setAutoplayMutedHint(false);
    setShowControls(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, primaryStreamUrl, authToken]);

  const applyQualityPreset = useCallback(
    (hls: Hls, preset: QualityPreset, levels: QualityOption[], saverActive: boolean) => {
      if (levels.length === 0) return;
      if (preset === 'auto') {
        if (saverActive) {
          const capIdx = resolveLevelForPreset('360', levels);
          hls.autoLevelCapping = capIdx >= 0 ? capIdx : 0;
          if (hls.currentLevel > hls.autoLevelCapping) {
            hls.nextLevel = hls.autoLevelCapping;
            hls.currentLevel = hls.autoLevelCapping;
          }
        } else {
          hls.autoLevelCapping = -1;
          hls.currentLevel = -1;
        }
        return;
      }
      const targetIdx = resolveLevelForPreset(preset, levels);
      if (targetIdx >= 0) {
        hls.autoLevelCapping = targetIdx;
        hls.nextLevel = targetIdx;
        hls.currentLevel = targetIdx;
      }
    },
    [],
  );

  // Persist quality preset & Data Saver preferences
  useEffect(() => {
    try {
      localStorage.setItem(QUALITY_STORAGE_KEY, qualityPreset);
    } catch {
      // Ignore storage errors
    }
  }, [qualityPreset]);

  useEffect(() => {
    try {
      localStorage.setItem(DATA_SAVER_STORAGE_KEY, dataSaver ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [dataSaver]);

  // Dynamically apply preset, Data Saver cap, and smooth live buffer targets without reloading stream
  useEffect(() => {
    const hls = hlsRef.current;
    if (!hls) return;
    const lowTarget = dataSaver || qualityPreset === '280' || qualityPreset === '360' || qualityPreset === '480';
    hls.config.maxBufferLength = lowTarget ? 18 : 24;
    hls.config.maxMaxBufferLength = lowTarget ? 36 : 48;
    if (qualities.length > 0) {
      applyQualityPreset(hls, qualityPreset, qualities, dataSaver);
    }
  }, [qualityPreset, dataSaver, qualities, applyQualityPreset]);

  // Periodically sample live bandwidth estimate while playing (throttled to avoid unneeded re-renders)
  useEffect(() => {
    if (status !== 'playing') return;
    const applyEstimate = (nextBps: number) => {
      setEstimatedBps((prev) => {
        if (!prev || prev <= 0) return nextBps;
        const deltaRatio = Math.abs(nextBps - prev) / prev;
        return deltaRatio >= 0.15 ? nextBps : prev;
      });
    };
    const sample = () => {
      const hls = hlsRef.current;
      if (hls && Number.isFinite(hls.bandwidthEstimate) && hls.bandwidthEstimate > 0) {
        applyEstimate(hls.bandwidthEstimate);
        return;
      }
      const conn = (navigator as Navigator & { connection?: NetworkInformationLike }).connection;
      if (conn && typeof conn.downlink === 'number' && conn.downlink > 0) {
        applyEstimate(conn.downlink * 1_000_000);
      }
    };
    sample();
    const timer = setInterval(sample, 5000);
    return () => clearInterval(timer);
  }, [status]);

  const attemptPlay = useCallback(async (video: HTMLVideoElement) => {
    try {
      await video.play();
      setAutoplayMutedHint(false);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        video.muted = true;
        setMuted(true);
        setAutoplayMutedHint(true);
        try {
          await video.play();
        } catch (retryErr) {
          if (retryErr instanceof DOMException && retryErr.name === 'NotAllowedError') {
            setIsBuffering(false);
            setStatus('paused');
          }
        }
      }
      // AbortError is benign when HLS switches buffers or sources
    }
  }, []);

  const clearWatchdog = useCallback(() => {
    if (watchdogRef.current) {
      clearTimeout(watchdogRef.current);
      watchdogRef.current = null;
    }
  }, []);

  const clearStallTimer = useCallback(() => {
    if (stallTimerRef.current) {
      clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  }, []);

  const markFirstFrameDecoded = useCallback(() => {
    if (!firstFrameDecodedRef.current) {
      firstFrameDecodedRef.current = true;
      clearWatchdog();
    }
    setHasFirstFrame(true);
    setIsBuffering(false);
  }, [clearWatchdog]);

  const nudgePastBufferHole = useCallback((video: HTMLVideoElement): boolean => {
    try {
      const ct = video.currentTime;
      for (let i = 0; i < video.buffered.length; i += 1) {
        const start = video.buffered.start(i);
        const end = video.buffered.end(i);
        if (start > ct && start - ct <= 3 && end - start >= 0.5) {
          video.currentTime = start + 0.1;
          return true;
        }
        if (end > ct + 1.5 && i === video.buffered.length - 1 && video.paused) {
          return true;
        }
      }
    } catch {
      // Ignore buffered inspection errors
    }
    return false;
  }, []);

  const scheduleStallRecovery = useCallback(() => {
    if (stallTimerRef.current || !firstFrameDecodedRef.current) return;
    const step = stallRecoveryCountRef.current;
    const delayMs = step === 0 ? 4500 : step === 1 ? 6500 : 8000;
    stallTimerRef.current = setTimeout(() => {
      stallTimerRef.current = null;
      if (!firstFrameDecodedRef.current) return;
      const hls = hlsRef.current;
      const video = videoRef.current;
      if (stallRecoveryCountRef.current === 0) {
        stallRecoveryCountRef.current = 1;
        if (video) {
          nudgePastBufferHole(video);
        }
        if (hls) {
          if (hls.levels.length > 1 && hls.currentLevel > 0) {
            hls.nextLevel = 0;
            hls.currentLevel = 0;
          }
          hls.startLoad();
        } else if (video) {
          void attemptPlay(video);
        }
        scheduleStallRecovery();
        return;
      }
      if (stallRecoveryCountRef.current === 1) {
        stallRecoveryCountRef.current = 2;
        if (hls) {
          // Resync cleanly to live edge before ever destroying the stream
          hls.startLoad(-1);
        }
        if (video) {
          nudgePastBufferHole(video);
          void attemptPlay(video);
        }
        scheduleStallRecovery();
        return;
      }
      if (stallRecoveryCountRef.current === 2) {
        stallRecoveryCountRef.current = 3;
        if (hls) {
          hls.recoverMediaError();
        } else if (video) {
          void attemptPlay(video);
        }
        scheduleStallRecovery();
        return;
      }
      if (hls) {
        hls.destroy();
        hlsRef.current = null;
      }
      failoverRef.current();
    }, delayMs);
  }, [attemptPlay, nudgePastBufferHole]);

  // Load and manage HLS / native playback (only re-runs when real stream identity changes)
  useEffect(() => {
    const video = videoRef.current;
    const ch = channelRef.current;
    const auth = authSessionRef.current;
    if (!video || !auth || !authToken || !ch || !channelId || ch.streams.length === 0) {
      clearWatchdog();
      clearStallTimer();
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      return;
    }

    const activeFeed = ch.streams[feedIndex] ?? ch.streams[0];
    if (!activeFeed) return;

    const src = buildStreamSrc(activeFeed, useProxy, streamTicket);
    const startupStartedAt = Date.now();
    let destroyed = false;
    let networkRetryCount = 0;
    let mediaRetryCount = 0;

    firstFrameDecodedRef.current = false;
    stallRecoveryCountRef.current = 0;
    lastAdvancingTimeRef.current = 0;
    lastProgressAtRef.current = startupStartedAt;
    clearWatchdog();
    clearStallTimer();

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    setStatus('loading');
    setHasFirstFrame(false);
    setIsBuffering(false);
    setQualities([]);
    setActiveResolution(null);

    const isDirectFile = /\.(mp4|webm|ogg)(\?|$)/i.test(activeFeed.url);
    const modeTag = preferNativeHls ? 'native' : useProxy ? 'proxy' : 'direct';
    const recordError = (detail: string) => {
      const formatted = `${detail} · ${modeTag}`;
      lastErrorDetailRef.current = formatted;
      console.warn(`[VideoPlayer] ${ch.name} (${ch.id}): ${formatted}`);
    };

    const handleFailure = (reason?: string) => {
      if (destroyed) return;
      if (reason) {
        recordError(reason);
      }
      clearWatchdog();
      clearStallTimer();
      if (!useProxy) {
        setUseProxy(true);
        return;
      }
      // Only fall back to native <video> HLS on real Apple Safari/iOS WebKit.
      // Android Chrome reports canPlayType(...) === 'maybe' yet fails proxied m3u8 with video-err-4.
      if (
        !preferNativeHls &&
        !isDirectFile &&
        isAppleNativeHlsOnly() &&
        video.canPlayType('application/vnd.apple.mpegurl')
      ) {
        setPreferNativeHls(true);
        return;
      }
      triedFeedsRef.current.add(feedIndex);
      if (ch.streams.length > 1) {
        // Wrap around across all feeds so starting mid-list or manually switching never skips feed 0
        for (let offset = 1; offset < ch.streams.length; offset += 1) {
          const candidateIdx = (feedIndex + offset) % ch.streams.length;
          if (!triedFeedsRef.current.has(candidateIdx)) {
            triedFeedsRef.current.add(candidateIdx);
            const nextFeed = ch.streams[candidateIdx];
            setPreferNativeHls(false);
            setFeedIndex(candidateIdx);
            setUseProxy(shouldAutoProxy(nextFeed));
            return;
          }
        }
      }
      setLastErrorDetail(lastErrorDetailRef.current ?? `stream-unavailable · ${modeTag}`);
      setStatus('error');
    };
    failoverRef.current = handleFailure;

    const armStartupWatchdog = (delayMs = 15000) => {
      clearWatchdog();
      if (destroyed || firstFrameDecodedRef.current) return;
      // Hard cap total startup wait at 32s even if fragments keep trickling slowly
      const remainingCap = Math.max(2000, 32000 - (Date.now() - startupStartedAt));
      watchdogRef.current = setTimeout(() => {
        if (!destroyed && !firstFrameDecodedRef.current) {
          if (hlsRef.current) {
            hlsRef.current.destroy();
            hlsRef.current = null;
          }
          handleFailure(`timeout-${Math.round((Date.now() - startupStartedAt) / 1000)}s`);
        }
      }, Math.min(delayMs, remainingCap));
    };

    armStartupWatchdog(useProxy ? 16000 : 12000);

    const attachNativePlayback = () => {
      video.src = src;
      const onLoaded = () => {
        if (!destroyed) {
          armStartupWatchdog(12000);
          void attemptPlay(video);
        }
      };
      const onError = () => {
        const code = video.error?.code;
        handleFailure(code ? `video-err-${code}` : 'native-video-error');
      };
      video.addEventListener('loadedmetadata', onLoaded);
      video.addEventListener('error', onError);

      return () => {
        video.removeEventListener('loadedmetadata', onLoaded);
        video.removeEventListener('error', onError);
        video.removeAttribute('src');
        video.load();
      };
    };

    let cleanupNative: (() => void) | null = null;

    if (!isDirectFile && !preferNativeHls) {
      void loadHlsClass()
        .then((HlsClass) => {
          if (destroyed) return;
          if (!HlsClass.isSupported()) {
            if (video.canPlayType('application/vnd.apple.mpegurl')) {
              cleanupNative = attachNativePlayback();
            } else {
              clearWatchdog();
              clearStallTimer();
              setLastErrorDetail('hls-unsupported');
              setStatus('error');
            }
            return;
          }

          const lowTarget = dataSaver || qualityPreset === '280' || qualityPreset === '360' || qualityPreset === '480';
          const hls = new HlsClass({
            enableWorker: false,
            lowLatencyMode: false,
            startFragPrefetch: false,
            capLevelToPlayerSize: qualityPreset === 'auto' && !dataSaver,
            startLevel: 0,
            abrEwmaDefaultEstimate: dataSaver ? 220000 : getInitialBandwidthEstimate(),
            abrBandWidthFactor: 0.72,
            abrBandWidthUpFactor: 0.55,
            liveSyncDurationCount: 3,
            liveMaxLatencyDurationCount: 8,
            maxBufferLength: lowTarget ? 18 : 24,
            maxMaxBufferLength: lowTarget ? 36 : 48,
            backBufferLength: 6,
            maxBufferHole: 1.0,
            highBufferWatchdogPeriod: 3,
            nudgeMaxRetry: 8,
            nudgeOffset: 0.25,
            manifestLoadingTimeOut: 5500,
            manifestLoadingMaxRetry: 1,
            manifestLoadingRetryDelay: 250,
            levelLoadingTimeOut: 5500,
            levelLoadingMaxRetry: 1,
            levelLoadingRetryDelay: 250,
            fragLoadingTimeOut: 9000,
            fragLoadingMaxRetry: 2,
            fragLoadingRetryDelay: 350,
            xhrSetup: (xhr, url) => {
              if (url.includes('/api/stream-proxy') && authToken) {
                xhr.setRequestHeader('Authorization', `Bearer ${authToken}`);
              }
            },
          });
          hlsRef.current = hls;

          hls.loadSource(src);
          hls.attachMedia(video);

          hls.on(HlsClass.Events.MANIFEST_PARSED, (_event, data) => {
            if (destroyed) return;
            lastProgressAtRef.current = Date.now();
            armStartupWatchdog(9000);
            const levels: QualityOption[] = data.levels
              .map((lvl, idx) => ({
                index: idx,
                height: lvl.height || 0,
                bitrate: lvl.bitrate || 0,
                label: lvl.height ? `${lvl.height}p` : `${Math.round((lvl.bitrate || 0) / 1000)}k`,
              }))
              .sort((a, b) => (a.height || a.bitrate) - (b.height || b.bitrate));
            setQualities(levels);
            applyQualityPreset(hls, qualityPreset, levels, dataSaver);
            if (levels.length === 1 && levels[0].height > 0) {
              setActiveResolution(`${levels[0].height}p`);
            }
            void attemptPlay(video);
          });

          hls.on(HlsClass.Events.FRAG_LOADED, () => {
            if (destroyed) return;
            lastProgressAtRef.current = Date.now();
            if (!firstFrameDecodedRef.current) {
              armStartupWatchdog(10000);
            } else {
              setIsBuffering(false);
            }
          });

          hls.on(HlsClass.Events.LEVEL_SWITCHED, (_event, data) => {
            if (destroyed) return;
            const lvl = hls.levels[data.level];
            if (lvl?.height) {
              setActiveResolution(`${lvl.height}p`);
            }
          });

          hls.on(HlsClass.Events.ERROR, (_event, data) => {
            if (destroyed) return;
            if (data.response?.code === 401 && String(data.response?.url ?? '').includes('/api/stream-proxy')) {
              clearWatchdog();
              clearStallTimer();
              hls.destroy();
              hlsRef.current = null;
              onSessionExpired();
              return;
            }
            if (!data.fatal && data.details === HlsClass.ErrorDetails.BUFFER_STALLED_ERROR) {
              if (firstFrameDecodedRef.current) {
                setIsBuffering(true);
                scheduleStallRecovery();
              }
              return;
            }
            const httpCode = data.response?.code ? ` HTTP ${data.response.code}` : '';
            if (!data.fatal) {
              if (
                data.details === HlsClass.ErrorDetails.BUFFER_APPEND_ERROR ||
                data.details === HlsClass.ErrorDetails.FRAG_PARSING_ERROR ||
                data.details === HlsClass.ErrorDetails.FRAG_LOAD_ERROR ||
                data.details === HlsClass.ErrorDetails.FRAG_LOAD_TIMEOUT
              ) {
                recordError(`${data.details}${httpCode}`);
              }
              return;
            }
            if (data.fatal) {
              recordError(`${data.type}:${data.details}${httpCode}`);
              if (data.type === HlsClass.ErrorTypes.NETWORK_ERROR) {
                const respCode = data.response?.code ?? 0;
                const immediateFailover =
                  respCode === 0 ||
                  respCode === 403 ||
                  respCode === 404 ||
                  respCode === 410 ||
                  respCode === 429 ||
                  respCode === 451 ||
                  respCode === 502 ||
                  respCode === 504;
                const maxRetries = useProxy ? 1 : 0;
                if (!immediateFailover && networkRetryCount < maxRetries) {
                  networkRetryCount += 1;
                  setTimeout(() => {
                    if (!destroyed) hls.startLoad();
                  }, 500);
                  return;
                }
                if (!useProxy) {
                  clearWatchdog();
                  clearStallTimer();
                  hls.destroy();
                  hlsRef.current = null;
                  setUseProxy(true);
                  return;
                }
              }
              if (data.type === HlsClass.ErrorTypes.MEDIA_ERROR && mediaRetryCount < 3) {
                mediaRetryCount += 1;
                if (mediaRetryCount === 2) {
                  hls.swapAudioCodec();
                }
                hls.recoverMediaError();
                return;
              }
              clearWatchdog();
              clearStallTimer();
              hls.destroy();
              hlsRef.current = null;
              handleFailure(`${data.type}:${data.details}${httpCode}`);
            }
          });
        })
        .catch(() => {
          if (destroyed) return;
          if (video.canPlayType('application/vnd.apple.mpegurl')) {
            cleanupNative = attachNativePlayback();
          } else {
            handleFailure('hls-load-error');
          }
        });
    } else if (video.canPlayType('application/vnd.apple.mpegurl') || isDirectFile) {
      cleanupNative = attachNativePlayback();
    } else {
      clearWatchdog();
      clearStallTimer();
      setLastErrorDetail('hls-unsupported');
      setStatus('error');
    }

    return () => {
      destroyed = true;
      clearWatchdog();
      clearStallTimer();
      if (cleanupNative) {
        cleanupNative();
        cleanupNative = null;
      }
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
    // qualityPreset/dataSaver are intentionally applied via dynamic cap effect to prevent jarring reload
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [channelId, primaryStreamUrl, feedIndex, useProxy, preferNativeHls, reloadNonce, authToken, streamTicket, attemptPlay, onSessionExpired, clearWatchdog, clearStallTimer, scheduleStallRecovery]);

  // Sync video volume & mute
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = volume;
    video.muted = muted;
  }, [volume, muted]);

  // Listen to native fullscreen state (including WebKit/Mozilla prefixes) & Escape for fallback
  useEffect(() => {
    const getFsElement = () => {
      const doc = document as Document & {
        webkitFullscreenElement?: Element | null;
        mozFullScreenElement?: Element | null;
      };
      return doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || null;
    };

    const onFsChange = () => {
      const active = Boolean(getFsElement());
      setIsFullscreen(active);
      if (!active) {
        try {
          (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.();
        } catch {
          // Ignore orientation unlock errors
        }
      }
    };

    const onWebkitEnd = () => {
      setIsFullscreen(false);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pseudoFullscreen) {
        setPseudoFullscreen(false);
      }
    };

    const videoEl = videoRef.current as (HTMLVideoElement & {
      addEventListener: HTMLVideoElement['addEventListener'];
    }) | null;

    document.addEventListener('fullscreenchange', onFsChange);
    document.addEventListener('webkitfullscreenchange', onFsChange);
    document.addEventListener('mozfullscreenchange', onFsChange);
    document.addEventListener('keydown', onKeyDown);
    videoEl?.addEventListener('webkitendfullscreen', onWebkitEnd);

    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      document.removeEventListener('webkitfullscreenchange', onFsChange);
      document.removeEventListener('mozfullscreenchange', onFsChange);
      document.removeEventListener('keydown', onKeyDown);
      videoEl?.removeEventListener('webkitendfullscreen', onWebkitEnd);
    };
  }, [pseudoFullscreen]);

  // Prevent background scrolling during CSS fullscreen fallback
  useEffect(() => {
    if (!pseudoFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [pseudoFullscreen]);

  useEffect(() => {
    try {
      localStorage.setItem('ssf_tv_fit_mode_v2', videoFitMode);
    } catch {
      // Ignore storage errors
    }
  }, [videoFitMode]);

  const effectiveFullscreen = isFullscreen || pseudoFullscreen;

  useEffect(() => {
    if (effectiveFullscreen || tvMode) {
      document.documentElement.dataset.playerFullscreen = 'true';
    } else {
      delete document.documentElement.dataset.playerFullscreen;
    }
    return () => {
      delete document.documentElement.dataset.playerFullscreen;
    };
  }, [effectiveFullscreen, tvMode]);

  const togglePlayPause = () => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      void attemptPlay(video);
    } else {
      video.pause();
    }
  };

  const toggleMute = () => {
    setMuted((m) => !m);
    setAutoplayMutedHint(false);
  };

  const handleQualityPresetChange = (preset: QualityPreset) => {
    setQualityPreset(preset);
    if (preset === '480' || preset === '720' || preset === '1080') {
      setDataSaver(false);
    }
  };

  const toggleDataSaver = () => {
    setDataSaver((prev) => {
      const next = !prev;
      if (next && (qualityPreset === '480' || qualityPreset === '720' || qualityPreset === '1080')) {
        setQualityPreset('auto');
      }
      return next;
    });
  };

  const toggleFullscreen = async () => {
    const el = containerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
      mozRequestFullScreen?: () => Promise<void> | void;
      msRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    const video = videoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
      webkitExitFullscreen?: () => void;
      webkitDisplayingFullscreen?: boolean;
    }) | null;
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      mozFullScreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
      mozCancelFullScreen?: () => Promise<void> | void;
      msExitFullscreen?: () => Promise<void> | void;
    };

    const nativeFsEl =
      doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement;

    // Exit fullscreen if currently active in any mode
    if (nativeFsEl || pseudoFullscreen || video?.webkitDisplayingFullscreen) {
      tvAutoFsDismissedRef.current = true;
      setPseudoFullscreen(false);
      try {
        if (nativeFsEl) {
          if (doc.exitFullscreen) await doc.exitFullscreen();
          else if (doc.webkitExitFullscreen) await doc.webkitExitFullscreen();
          else if (doc.mozCancelFullScreen) await doc.mozCancelFullScreen();
          else if (doc.msExitFullscreen) await doc.msExitFullscreen();
        } else if (video?.webkitDisplayingFullscreen && video.webkitExitFullscreen) {
          video.webkitExitFullscreen();
        }
      } catch {
        // Already exited or denied
      }
      try {
        (screen.orientation as ScreenOrientation & { unlock?: () => void })?.unlock?.();
      } catch {
        // Ignore
      }
      return;
    }

    tvAutoFsDismissedRef.current = false;

    if (!el) return;

    // 1. Try standard / prefixed container fullscreen
    try {
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
        setPseudoFullscreen(false);
        try {
          await (
            screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }
          )?.lock?.('landscape');
        } catch {
          // Orientation lock unsupported on desktop or non-installed tabs
        }
        return;
      }
      if (typeof el.webkitRequestFullscreen === 'function') {
        await el.webkitRequestFullscreen();
        return;
      }
      if (typeof el.mozRequestFullScreen === 'function') {
        await el.mozRequestFullScreen();
        return;
      }
      if (typeof el.msRequestFullscreen === 'function') {
        await el.msRequestFullscreen();
        return;
      }
    } catch {
      // Blocked by iframe policy or mobile WebView — fall through to iOS / CSS fullscreen
    }

    // 2. iOS Safari native video fullscreen fallback
    if (video && typeof video.webkitEnterFullscreen === 'function') {
      try {
        video.webkitEnterFullscreen();
        setIsFullscreen(true);
        return;
      } catch {
        // Fall through to CSS fullscreen
      }
    }

    // 3. Universal full-viewport CSS fullscreen fallback (always works inside iframes & TV browsers)
    setPseudoFullscreen(true);
  };

  const togglePiP = async () => {
    const video = videoRef.current;
    if (!video || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else {
        await video.requestPictureInPicture();
      }
    } catch {
      // Ignore PiP error
    }
  };

  const handleCopyChannelLink = async () => {
    if (!channel) return;
    const url = new URL(window.location.href);
    url.searchParams.set('channel', channel.id);
    if (channel.country && channel.country !== 'CUSTOM') {
      url.searchParams.set('country', channel.country);
    }
    try {
      await navigator.clipboard.writeText(url.toString());
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const triggerChannelOsd = useCallback(() => {
    setShowChannelOsd(true);
    if (osdTimerRef.current) clearTimeout(osdTimerRef.current);
    osdTimerRef.current = setTimeout(() => {
      setShowChannelOsd(false);
    }, 3200);
  }, []);

  // Flash dish-style OSD banner whenever the active channel changes
  useEffect(() => {
    if (!authSession || !channelId) return;
    triggerChannelOsd();
  }, [channelId, authSession, triggerChannelOsd]);

  // Persist TV mode preference
  useEffect(() => {
    try {
      localStorage.setItem(TV_MODE_STORAGE_KEY, tvMode ? '1' : '0');
    } catch {
      // Ignore storage errors
    }
  }, [tvMode]);

  // Auto-enter fullscreen on Smart TV / when TV Mode is active and playback begins
  useEffect(() => {
    if (!tvMode || !authSession || status !== 'playing' || effectiveFullscreen || tvAutoFsDismissedRef.current) {
      return;
    }
    const el = containerRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    if (!el) return;
    const enterTvFullscreen = async () => {
      try {
        if (typeof el.requestFullscreen === 'function') {
          await el.requestFullscreen();
          return;
        }
        if (typeof el.webkitRequestFullscreen === 'function') {
          await el.webkitRequestFullscreen();
          return;
        }
      } catch {
        // Smart TV browser blocked ungestured native fullscreen — use full-viewport CSS fullscreen
      }
      setPseudoFullscreen(true);
    };
    void enterTvFullscreen();
  }, [tvMode, authSession, status, effectiveFullscreen]);

  // Clean up OSD / digit timers on unmount
  useEffect(() => {
    return () => {
      if (osdTimerRef.current) clearTimeout(osdTimerRef.current);
      if (digitTimerRef.current) clearTimeout(digitTimerRef.current);
    };
  }, []);

  // Dish / Cable-style remote control & keyboard channel switching
  useEffect(() => {
    if (!authSession) return;

    const commitDigitJump = (raw: string) => {
      if (digitTimerRef.current) {
        clearTimeout(digitTimerRef.current);
        digitTimerRef.current = null;
      }
      const num = parseInt(raw, 10);
      setDigitBuffer('');
      if (!Number.isFinite(num) || num <= 0) return;
      if (onSelectChannelByNumber?.(num)) {
        triggerChannelOsd();
      }
    };

    const handleRemoteKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() || '';
      if (
        tag === 'input' ||
        tag === 'textarea' ||
        tag === 'select' ||
        target?.isContentEditable
      ) {
        return;
      }

      const key = e.key;

      // Direct dish-style numeric channel entry (0-9)
      if (/^[0-9]$/.test(key) && onSelectChannelByNumber && totalChannels > 0) {
        e.preventDefault();
        setDigitBuffer((prev) => {
          const next = (prev + key).slice(-4);
          if (digitTimerRef.current) clearTimeout(digitTimerRef.current);
          digitTimerRef.current = setTimeout(() => {
            commitDigitJump(next);
          }, 1200);
          return next;
        });
        return;
      }

      if ((key === 'Enter' || key === 'Select') && digitBuffer) {
        e.preventDefault();
        commitDigitJump(digitBuffer);
        return;
      }

      // Channel Up / Next (supports Smart TV remotes; ArrowUp/Down zap only in fullscreen/TV mode so D-pad can browse the grid freely!)
      if (
        key === 'ChannelUp' ||
        key === 'PageUp' ||
        key === 'MediaTrackNext' ||
        ((effectiveFullscreen || tvMode) && (key === 'ArrowUp' || key === 'ArrowRight'))
      ) {
        if (hasNext) {
          e.preventDefault();
          onNextChannel();
          triggerChannelOsd();
          revealControls(status === 'playing');
        }
        return;
      }

      // Channel Down / Previous
      if (
        key === 'ChannelDown' ||
        key === 'PageDown' ||
        key === 'MediaTrackPrevious' ||
        ((effectiveFullscreen || tvMode) && (key === 'ArrowDown' || key === 'ArrowLeft'))
      ) {
        if (hasPrev) {
          e.preventDefault();
          onPrevChannel();
          triggerChannelOsd();
          revealControls(status === 'playing');
        }
        return;
      }

      // OK / Enter / Info reveals OSD or toggles play/pause
      if (key === 'Enter' || key === ' ' || key === 'MediaPlayPause' || key === 'Info') {
        if (key === ' ') e.preventDefault();
        if (key === 'Info') {
          triggerChannelOsd();
          revealControls(status === 'playing');
          return;
        }
        const video = videoRef.current;
        if (key === 'MediaPlayPause' || (video && video.paused)) {
          togglePlayPause();
        } else {
          triggerChannelOsd();
          revealControls(status === 'playing');
        }
        return;
      }

      // Volume / Mute remote keys
      if (key === 'AudioVolumeUp' || key === '+' || key === '=') {
        setVolume((v) => Math.min(1, Number((v + 0.1).toFixed(2))));
        setMuted(false);
        return;
      }
      if (key === 'AudioVolumeDown' || key === '-') {
        setVolume((v) => Math.max(0, Number((v - 0.1).toFixed(2))));
        return;
      }
      if (key === 'AudioVolumeMute' || key.toLowerCase() === 'm') {
        toggleMute();
        return;
      }

      // Fullscreen toggle / Back exit
      if (key.toLowerCase() === 'f') {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }
      if ((key === 'Escape' || key === 'BrowserBack' || key === 'GoBack') && effectiveFullscreen) {
        tvAutoFsDismissedRef.current = true;
        if (pseudoFullscreen) {
          setPseudoFullscreen(false);
        }
      }
    };

    window.addEventListener('keydown', handleRemoteKey);
    return () => {
      window.removeEventListener('keydown', handleRemoteKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    authSession,
    effectiveFullscreen,
    tvMode,
    digitBuffer,
    hasNext,
    hasPrev,
    totalChannels,
    status,
    onNextChannel,
    onPrevChannel,
    onSelectChannelByNumber,
    triggerChannelOsd,
    revealControls,
  ]);

  const toggleTvMode = () => {
    setTvMode((prev) => {
      const next = !prev;
      if (next) {
        tvAutoFsDismissedRef.current = false;
        if (!effectiveFullscreen) {
          void toggleFullscreen();
        }
        triggerChannelOsd();
      } else if (pseudoFullscreen) {
        setPseudoFullscreen(false);
      }
      return next;
    });
  };

  const activeFeed = channel?.streams[feedIndex] ?? channel?.streams[0];
  const digitPreviewName =
    digitBuffer && getChannelNameByNumber
      ? getChannelNameByNumber(parseInt(digitBuffer, 10))
      : null;

  const videoStageClass = pseudoFullscreen
    ? 'fixed inset-0 z-[100] w-screen h-[100dvh] rounded-none border-0'
    : isFullscreen
      ? 'relative w-full h-full rounded-none border-0'
      : embeddedInFrame
        ? 'relative w-full rounded-none border-0 aspect-video'
        : 'relative -mx-4 w-[calc(100%+2rem)] rounded-none border-b border-white/10 sm:mx-0 sm:w-full sm:rounded-t-none sm:rounded-b-xl sm:border-x sm:border-b sm:border-t-0 aspect-video';

  return (
    <section className="w-full" aria-label="Live TV Player">
      <div className={embeddedInFrame && !pseudoFullscreen && !isFullscreen ? 'neon-player-frame' : ''}>
        <div className={embeddedInFrame && !pseudoFullscreen && !isFullscreen ? 'neon-player-inner' : ''}>
          {embeddedInFrame && !pseudoFullscreen && !isFullscreen && topRailSlot}
          {/* Theater Video Stage */}
          <div
            ref={containerRef}
            onMouseMove={() => {
              if (authSession && status === 'playing') revealControls(true);
            }}
            onMouseLeave={() => {
              if (authSession && status === 'playing') {
                if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
                setShowControls(false);
              }
            }}
            className={`overflow-hidden bg-black ${videoStageClass} ${authSession && status === 'playing' && !showControls ? 'cursor-none' : ''}`}
          >
        <video
          ref={videoRef}
          playsInline
          preload="auto"
          onLoadedData={() => {
            markFirstFrameDecoded();
          }}
          onCanPlay={() => {
            setIsBuffering(false);
            clearStallTimer();
            if (videoRef.current && !videoRef.current.paused) {
              markFirstFrameDecoded();
              setStatus('playing');
            }
          }}
          onPlaying={() => {
            markFirstFrameDecoded();
            clearStallTimer();
            setStatus('playing');
          }}
          onTimeUpdate={() => {
            const v = videoRef.current;
            if (v && !v.paused && v.readyState >= 2) {
              if (!firstFrameDecodedRef.current) markFirstFrameDecoded();
              if (isBuffering) setIsBuffering(false);
              clearStallTimer();
              if (Math.abs(v.currentTime - lastAdvancingTimeRef.current) >= 1) {
                lastAdvancingTimeRef.current = v.currentTime;
                stallRecoveryCountRef.current = 0;
              }
              if (status !== 'playing') setStatus('playing');
            }
          }}
          onPause={() => {
            clearStallTimer();
            if (status !== 'error' && status !== 'loading') setStatus('paused');
          }}
          onWaiting={() => {
            if (firstFrameDecodedRef.current) {
              setIsBuffering(true);
              scheduleStallRecovery();
            } else {
              setStatus('loading');
            }
          }}
          onError={(e) => {
            if (!authSession || !hlsRef.current) return;
            const code = (e.currentTarget as HTMLVideoElement).error?.code;
            const msg = code ? `video-err-${code}` : 'video-element-error';
            console.warn(`[VideoPlayer] <video> error during HLS playback: ${msg}`);
            lastErrorDetailRef.current = `${msg} · ${useProxy ? 'proxy' : 'direct'}`;
          }}
          onClick={() => {
            if (!authSession) return;
            if (status === 'playing') {
              // Single click/tap cleanly toggles controls so users can watch unobstructed
              if (showControls) {
                if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
                setShowControls(false);
              } else {
                revealControls(true);
              }
            } else {
              togglePlayPause();
            }
          }}
          onDoubleClick={() => {
            if (authSession) void toggleFullscreen();
          }}
          className={`absolute inset-0 block w-full h-full bg-black transition-transform duration-200 ${
            videoFitMode === 'fill'
              ? 'object-fill'
              : videoFitMode === 'cover'
                ? 'object-cover origin-bottom scale-[1.07]'
                : videoFitMode === 'crop'
                  ? 'object-cover scale-[1.22]'
                  : 'object-contain'
          } ${
            authSession && (showControls || status !== 'playing') ? 'cursor-pointer' : ''
          }`}
        />

        {/* Locked Subscription Gate Overlay */}
        {!authSession && (
          <div className="absolute inset-0 z-30 flex flex-col items-center justify-center px-3 py-2 sm:p-6 text-center overflow-y-auto">
            <img
              src={broadcastStudioBackdrop}
              alt={`${brandName} Broadcast Studio`}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-22"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#050b12] via-[#07111b]/88 to-[#07111b]/72" />

            <div className="relative z-10 max-w-lg w-full flex flex-col items-center gap-1.5 sm:gap-3">
              <img
                src={resolveBrandLogoUrl(brandLogoUrl)}
                alt={brandName}
                className="w-10 h-10 sm:w-16 sm:h-16 rounded-2xl object-cover border-2 border-amber-400/60 shadow-xl shrink-0"
              />

              <div className="space-y-0.5 sm:space-y-1.5">
                <h2 className="font-display text-[15px] leading-tight sm:text-2xl font-semibold text-white text-balance">
                  {t.lockedTitle}
                </h2>
                <p className="text-[11px] leading-snug sm:text-sm text-slate-300 max-w-xs sm:max-w-md mx-auto">
                  {t.lockedSubtitle}
                </p>
              </div>

              {(trialError || trialExpired) && (
                <div
                  className={`px-2.5 py-0.5 rounded-md text-[10px] sm:text-xs font-medium border ${
                    trialError
                      ? 'bg-red-500/15 border-red-500/35 text-red-200'
                      : 'bg-amber-500/15 border-amber-500/35 text-amber-200'
                  }`}
                >
                  {trialError || t.trialExpiredBanner}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                {trialEnabled && (
                  <button
                    type="button"
                    onClick={onStartTrial}
                    disabled={startingTrial}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-5 sm:py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-60 disabled:cursor-not-allowed text-slate-950 text-[11px] sm:text-sm font-semibold transition-colors whitespace-nowrap"
                  >
                    <Play className="w-3 h-3 sm:w-4 sm:h-4 fill-current" />
                    {startingTrial ? t.startingTrial : t.startFreeTrial}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenSubscribe('plans')}
                  className={
                    trialEnabled
                      ? 'inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-5 sm:py-2.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/15 text-slate-100 text-[11px] sm:text-sm font-medium transition-colors whitespace-nowrap'
                      : 'inline-flex items-center gap-1.5 px-4 py-2 sm:px-6 sm:py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap'
                  }
                >
                  <CreditCard className={`w-3 h-3 sm:w-4 sm:h-4 ${trialEnabled ? 'text-amber-400' : 'text-slate-950'}`} />
                  {t.viewPlans}
                </button>
              </div>

              <div className="text-[10px] sm:text-xs text-slate-400 pt-0.5 flex flex-wrap items-center justify-center gap-x-2 sm:gap-x-3 gap-y-0.5 tabular-nums font-mono">
                {(plans && plans.length > 0 ? plans : getEffectivePlans()).map((p, idx) => {
                  const shortEn =
                    p.id === '1m' ? '1M' : p.id === '3m' ? '3M' : p.id === '6m' ? '6M' : '1Y';
                  return (
                    <span key={p.id} className="inline-flex items-center gap-2 sm:gap-3">
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <span>
                        {lang === 'bn'
                          ? `${p.labelBn} ৳${toBengaliDigits(p.priceBdt)}`
                          : `${shortEn} ৳${p.priceBdt}`}
                      </span>
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Initial Loading or Fatal Error Backdrop (NEVER covers an already-playing video frame or bottom controls) */}
        {authSession && (status === 'error' || (!hasFirstFrame && (status === 'idle' || status === 'loading'))) && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center px-3 pt-3 pb-12 sm:px-6 sm:pb-16 text-center pointer-events-auto">
            <img
              src={broadcastStudioBackdrop}
              alt="Broadcast Studio"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover opacity-22"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#050b12] via-[#07111b]/88 to-[#07111b]/72" />

            <div className="relative z-10 max-w-md flex flex-col items-center gap-1.5 sm:gap-3.5">
              {status === 'loading' && (
                <>
                  <div className="w-8 h-8 sm:w-11 sm:h-11 rounded-full border-2 border-amber-500/30 border-t-amber-400 animate-spin" />
                  <div>
                    <p className="font-display text-sm sm:text-lg font-semibold text-white leading-tight">
                      {channel?.name}
                    </p>
                    <p className="text-[11px] sm:text-sm text-slate-300 mt-0.5 sm:mt-1">{t.connecting}</p>
                    {(dataSaver || isLowNetwork || qualityPreset === '280' || qualityPreset === '360') && (
                      <p className="text-[10px] sm:text-xs text-emerald-300/95 mt-0.5 sm:mt-1">
                        {lang === 'bn'
                          ? 'কম ডেটা মোড চালু — ৩৬০p-তে স্মুথ চলবে'
                          : t.saverHint}
                      </p>
                    )}
                  </div>
                </>
              )}

              {status === 'error' && (
                <>
                  <div className="px-3 py-1 rounded-md bg-red-500/15 border border-red-500/30 text-red-300 text-xs font-medium">
                    {t.streamOffline}
                  </div>
                  <p className="text-xs sm:text-sm text-slate-300 leading-snug sm:leading-relaxed text-balance max-w-sm">
                    {t.streamOfflineHint}
                  </p>
                  {lastErrorDetail && (
                    <p className="font-mono text-[10px] sm:text-[11px] text-amber-300/80 bg-black/50 border border-white/10 rounded px-2 py-0.5 max-w-xs truncate">
                      {lastErrorDetail}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        const firstFeed = channel?.streams[0];
                        triedFeedsRef.current = new Set([0]);
                        setPreferNativeHls(false);
                        setLastErrorDetail(null);
                        lastErrorDetailRef.current = null;
                        setFeedIndex(0);
                        setUseProxy(firstFeed ? shouldAutoProxy(firstFeed) : false);
                        setReloadNonce((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                    >
                      <RefreshCw className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      {t.retry}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        triedFeedsRef.current = new Set([feedIndex]);
                        setPreferNativeHls(false);
                        setLastErrorDetail(null);
                        lastErrorDetailRef.current = null;
                        setUseProxy((p) => !p);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/10 text-slate-100 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                    >
                      <Shield className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-400" />
                      {useProxy ? t.directMode : t.tryProxy}
                    </button>
                    {hasNext && (
                      <button
                        type="button"
                        onClick={onNextChannel}
                        className="inline-flex items-center gap-1 px-3 py-1.5 sm:px-4 sm:py-2 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/10 text-slate-100 text-xs sm:text-sm font-medium transition-colors whitespace-nowrap"
                      >
                        {t.nextChannel}
                        <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}

        {/* Tiny Non-Blocking Spinner During Brief Mid-Stream Rebuffer */}
        {authSession && hasFirstFrame && isBuffering && status !== 'error' && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <div className="w-10 h-10 rounded-full border-2 border-white/25 border-t-amber-400 animate-spin" />
          </div>
        )}

        {/* Tap to Unmute Overlay if browser forced muted autoplay */}
        {authSession && autoplayMutedHint && status === 'playing' && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleMute();
            }}
            className="absolute top-3 right-3 z-20 inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-black/75 hover:bg-black border border-amber-500/40 text-amber-300 text-xs font-semibold transition-colors"
          >
            <VolumeX className="w-4 h-4" />
            {lang === 'bn' ? 'শব্দ চালু করুন' : 'Unmute Audio'}
          </button>
        )}

        {/* Always-Visible Free Trial Countdown Badge (visible even when controls hide & in fullscreen) */}
        {authSession?.role === 'trial' && !digitBuffer && (() => {
          const clamped = Math.max(0, Math.round(localTrialRemainingSec));
          const mins = Math.floor(clamped / 60);
          const secs = clamped % 60;
          const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
          const isUrgent = clamped <= 60;
          return (
            <div
              className={`pointer-events-none absolute top-3 right-3 z-30 flex items-center gap-1.5 sm:gap-2 px-3 py-1.5 rounded-lg border shadow-lg ${
                isUrgent
                  ? 'bg-red-600 border-red-300 text-white'
                  : 'bg-slate-950/95 border-amber-400/80 text-amber-300'
              }`}
              role="timer"
              aria-live="off"
              aria-label={lang === 'bn' ? `ট্রায়াল সময় বাকি ${timeStr}` : `Trial time remaining ${timeStr}`}
            >
              <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="text-[11px] sm:text-xs font-bold uppercase tracking-wide whitespace-nowrap">
                {lang === 'bn' ? 'ট্রায়াল' : 'TRIAL'}
              </span>
              <span className="font-mono tabular-nums text-sm sm:text-base font-extrabold text-white tracking-wider">
                {timeStr}
              </span>
            </div>
          );
        })()}

        {/* Auto-Hiding Live Badge (fades out completely with controls for full unobstructed view) */}
        {authSession && status === 'playing' && (
          <div
            className={`pointer-events-none absolute top-3 left-3 z-20 flex items-center gap-2 px-2.5 py-1 rounded-md bg-black/65 border border-white/10 text-xs font-medium text-white transition-opacity duration-200 ${
              showControls ? 'opacity-100' : 'opacity-0'
            }`}
          >
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
            <span>{t.liveNow}</span>
            {activeResolution && (
              <>
                <span aria-hidden="true" className="text-white/30">·</span>
                <span className="font-mono tabular-nums text-amber-300">{activeResolution}</span>
              </>
            )}
          </div>
        )}

        {/* Dish / Cable TV Direct Channel Number Entry OSD */}
        {authSession && digitBuffer && (
          <div className="pointer-events-none absolute top-4 right-4 z-30 rounded-xl bg-black/85 border border-amber-400/60 px-4 py-2 text-right shadow-2xl">
            <p className="font-mono text-2xl sm:text-3xl font-bold tracking-wider text-amber-300 leading-none tabular-nums">
              CH {digitBuffer}
            </p>
            <p className="mt-1 text-xs font-medium text-slate-200 max-w-[180px] truncate">
              {digitPreviewName || (lang === 'bn' ? 'চ্যানেল নম্বর পাওয়া যায়নি' : 'Channel not found')}
            </p>
          </div>
        )}

        {/* Dish / Cable TV Channel Switch OSD Banner (briefly shown on remote / prev / next switch) */}
        {authSession && channel && showChannelOsd && !showControls && status === 'playing' && (
          <div className="pointer-events-none absolute inset-x-3 sm:inset-x-5 bottom-4 z-20 flex items-center justify-between gap-3 rounded-xl bg-black/80 border border-white/15 px-3.5 py-2.5 shadow-2xl">
            <div className="flex items-center gap-3 min-w-0">
              {channelNumber > 0 && (
                <span className="rounded-lg bg-amber-500 text-slate-950 font-mono font-bold text-sm sm:text-base px-2.5 py-1 tabular-nums shrink-0">
                  {String(channelNumber).padStart(2, '0')}
                </span>
              )}
              <div className="min-w-0">
                <p className="font-display text-sm sm:text-base font-bold text-white truncate">
                  {channel.name}
                </p>
                <p className="text-[11px] text-slate-300 truncate">
                  {channel.countryFlag} {channel.countryName}
                  {activeResolution ? ` · ${activeResolution}` : ''}
                </p>
              </div>
            </div>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-300 shrink-0">
              CH ▲▼ · 0-9
            </span>
          </div>
        )}

        {/* Bottom Player Controls Scrim */}
        {authSession && (
          <div
            onMouseEnter={() => {
              if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
              setShowControls(true);
            }}
            onMouseLeave={() => {
              if (status === 'playing') scheduleHideControls(true);
            }}
            onClick={(e) => e.stopPropagation()}
            className={`absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/95 via-black/60 to-transparent px-2.5 pb-2 pt-7 sm:px-4 sm:pb-3 sm:pt-10 transition-opacity duration-200 ${
              showControls ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
            }`}
          >
            <div className="flex flex-nowrap items-center justify-between gap-1 sm:gap-3 overflow-x-auto no-scrollbar">
              {/* Left Transport Controls */}
              <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onPrevChannel}
                  disabled={!hasPrev}
                  title={t.prevChannel}
                  className="p-1.5 sm:p-2 rounded-lg text-slate-200 hover:text-white hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none transition-colors"
                >
                  <ChevronLeft className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="p-1.5 sm:p-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors"
                  aria-label={status === 'playing' ? 'Pause' : 'Play'}
                >
                  {status === 'playing' ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={onNextChannel}
                  disabled={!hasNext}
                  title={t.nextChannel}
                  className="p-1.5 sm:p-2 rounded-lg text-slate-200 hover:text-white hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none transition-colors"
                >
                  <ChevronRight className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>

                <div className="flex items-center gap-1 ml-0.5 sm:ml-1">
                  <button
                    type="button"
                    onClick={toggleMute}
                    className="p-1.5 sm:p-2 rounded-lg text-slate-200 hover:text-white hover:bg-white/10 transition-colors"
                    aria-label={muted ? 'Unmute' : 'Mute'}
                  >
                    {muted || volume === 0 ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      setVolume(val);
                      if (val > 0 && muted) setMuted(false);
                    }}
                    aria-label="Volume"
                    className="hidden sm:block w-20 accent-amber-500 cursor-pointer"
                  />
                </div>
              </div>

              {/* Right Utility Controls */}
              <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                <select
                  value={qualityPreset}
                  onChange={(e) => handleQualityPresetChange(e.target.value as QualityPreset)}
                  aria-label="Video Quality"
                  className="bg-black/80 border border-white/15 rounded-md px-1.5 py-1 sm:px-2.5 sm:py-1.5 text-[11px] sm:text-xs font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                >
                  {QUALITY_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {t.qualityPresetLabels[preset] ?? preset}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setUseProxy((p) => !p)}
                  title={useProxy ? t.directMode : t.tryProxy}
                  className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-xs font-medium transition-colors whitespace-nowrap ${
                    useProxy
                      ? 'bg-amber-500/20 border-amber-500/40 text-amber-300'
                      : 'bg-black/60 border-white/15 text-slate-300 hover:text-white'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  {useProxy ? t.proxyActive : t.directActive}
                </button>

                <button
                  type="button"
                  onClick={toggleTvMode}
                  title={lang === 'bn' ? 'টিভি রিমোট মোড (অটো ফুলস্ক্রিন)' : 'TV Remote Mode (Auto Fullscreen)'}
                  aria-label="TV Remote Mode"
                  aria-pressed={tvMode}
                  className={`p-1.5 sm:p-2 rounded-lg transition-colors ${
                    tvMode
                      ? 'bg-amber-500/25 text-amber-300 border border-amber-400/50'
                      : 'text-slate-200 hover:text-white hover:bg-white/10'
                  }`}
                >
                  <Tv className="w-4 h-4" />
                </button>

                {document.pictureInPictureEnabled && (
                  <button
                    type="button"
                    onClick={() => void togglePiP()}
                    title="Picture in Picture"
                    className="p-1.5 sm:p-2 rounded-lg text-slate-200 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <PictureInPicture2 className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  title={effectiveFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  aria-label={effectiveFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  className="p-1.5 sm:p-2 rounded-lg text-slate-200 hover:text-white hover:bg-white/10 transition-colors"
                >
                  {effectiveFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                </button>
              </div>
            </div>
            {(effectiveFullscreen || tvMode) && (
              <div className="hidden sm:flex items-center justify-center gap-3 mt-1.5 text-[11px] font-medium text-slate-300/90 tracking-wide">
                <span>{lang === 'bn' ? 'OK · মেনু' : 'OK · menu'}</span>
                <span aria-hidden="true">·</span>
                <span>{lang === 'bn' ? 'CH± · চ্যানেল বদলান' : 'CH± · switch channel'}</span>
                <span aria-hidden="true">·</span>
                <span>{lang === 'bn' ? 'BACK · বের হন' : 'BACK · exit'}</span>
              </div>
            )}
          </div>
        )}
          </div>
          {embeddedInFrame && !pseudoFullscreen && !isFullscreen && bottomRailSlot}
        </div>
      </div>

      {/* Prominent Rotating Notice Bar Directly Below Player Stage */}
      {noticeSlot && <div className="mt-2.5">{noticeSlot}</div>}

      {/* Prominent Live Free Trial Countdown Strip Directly Below Player */}
      {authSession?.role === 'trial' && (() => {
        const clamped = Math.max(0, Math.round(localTrialRemainingSec));
        const totalSec = Math.max(60, Math.round(trialTotalMinutes * 60));
        const mins = Math.floor(clamped / 60);
        const secs = clamped % 60;
        const timeStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
        const pct = Math.max(0, Math.min(100, (clamped / totalSec) * 100));
        const isUrgent = clamped <= 60;
        return (
          <div
            className={`mt-3 rounded-xl border px-3.5 py-2.5 sm:px-4 sm:py-3 shadow-lg ${
              isUrgent
                ? 'bg-red-950/75 border-red-400/70'
                : 'bg-gradient-to-r from-amber-500/20 via-amber-400/10 to-slate-900/90 border-amber-400/55'
            }`}
            role="status"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className={`w-8 h-8 sm:w-9 sm:h-9 rounded-lg flex items-center justify-center shrink-0 ${
                    isUrgent ? 'bg-red-500 text-white animate-pulse' : 'bg-amber-400 text-slate-950'
                  }`}
                >
                  <Clock className="w-4 h-4 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <p className={`text-xs sm:text-sm font-bold leading-tight ${isUrgent ? 'text-red-200' : 'text-amber-200'}`}>
                    {lang === 'bn'
                      ? `${trialTotalMinutes} মিনিটের ট্রায়াল চলছে`
                      : `${trialTotalMinutes}-Min Trial Active`}
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-200 leading-snug mt-0.5">
                    {lang === 'bn'
                      ? 'সময় শেষ হলে লাইভ টিভি বন্ধ হয়ে যাবে — চালিয়ে যেতে সাবস্ক্রাইব করুন।'
                      : 'Playback locks when time runs out — subscribe for unlimited access.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2.5 shrink-0 ml-auto">
                <div
                  className={`px-3 py-1 rounded-lg border font-mono tabular-nums text-base sm:text-xl font-extrabold tracking-wider ${
                    isUrgent
                      ? 'bg-red-600/90 border-red-300/80 text-white'
                      : 'bg-slate-950/85 border-amber-400/70 text-amber-300'
                  }`}
                >
                  {timeStr}
                  <span className="ml-1.5 text-[11px] sm:text-xs font-sans font-semibold text-white/90 tracking-normal">
                    {lang === 'bn' ? 'বাকি' : 'left'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenSubscribe('plans')}
                  className="px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
                >
                  {lang === 'bn' ? 'প্ল্যান নিন' : 'Subscribe'}
                </button>
              </div>
            </div>
            <div className="mt-2.5 h-1.5 w-full rounded-full bg-slate-950/70 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-1000 linear ${
                  isUrgent ? 'bg-red-400' : 'bg-gradient-to-r from-amber-400 to-orange-400'
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })()}

      {/* Classic Always-Visible Now Playing & Adaptive Quality Controls Bar */}
      {channel && (
        <div className="mt-3 sm:mt-4 rounded-xl bg-[#11151E]/95 border border-white/10 px-3.5 py-3 sm:px-4 sm:py-3.5 space-y-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3 min-w-0">
              <ChannelLogo src={channel.logo} name={channel.name} size="md" />
              <div className="min-w-0">
                <h1 className="font-display text-base sm:text-lg font-bold text-white truncate leading-tight">
                  {channel.name}
                </h1>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-300 mt-0.5">
                  <span>
                    {channel.countryFlag} {channel.countryName}
                  </span>
                  {channel.categories[0] && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="capitalize">{t.categories[channel.categories[0]] ?? channel.categories[0]}</span>
                    </>
                  )}
                  {(activeResolution || activeFeed?.quality) && (
                    <>
                      <span aria-hidden="true" className="text-slate-600">·</span>
                      <span className="font-mono tabular-nums text-amber-300">
                        {activeResolution || activeFeed?.quality}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onToggleFavorite(channel)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  isFavorite
                    ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                    : 'bg-[#1A1F2B] hover:bg-[#232A3A] border-white/10 text-slate-200'
                }`}
              >
                <Heart className={`w-3.5 h-3.5 ${isFavorite ? 'fill-amber-400 text-amber-400' : ''}`} />
                <span>{isFavorite ? t.favoriteRemove : t.favoriteAdd}</span>
              </button>

              <button
                type="button"
                onClick={() => void handleCopyChannelLink()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/10 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{t.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-slate-300" />
                    <span>{t.copyChannelLink}</span>
                  </>
                )}
              </button>

              {authSession && channel.streams.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const nextIdx = (feedIndex + 1) % channel.streams.length;
                    triedFeedsRef.current = new Set([nextIdx]);
                    setPreferNativeHls(false);
                    setFeedIndex(nextIdx);
                    setUseProxy(shouldAutoProxy(channel.streams[nextIdx]));
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/10 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-amber-400" />
                  <span>{t.switchFeed} ({feedIndex + 1}/{channel.streams.length})</span>
                </button>
              )}

              {authSession && (
                <button
                  type="button"
                  onClick={() => void toggleFullscreen()}
                  aria-label={lang === 'bn' ? 'ফুল স্ক্রিন' : 'Fullscreen'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap"
                >
                  {effectiveFullscreen ? <Minimize className="w-3.5 h-3.5" /> : <Maximize className="w-3.5 h-3.5" />}
                  <span>{effectiveFullscreen ? (lang === 'bn' ? 'ছোট করুন' : 'Exit') : (lang === 'bn' ? 'ফুলস্ক্রিন' : 'Fullscreen')}</span>
                </button>
              )}
            </div>
          </div>

          <div className="pt-2.5 border-t border-white/10 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-200">
                <Signal className="w-3.5 h-3.5 text-amber-400" />
                {t.networkModeLabel}
              </span>
              {activeResolution && (
                <span className="font-mono tabular-nums text-amber-300">
                  · {qualities.length <= 1 ? `${t.qualityFixedSource}: ${activeResolution}` : activeResolution}
                </span>
              )}
              {formatBandwidthMbps(estimatedBps) && (
                <span className="font-mono tabular-nums text-slate-400 hidden sm:inline">
                  · {t.qualitySpeedLabel}: {formatBandwidthMbps(estimatedBps)}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={toggleDataSaver}
              aria-pressed={dataSaver}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                dataSaver
                  ? 'bg-emerald-500/20 border-emerald-400/55 text-emerald-200 hover:bg-emerald-500/30'
                  : 'bg-[#1A1F2B] border-white/10 text-slate-200 hover:bg-[#232A3A]'
              }`}
            >
              <Zap className={`w-3.5 h-3.5 ${dataSaver ? 'text-emerald-300 fill-emerald-300/30' : 'text-amber-400'}`} />
              <span>
                {lang === 'bn'
                  ? dataSaver
                    ? 'সেভার চালু (৩৬০p)'
                    : 'ডেটা সেভার (৩৬০p)'
                  : dataSaver
                    ? 'Saver ON (360p)'
                    : 'Data Saver (360p)'}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 p-1 bg-[#0b0e15] border border-white/10 rounded-lg overflow-x-auto max-w-full">
                {QUALITY_PRESETS.map((preset) => {
                  const label = t.qualityPresetLabels[preset] ?? preset;
                  const active = qualityPreset === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleQualityPresetChange(preset)}
                      className={`px-2.5 py-1 rounded-md text-xs font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1 p-1 bg-[#0b0e15] border border-white/10 rounded-lg">
                {(
                  [
                    { id: 'fill', labelBn: 'ফুল', labelEn: 'Full' },
                    { id: 'cover', labelBn: 'জুম', labelEn: 'Zoom' },
                    { id: 'crop', labelBn: 'ক্রপ', labelEn: 'Crop' },
                    { id: 'contain', labelBn: 'মূল', labelEn: 'Fit' },
                  ] as const
                ).map((mode) => {
                  const active = videoFitMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => setVideoFitMode(mode.id)}
                      className={`px-2.5 py-1 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-amber-500 text-slate-950 font-bold'
                          : 'text-slate-300 hover:text-white font-medium'
                      }`}
                    >
                      {lang === 'bn' ? mode.labelBn : mode.labelEn}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Mini TV Remote Aligned Bottom-Right Directly Below Display */}
            <div className="relative ml-auto flex items-center gap-1 p-1 bg-[#0b0e15] border border-amber-400/35 rounded-lg shrink-0">
              <button
                type="button"
                onClick={onPrevChannel}
                disabled={!hasPrev}
                title={t.prevChannel}
                aria-label="Channel Down"
                className="p-1.5 rounded-md bg-[#161c2c] hover:bg-amber-500/25 text-slate-200 hover:text-amber-200 disabled:opacity-35 transition-colors"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={onNextChannel}
                disabled={!hasNext}
                title={t.nextChannel}
                aria-label="Channel Up"
                className="p-1.5 rounded-md bg-[#161c2c] hover:bg-amber-500/25 text-slate-200 hover:text-amber-200 disabled:opacity-35 transition-colors"
              >
                <ChevronUp className="w-3.5 h-3.5" />
              </button>
              {authSession && (
                <>
                  <button
                    type="button"
                    onClick={togglePlayPause}
                    aria-label={status === 'playing' ? 'Pause' : 'Play'}
                    className="p-1.5 rounded-md bg-[#161c2c] hover:bg-amber-500/25 text-amber-300 transition-colors"
                  >
                    {status === 'playing' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={toggleMute}
                    aria-label={muted ? 'Unmute' : 'Mute'}
                    className="p-1.5 rounded-md bg-[#161c2c] hover:bg-amber-500/25 text-slate-200 transition-colors"
                  >
                    {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5 text-rose-300" /> : <Volume2 className="w-3.5 h-3.5" />}
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setRemoteOpen((v) => !v)}
                aria-expanded={remoteOpen}
                aria-label={lang === 'bn' ? 'রিমোট কন্ট্রোল' : 'TV Remote'}
                className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-md text-[11px] font-bold transition-colors whitespace-nowrap ${
                  remoteOpen
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-amber-500/20 hover:bg-amber-500/35 text-amber-200'
                }`}
              >
                <Gamepad2 className="w-3.5 h-3.5" />
                <span>{lang === 'bn' ? 'রিমোট' : 'Remote'}</span>
              </button>

              {remoteOpen && (
                <div
                  role="dialog"
                  aria-label={lang === 'bn' ? 'মিনি টিভি রিমোট' : 'Mini TV Remote'}
                  className="absolute right-0 bottom-full mb-2 z-50 w-[212px] rounded-2xl bg-[#0e1424] border border-amber-400/50 shadow-2xl p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Gamepad2 className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span className="text-[11px] font-bold text-white truncate">
                        {lang === 'bn' ? 'স্মার্ট রিমোট' : 'Smart Remote'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setRemoteOpen(false)}
                      aria-label="Close remote"
                      className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Mini Channel Screen */}
                  <div className="rounded-lg bg-black/75 border border-amber-400/30 px-2.5 py-1.5 flex items-center justify-between gap-2">
                    <span className="font-mono text-sm font-bold text-amber-300 tabular-nums">
                      {remoteDigits ? `CH ${remoteDigits}` : `CH ${String(channelNumber || 0).padStart(2, '0')}`}
                    </span>
                    <span className="text-[10px] text-slate-300 truncate">
                      {remoteDigits
                        ? (getChannelNameByNumber?.(parseInt(remoteDigits, 10)) ||
                          (lang === 'bn' ? 'নেই' : 'N/A'))
                        : `${totalChannels || 0} CH`}
                    </span>
                  </div>

                  {/* CH Up / Down + Quick Transport */}
                  <div className="grid grid-cols-4 gap-1.5">
                    <button
                      type="button"
                      onClick={onNextChannel}
                      disabled={!hasNext}
                      className="py-1.5 rounded-lg bg-[#1a2238] hover:bg-amber-500/25 border border-white/10 text-[10px] font-bold text-amber-200 flex flex-col items-center justify-center disabled:opacity-35"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>CH+</span>
                    </button>
                    <button
                      type="button"
                      onClick={onPrevChannel}
                      disabled={!hasPrev}
                      className="py-1.5 rounded-lg bg-[#1a2238] hover:bg-amber-500/25 border border-white/10 text-[10px] font-bold text-amber-200 flex flex-col items-center justify-center disabled:opacity-35"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                      <span>CH-</span>
                    </button>
                    <button
                      type="button"
                      onClick={togglePlayPause}
                      disabled={!authSession}
                      className="py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-bold flex flex-col items-center justify-center disabled:opacity-40"
                    >
                      {status === 'playing' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{status === 'playing' ? 'II' : '▶'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={toggleMute}
                      disabled={!authSession}
                      className="py-1.5 rounded-lg bg-[#1a2238] hover:bg-amber-500/25 border border-white/10 text-[10px] font-bold text-slate-100 flex flex-col items-center justify-center disabled:opacity-40"
                    >
                      {muted || volume === 0 ? <VolumeX className="w-3.5 h-3.5 text-rose-300" /> : <Volume2 className="w-3.5 h-3.5" />}
                      <span>{muted ? 'OFF' : 'VOL'}</span>
                    </button>
                  </div>

                  {/* 0-9 Number Pad */}
                  <div className="grid grid-cols-3 gap-1">
                    {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                      <button
                        key={digit}
                        type="button"
                        onClick={() =>
                          setRemoteDigits((prev) => (prev.length >= 4 ? digit : `${prev}${digit}`))
                        }
                        className="h-8 rounded-lg bg-[#151c2e] hover:bg-[#232f4d] border border-white/10 font-mono text-xs font-bold text-white transition-colors"
                      >
                        {digit}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setRemoteDigits((prev) => prev.slice(0, -1))}
                      aria-label="Backspace"
                      className="h-8 rounded-lg bg-[#151c2e] hover:bg-rose-500/25 border border-white/10 flex items-center justify-center text-slate-300"
                    >
                      <Delete className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRemoteDigits((prev) => (prev.length >= 4 ? '0' : `${prev}0`))
                      }
                      className="h-8 rounded-lg bg-[#151c2e] hover:bg-[#232f4d] border border-white/10 font-mono text-xs font-bold text-white"
                    >
                      0
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const num = parseInt(remoteDigits, 10);
                        if (Number.isFinite(num) && num > 0 && onSelectChannelByNumber?.(num)) {
                          setRemoteDigits('');
                        }
                      }}
                      disabled={!remoteDigits}
                      className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-35 text-[11px] font-bold text-white"
                    >
                      OK
                    </button>
                  </div>

                  {/* Fullscreen & Live Sports Shortcut */}
                  <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setRemoteOpen(false);
                        void toggleFullscreen();
                      }}
                      disabled={!authSession}
                      className="py-1.5 px-2 rounded-lg bg-[#1a2238] hover:bg-[#25314f] border border-white/10 text-[10.5px] font-semibold text-slate-100 inline-flex items-center justify-center gap-1 disabled:opacity-40"
                    >
                      {effectiveFullscreen ? <Minimize className="w-3 h-3" /> : <Maximize className="w-3 h-3" />}
                      <span>{lang === 'bn' ? 'ফুলস্ক্রিন' : 'Full'}</span>
                    </button>
                    {onOpenSportsSchedule ? (
                      <button
                        type="button"
                        onClick={() => {
                          setRemoteOpen(false);
                          onOpenSportsSchedule();
                        }}
                        className="py-1.5 px-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/40 text-[10.5px] font-semibold text-emerald-200 inline-flex items-center justify-center gap-1"
                      >
                        <Trophy className="w-3 h-3" />
                        <span>{lang === 'bn' ? 'খেলা' : 'Sports'}</span>
                      </button>
                    ) : document.pictureInPictureEnabled ? (
                      <button
                        type="button"
                        onClick={() => void togglePiP()}
                        className="py-1.5 px-2 rounded-lg bg-[#1a2238] hover:bg-[#25314f] border border-white/10 text-[10.5px] font-semibold text-slate-100 inline-flex items-center justify-center gap-1"
                      >
                        <PictureInPicture2 className="w-3 h-3" />
                        <span>PiP</span>
                      </button>
                    ) : null}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
