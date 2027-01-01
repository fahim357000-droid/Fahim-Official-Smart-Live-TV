import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ListOrdered,
  RefreshCw,
  RotateCcw,
  Search,
  Trash2,
  Tv,
  X,
} from 'lucide-react';
import type { Lang } from '../i18n/translations.ts';
import type { AdminChannelItem, AdminChannelsResponse } from '../types/tv.ts';
import { ChannelLogo } from './ChannelLogo.tsx';

interface AdminChannelsManagerProps {
  lang: Lang;
  authorizedFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onDataChanged?: (scopes: Array<'admin' | 'catalog' | 'settings'>) => void;
  onSyncCloud?: () => void;
  onCountsChange?: (counts: { orderedCount: number; totalHidden: number }) => void;
}

type ChannelViewTab = 'active' | 'ordered' | 'bin';

export function AdminChannelsManager({
  lang,
  authorizedFetch,
  onDataChanged,
  onSyncCloud,
  onCountsChange,
}: AdminChannelsManagerProps) {
  const isBn = lang === 'bn';
  const [view, setView] = useState<ChannelViewTab>('active');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [channels, setChannels] = useState<AdminChannelItem[]>([]);
  const [pinnedTop, setPinnedTop] = useState<AdminChannelItem[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [totalActive, setTotalActive] = useState(0);
  const [totalHidden, setTotalHidden] = useState(0);
  const [orderedCount, setOrderedCount] = useState(0);
  const [positionDrafts, setPositionDrafts] = useState<Record<string, string>>({});
  const [confirmResetOrder, setConfirmResetOrder] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput.trim());
      setPage(1);
    }, 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const showNotice = useCallback((tone: 'success' | 'error' | 'info', text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => {
      setNotice((cur) => (cur?.text === text ? null : cur));
    }, 3200);
  }, []);

  const loadChannels = useCallback(
    async (opts?: { targetView?: ChannelViewTab; targetPage?: number; targetQuery?: string }) => {
      const nextView = opts?.targetView ?? view;
      const nextPage = opts?.targetPage ?? page;
      const nextQuery = opts?.targetQuery ?? debouncedQuery;
      setLoading(true);
      try {
        const params = new URLSearchParams({
          view: nextView,
          q: nextQuery,
          page: String(nextPage),
          limit: '36',
        });
        const res = await authorizedFetch(`/api/admin/channels?${params.toString()}`, {
          cache: 'no-store',
        });
        if (!res.ok) {
          showNotice(
            'error',
            isBn ? `চ্যানেল তালিকা লোড হয়নি (HTTP ${res.status})` : `Failed to load channels (HTTP ${res.status})`,
          );
          return;
        }
        const data = (await res.json()) as AdminChannelsResponse;
        setChannels(Array.isArray(data.channels) ? data.channels : []);
        setPinnedTop(Array.isArray(data.pinnedTop) ? data.pinnedTop : []);
        setTotal(Number(data.total) || 0);
        setHasMore(Boolean(data.hasMore));
        setTotalActive(Number(data.totalActive) || 0);
        setTotalHidden(Number(data.totalHidden) || 0);
        setOrderedCount(Number(data.orderedCount) || 0);
        onCountsChange?.({
          orderedCount: Number(data.orderedCount) || 0,
          totalHidden: Number(data.totalHidden) || 0,
        });
      } catch {
        showNotice(
          'error',
          isBn ? 'নেটওয়ার্ক সমস্যার কারণে চ্যানেল লোড হয়নি।' : 'Network error loading channels.',
        );
      } finally {
        setLoading(false);
      }
    },
    [authorizedFetch, view, page, debouncedQuery, isBn, showNotice, onCountsChange],
  );

  useEffect(() => {
    void loadChannels();
  }, [loadChannels]);

  const notifySync = useCallback(() => {
    onDataChanged?.(['catalog', 'settings']);
    onSyncCloud?.();
  }, [onDataChanged, onSyncCloud]);

  const handleMove = async (channelId: string, position: number | 'top' | 'up' | 'down' | 'bottom') => {
    if (actingId) return;
    setActingId(channelId);
    try {
      const res = await authorizedFetch('/api/admin/channels/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId, position }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        channelName?: string;
        position?: number;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        showNotice('error', data?.error || (isBn ? 'সিরিয়াল পরিবর্তন ব্যর্থ হয়েছে।' : 'Failed to update order.'));
        return;
      }
      setPositionDrafts((prev) => ({ ...prev, [channelId]: '' }));
      showNotice(
        'success',
        isBn
          ? `"${data.channelName || channelId}" এখন #${data.position} নম্বরে — লাইভ টিভি অ্যাপে অটো সেভ হয়েছে!`
          : `"${data.channelName || channelId}" moved to #${data.position} — synced live!`,
      );
      notifySync();
      await loadChannels();
    } catch {
      showNotice('error', isBn ? 'নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।' : 'Network error.');
    } finally {
      setActingId(null);
    }
  };

  const handleSetExactPosition = (e: FormEvent, channelId: string) => {
    e.preventDefault();
    const raw = (positionDrafts[channelId] || '').trim();
    const num = Number(raw);
    if (!Number.isFinite(num) || num < 1) {
      showNotice('error', isBn ? '১ বা তার বেশি একটি সঠিক সংখ্যা লিখুন।' : 'Enter a valid number (1 or higher).');
      return;
    }
    void handleMove(channelId, Math.round(num));
  };

  const handleHideToBin = async (channel: AdminChannelItem) => {
    if (actingId) return;
    setActingId(channel.id);
    try {
      const res = await authorizedFetch('/api/admin/channels/hide', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channelId: channel.id }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        showNotice('error', data?.error || (isBn ? 'বাদ দেওয়া যায়নি।' : 'Could not remove channel.'));
        return;
      }
      showNotice(
        'success',
        isBn
          ? `"${channel.name}" রিসাইকেল বিনে পাঠানো হয়েছে — যেকোনো সময় ফিরিয়ে আনতে পারবেন!`
          : `"${channel.name}" moved to Recycle Bin — restore anytime!`,
      );
      notifySync();
      await loadChannels();
    } catch {
      showNotice('error', isBn ? 'নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।' : 'Network error.');
    } finally {
      setActingId(null);
    }
  };

  const handleRestore = async (channelId?: string, opts?: { restoreAll?: boolean; toTop?: boolean }) => {
    if (actingId) return;
    setActingId(opts?.restoreAll ? '__restore_all__' : channelId || '__restore__');
    try {
      const res = await authorizedFetch('/api/admin/channels/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelId,
          restoreAll: Boolean(opts?.restoreAll),
          toTop: Boolean(opts?.toTop),
        }),
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (!res.ok || !data?.ok) {
        showNotice('error', data?.error || (isBn ? 'ফিরিয়ে আনা যায়নি।' : 'Could not restore channel.'));
        return;
      }
      showNotice(
        'success',
        opts?.restoreAll
          ? isBn
            ? 'রিসাইকেল বিনের সব চ্যানেল আবার সফটওয়্যারে ফিরে এসেছে!'
            : 'All channels restored from Recycle Bin!'
          : opts?.toTop
            ? isBn
              ? 'চ্যানেলটি ফিরিয়ে এনে #1 নম্বরে বসানো হয়েছে — লাইভ টিভিতে অটো সেভ!'
              : 'Restored directly to #1 and synced live!'
            : isBn
              ? 'চ্যানেলটি আবার লাইভ টিভি সফটওয়্যারে ফিরে এসেছে!'
              : 'Channel restored to Live TV app!',
      );
      notifySync();
      await loadChannels();
    } catch {
      showNotice('error', isBn ? 'নেটওয়ার্ক সমস্যা। আবার চেষ্টা করুন।' : 'Network error.');
    } finally {
      setActingId(null);
    }
  };

  const handleResetOrder = async () => {
    setConfirmResetOrder(false);
    setActingId('__reset_order__');
    try {
      const res = await authorizedFetch('/api/admin/channel-order', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: [] }),
      });
      if (!res.ok) {
        showNotice('error', isBn ? 'রিসেট করা যায়নি।' : 'Failed to reset order.');
        return;
      }
      showNotice(
        'success',
        isBn ? 'সব চ্যানেলের সিরিয়াল ডিফল্টে রিসেট হয়েছে।' : 'Channel order reset to default.',
      );
      notifySync();
      await loadChannels();
    } finally {
      setActingId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / 36));

  return (
    <section className="rounded-2xl bg-[#14103B]/90 border border-sky-400/35 p-4 sm:p-5 shadow-[0_10px_28px_-10px_rgba(14,165,233,0.35)] space-y-4 min-w-0">
      {/* Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0">
          <h3 className="text-sm sm:text-base font-bold text-white flex items-center gap-2">
            <ListOrdered className="w-4 h-4 text-sky-300 shrink-0" />
            <span>{isBn ? 'চ্যানেল সাজান ও রিসাইকেল বিন' : 'Channels & Recycle Bin'}</span>
          </h3>
          <p className="text-xs text-indigo-100/80 mt-0.5 tabular-nums">
            {isBn
              ? `চালু ${totalActive.toLocaleString()}টি · সিরিয়াল করা ${orderedCount}টি · রিসাইকেল বিনে ${totalHidden}টি — প্রতিটি পরিবর্তন অটো সেভ হবে`
              : `${totalActive.toLocaleString()} active · ${orderedCount} ordered · ${totalHidden} in Recycle Bin — auto-saved live`}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadChannels()}
          disabled={loading}
          className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-semibold text-white disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 text-sky-300 ${loading ? 'animate-spin' : ''}`} />
          <span>{isBn ? 'রিফ্রেশ' : 'Refresh'}</span>
        </button>
      </div>

      {/* Live Auto-Save Toast */}
      {notice && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-xs font-semibold border flex items-center gap-2 ${
            notice.tone === 'success'
              ? 'bg-emerald-500/20 border-emerald-300/45 text-emerald-100'
              : notice.tone === 'error'
                ? 'bg-rose-500/25 border-rose-300/45 text-rose-100'
                : 'bg-sky-500/20 border-sky-300/45 text-sky-100'
          }`}
        >
          {notice.tone === 'success' ? <Check className="w-4 h-4 shrink-0" /> : <X className="w-4 h-4 shrink-0" />}
          <span className="break-words">{notice.text}</span>
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setView('active');
            setPage(1);
          }}
          className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
            view === 'active'
              ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white border-white/30 shadow-md'
              : 'bg-[#0E0B2D] text-indigo-100/85 border-white/15 hover:bg-white/10'
          }`}
        >
          <Tv className="w-3.5 h-3.5 shrink-0" />
          <span>{isBn ? 'সব চ্যানেল' : 'All Channels'}</span>
          <span className="font-mono opacity-85 tabular-nums">{totalActive.toLocaleString()}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setView('ordered');
            setPage(1);
          }}
          className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
            view === 'ordered'
              ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 border-white/30 shadow-md'
              : 'bg-[#0E0B2D] text-indigo-100/85 border-white/15 hover:bg-white/10'
          }`}
        >
          <ListOrdered className="w-3.5 h-3.5 shrink-0" />
          <span>{isBn ? 'আমার সিরিয়াল' : 'My Order'}</span>
          <span className="font-mono opacity-85 tabular-nums">{orderedCount}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setView('bin');
            setPage(1);
          }}
          className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all ${
            view === 'bin'
              ? 'bg-gradient-to-r from-rose-500 to-pink-600 text-white border-white/30 shadow-md'
              : 'bg-[#0E0B2D] text-indigo-100/85 border-white/15 hover:bg-white/10'
          }`}
        >
          <Trash2 className="w-3.5 h-3.5 shrink-0" />
          <span>{isBn ? 'রিসাইকেল বিন' : 'Recycle Bin'}</span>
          <span className="font-mono opacity-90 tabular-nums">{totalHidden}</span>
        </button>
      </div>

      {/* Top Pinned Quick Strip */}
      {view !== 'bin' && pinnedTop.length > 0 && (
        <div className="rounded-xl bg-[#0E0B2D]/90 border border-amber-400/30 p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] font-bold text-amber-300">
              {isBn
                ? 'বর্তমান ১ম থেকে শীর্ষ চ্যানেল সিরিয়াল:'
                : 'Current top channel sequence:'}
            </p>
            {!confirmResetOrder ? (
              <button
                type="button"
                onClick={() => setConfirmResetOrder(true)}
                className="text-[11px] font-semibold text-rose-200 hover:text-white underline-offset-2 hover:underline"
              >
                {isBn ? 'সিরিয়াল রিসেট' : 'Reset order'}
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 text-[11px]">
                <span className="text-amber-200">{isBn ? 'নিশ্চিত?' : 'Reset all?'}</span>
                <button
                  type="button"
                  onClick={() => void handleResetOrder()}
                  className="px-2 py-0.5 rounded bg-rose-500 text-white font-bold"
                >
                  {isBn ? 'হ্যাঁ' : 'Yes'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetOrder(false)}
                  className="px-2 py-0.5 rounded bg-white/10 text-white"
                >
                  {isBn ? 'না' : 'No'}
                </button>
              </div>
            )}
          </div>
          <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
            {pinnedTop.slice(0, 12).map((ch, idx) => (
              <div
                key={ch.id}
                className="shrink-0 flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/15"
              >
                <span className="font-mono text-[11px] font-extrabold text-amber-300 tabular-nums">
                  #{idx + 1}
                </span>
                <span className="text-xs font-semibold text-white whitespace-nowrap max-w-[120px] truncate">
                  {ch.name}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Search Bar + Bin Restore All */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-sky-300/80 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={
              view === 'bin'
                ? isBn
                  ? 'রিসাইকেল বিনে চ্যানেল সার্চ করুন...'
                  : 'Search inside Recycle Bin...'
                : isBn
                  ? 'চ্যানেল নাম, দেশ বা ক্যাটাগরি সার্চ করুন...'
                  : 'Search channel name, country, or category...'
            }
            className="w-full min-h-[44px] bg-[#0E0B2D] border border-sky-400/35 rounded-xl pl-9 pr-9 py-2 text-xs sm:text-sm text-white placeholder:text-indigo-200/50 focus:outline-none focus:border-sky-300 focus:ring-2 focus:ring-sky-400/25"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              aria-label={isBn ? 'মুছুন' : 'Clear'}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-indigo-200 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {view === 'bin' && totalHidden > 0 && (
          <button
            type="button"
            disabled={actingId !== null}
            onClick={() => void handleRestore(undefined, { restoreAll: true })}
            className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 disabled:opacity-50 text-white text-xs font-extrabold whitespace-nowrap shrink-0 shadow-md"
          >
            <RotateCcw className="w-4 h-4 shrink-0" />
            <span>{isBn ? 'সব ফিরিয়ে আনুন' : 'Restore All'}</span>
          </button>
        )}
      </div>

      {/* Channel List */}
      {loading && channels.length === 0 ? (
        <div className="py-10 text-center text-xs text-sky-200 rounded-xl bg-[#0E0B2D] border border-white/15">
          {isBn ? 'চ্যানেল তালিকা লোড হচ্ছে...' : 'Loading channels...'}
        </div>
      ) : channels.length === 0 ? (
        <div className="py-10 px-4 text-center space-y-1 rounded-xl bg-[#0E0B2D] border border-white/15">
          <p className="text-sm font-bold text-white">
            {view === 'bin'
              ? isBn
                ? 'রিসাইকেল বিন খালি আছে'
                : 'Recycle Bin is empty'
              : view === 'ordered'
                ? isBn
                  ? 'এখনো কোনো চ্যানেল সিরিয়াল করা হয়নি'
                  : 'No pinned channels yet'
                : isBn
                  ? 'কোনো চ্যানেল পাওয়া যায়নি'
                  : 'No matching channels found'}
          </p>
          <p className="text-xs text-indigo-200/75">
            {view === 'bin'
              ? isBn
                ? '"সব চ্যানেল" থেকে কোনো চ্যানেল বাদ দিলে সেটি এখানে জমা থাকবে—যেকোনো সময় ফিরিয়ে আনতে পারবেন।'
                : 'Channels removed from All Channels stay here safely so you can restore them anytime.'
              : isBn
                ? '"সব চ্যানেল" থেকে সার্চ করে #1, #2, #3 বা যেকোনো সিরিয়াল দিন।'
                : 'Search in All Channels and set any position (#1, #2, #3...) instantly.'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-white/10 rounded-xl bg-[#0E0B2D] border border-white/15 overflow-hidden">
          {channels.map((ch) => {
            const isBusy = actingId === ch.id;
            return (
              <div
                key={ch.id}
                className="p-3 sm:p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors"
              >
                {/* Channel Info */}
                <div className="flex items-center gap-3 min-w-0">
                  <ChannelLogo src={ch.logo} name={ch.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      {ch.position !== null && (
                        <span className="font-mono text-[11px] font-extrabold text-amber-300 tabular-nums shrink-0">
                          #{ch.position}
                        </span>
                      )}
                      <p className="text-sm font-bold text-white truncate">{ch.name}</p>
                    </div>
                    <p className="text-[11px] text-indigo-200/75 truncate mt-0.5">
                      <span>{ch.countryFlag} {ch.countryName}</span>
                      {ch.categories.length > 0 && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span>{ch.categories.slice(0, 2).join(', ')}</span>
                        </>
                      )}
                    </p>
                  </div>
                </div>

                {/* Controls */}
                {view === 'bin' ? (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy || actingId !== null}
                      onClick={() => void handleRestore(ch.id, { toTop: true })}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 hover:brightness-110 disabled:opacity-50 text-slate-950 text-xs font-extrabold whitespace-nowrap"
                    >
                      <ArrowUp className="w-3.5 h-3.5 shrink-0" />
                      <span>{isBn ? '#1 এ আনুন' : 'Restore #1'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || actingId !== null}
                      onClick={() => void handleRestore(ch.id)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:brightness-110 disabled:opacity-50 text-white text-xs font-extrabold whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>{isBn ? 'ফিরিয়ে আনুন' : 'Restore'}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy || ch.position === 1}
                      onClick={() => void handleMove(ch.id, 'top')}
                      className="min-h-[36px] px-2.5 rounded-lg bg-amber-400/20 hover:bg-amber-400/35 border border-amber-300/40 disabled:opacity-40 text-amber-200 text-xs font-extrabold whitespace-nowrap"
                      title={isBn ? '১ নম্বরে নিন' : 'Move to #1'}
                    >
                      #1
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || ch.position === 1}
                      onClick={() => void handleMove(ch.id, 'up')}
                      aria-label={isBn ? 'উপরে নিন' : 'Move up'}
                      className="min-h-[36px] min-w-[36px] rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 disabled:opacity-40 text-white flex items-center justify-center"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleMove(ch.id, 'down')}
                      aria-label={isBn ? 'নিচে নিন' : 'Move down'}
                      className="min-h-[36px] min-w-[36px] rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 disabled:opacity-40 text-white flex items-center justify-center"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>

                    <form
                      onSubmit={(e) => handleSetExactPosition(e, ch.id)}
                      className="inline-flex items-center gap-1"
                    >
                      <input
                        type="number"
                        min={1}
                        max={500}
                        inputMode="numeric"
                        value={positionDrafts[ch.id] ?? ''}
                        onChange={(e) =>
                          setPositionDrafts((prev) => ({ ...prev, [ch.id]: e.target.value }))
                        }
                        placeholder={ch.position ? String(ch.position) : '#'}
                        aria-label={isBn ? 'সিরিয়াল নম্বর লিখুন' : 'Exact serial number'}
                        className="w-14 min-h-[36px] px-2 rounded-lg bg-[#16103C] border border-sky-400/35 text-xs font-mono text-white text-center placeholder:text-indigo-200/45 focus:outline-none focus:border-amber-300"
                      />
                      <button
                        type="submit"
                        disabled={isBusy || !(positionDrafts[ch.id] || '').trim()}
                        className="min-h-[36px] px-2.5 rounded-lg bg-sky-500/80 hover:bg-sky-400 disabled:opacity-40 text-slate-950 text-xs font-extrabold whitespace-nowrap"
                      >
                        {isBn ? 'সেট' : 'Set'}
                      </button>
                    </form>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleHideToBin(ch)}
                      className="min-h-[36px] inline-flex items-center gap-1 px-2.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 border border-rose-300/40 disabled:opacity-40 text-rose-100 text-xs font-bold whitespace-nowrap"
                      title={isBn ? 'রিসাইকেল বিনে পাঠান' : 'Send to Recycle Bin'}
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{isBn ? 'বাদ দিন' : 'Bin'}</span>
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-2 pt-1 text-xs">
          <button
            type="button"
            disabled={page <= 1 || loading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white font-semibold"
          >
            {isBn ? '← আগের পাতা' : '← Previous'}
          </button>
          <span className="font-mono text-indigo-200 tabular-nums">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={!hasMore || loading}
            onClick={() => setPage((p) => p + 1)}
            className="min-h-[38px] px-3.5 rounded-xl bg-white/10 hover:bg-white/20 disabled:opacity-40 text-white font-semibold"
          >
            {isBn ? 'পরের পাতা →' : 'Next →'}
          </button>
        </div>
      )}
    </section>
  );
}
