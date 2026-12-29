import { useCallback, useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, RefreshCw, Trophy, Tv, X } from 'lucide-react';
import type { Lang } from '../i18n/translations.ts';
import type { MatchState, SportKind, SportsFixture, SportsFixturesResponse } from '../types/tv.ts';

interface LiveSportsScheduleProps {
  open: boolean;
  lang: Lang;
  onClose: () => void;
  onWatchSportsChannels: (match: SportsFixture) => void;
}

type SportFilter = 'all' | SportKind;
type StateFilter = 'all' | MatchState;

function formatMatchTime(iso: string, lang: Lang): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  try {
    return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

function formatCountdown(iso: string, nowMs: number, lang: Lang): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.floor((ts - nowMs) / 1000);
  if (diffSec <= 0) return lang === 'bn' ? 'শীঘ্রই শুরু' : 'Starting soon';
  const days = Math.floor(diffSec / 86400);
  const hrs = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  if (days > 0) {
    return lang === 'bn' ? `${days} দিন ${hrs} ঘণ্টা পর` : `In ${days}d ${hrs}h`;
  }
  if (hrs > 0) {
    return lang === 'bn' ? `${hrs} ঘণ্টা ${mins} মি. পর` : `In ${hrs}h ${mins}m`;
  }
  return lang === 'bn' ? `${Math.max(1, mins)} মি. পর` : `In ${Math.max(1, mins)}m`;
}

function TeamBadge({ logo, shortName, name }: { logo: string | null; shortName: string; name: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [logo]);

  if (logo && !failed) {
    return (
      <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-white/95 border border-white/25 p-1.5 flex items-center justify-center shrink-0 shadow-sm overflow-hidden">
        <img
          src={logo}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  return (
    <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-full bg-gradient-to-br from-amber-500 via-orange-500 to-rose-600 border border-amber-300/60 flex items-center justify-center font-mono text-[11px] font-extrabold text-white shrink-0 shadow-sm">
      {shortName.slice(0, 3).toUpperCase()}
    </div>
  );
}

function MatchCard({
  match,
  lang,
  nowMs,
  onWatchSportsChannels,
}: {
  match: SportsFixture;
  lang: Lang;
  nowMs: number;
  onWatchSportsChannels: (match: SportsFixture) => void;
}) {
  const isLive = match.state === 'live';
  const isUpcoming = match.state === 'upcoming';
  const sportLabel =
    match.sport === 'cricket'
      ? lang === 'bn'
        ? 'ক্রিকেট'
        : 'Cricket'
      : match.sport === 'football'
        ? lang === 'bn'
          ? 'ফুটবল'
          : 'Football'
        : lang === 'bn'
          ? 'বাস্কেটবল'
          : 'Basketball';

  const sportBadgeClass =
    match.sport === 'cricket'
      ? 'bg-emerald-500/20 text-emerald-200 border-emerald-400/35'
      : match.sport === 'football'
        ? 'bg-sky-500/20 text-sky-200 border-sky-400/35'
        : 'bg-orange-500/20 text-orange-200 border-orange-400/35';

  const formattedTime = formatMatchTime(match.startTime, lang);
  const countdown = isUpcoming ? formatCountdown(match.startTime, nowMs, lang) : '';

  return (
    <article
      className={`rounded-xl border p-3.5 transition-colors flex flex-col gap-3 ${
        isLive
          ? 'bg-gradient-to-br from-[#191d32]/95 via-[#172138]/95 to-[#21152a]/95 border-rose-400/55 shadow-md'
          : 'bg-[#111726]/92 border-white/12 hover:border-amber-400/40'
      }`}
    >
      {/* Top Meta Row: League, Sport & Status */}
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className={`px-2 py-0.5 rounded-md border font-semibold shrink-0 ${sportBadgeClass}`}>
            {sportLabel}
          </span>
          <span className="text-slate-300 font-medium truncate">{match.league}</span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {isLive ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-500 text-white font-bold uppercase tracking-wide">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" aria-hidden="true" />
              <span>{lang === 'bn' ? 'লাইভ' : 'LIVE'}</span>
            </span>
          ) : isUpcoming ? (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-400/45 text-amber-200 font-semibold">
              <Clock className="w-3 h-3" />
              <span>{countdown || (lang === 'bn' ? 'আসছে' : 'UPCOMING')}</span>
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-md bg-white/10 text-slate-300 font-semibold">
              {match.statusDetail || (lang === 'bn' ? 'সমাপ্ত' : 'FINAL')}
            </span>
          )}
        </div>
      </div>

      {/* Matchup Row: Team A VS Team B (stacked logo above name on mobile so scores never truncate!) */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="flex flex-col sm:flex-row items-center sm:items-center gap-1.5 sm:gap-2.5 min-w-0 text-center sm:text-left">
          <TeamBadge
            logo={match.homeTeam.logo}
            shortName={match.homeTeam.shortName}
            name={match.homeTeam.name}
          />
          <div className="min-w-0 w-full">
            <p className="text-xs sm:text-sm font-bold text-white leading-tight line-clamp-2">
              {match.homeTeam.name}
            </p>
            {match.state !== 'upcoming' && match.homeTeam.score && (
              <p className="text-[11px] sm:text-xs font-mono font-bold text-amber-300 mt-0.5 tabular-nums leading-tight break-words">
                {match.homeTeam.score}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-col items-center justify-center px-1 sm:px-2">
          <span className="px-2 py-0.5 rounded-md bg-white/10 border border-white/15 font-mono text-[10px] font-bold text-amber-300">
            VS
          </span>
        </div>

        <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-1.5 sm:gap-2.5 min-w-0 text-center sm:text-right">
          <div className="min-w-0 w-full">
            <p className="text-xs sm:text-sm font-bold text-white leading-tight line-clamp-2">
              {match.awayTeam.name}
            </p>
            {match.state !== 'upcoming' && match.awayTeam.score && (
              <p className="text-[11px] sm:text-xs font-mono font-bold text-amber-300 mt-0.5 tabular-nums leading-tight break-words">
                {match.awayTeam.score}
              </p>
            )}
          </div>
          <TeamBadge
            logo={match.awayTeam.logo}
            shortName={match.awayTeam.shortName}
            name={match.awayTeam.name}
          />
        </div>
      </div>

      {/* Bottom Row: Time / Summary + Watch Action */}
      <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 text-slate-300 min-w-0 truncate">
          <Calendar className="w-3.5 h-3.5 text-amber-400/90 shrink-0" />
          <span className="truncate">
            {match.summary || (isLive && match.statusDetail ? match.statusDetail : formattedTime)}
          </span>
        </div>

        <button
          type="button"
          onClick={() => onWatchSportsChannels(match)}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold transition-colors whitespace-nowrap shrink-0 shadow-sm"
        >
          <Tv className="w-3 h-3" />
          <span>{lang === 'bn' ? 'খেলা দেখুন' : 'Watch Live'}</span>
        </button>
      </div>
    </article>
  );
}

export function LiveSportsSchedule({
  open,
  lang,
  onClose,
  onWatchSportsChannels,
}: LiveSportsScheduleProps) {
  const [data, setData] = useState<SportsFixturesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [sportFilter, setSportFilter] = useState<SportFilter>('all');
  const [stateFilter, setStateFilter] = useState<StateFilter>('all');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const fetchFixtures = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const res = await fetch('/api/sports-fixtures', { cache: 'no-store' });
      if (!res.ok) throw new Error('Failed');
      const json = (await res.json()) as SportsFixturesResponse;
      setData(json);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (!data) {
      void fetchFixtures();
    }
    const tick = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(tick);
  }, [open, data, fetchFixtures]);

  const filtered = useMemo(() => {
    if (!data) return [];
    return data.fixtures.filter((f) => {
      if (sportFilter !== 'all' && f.sport !== sportFilter) return false;
      if (stateFilter !== 'all' && f.state !== stateFilter) return false;
      return true;
    });
  }, [data, sportFilter, stateFilter]);

  if (!open) return null;

  const counts = data?.counts ?? {
    all: 0,
    live: 0,
    upcoming: 0,
    recent: 0,
    cricket: 0,
    football: 0,
    basketball: 0,
  };

  const sportTabs: Array<{ id: SportFilter; label: string; emoji: string; count: number }> = [
    { id: 'all', label: lang === 'bn' ? 'সব খেলা' : 'All Sports', emoji: '🏆', count: counts.all },
    { id: 'cricket', label: lang === 'bn' ? 'ক্রিকেট' : 'Cricket', emoji: '🏏', count: counts.cricket },
    { id: 'football', label: lang === 'bn' ? 'ফুটবল' : 'Football', emoji: '⚽', count: counts.football },
    { id: 'basketball', label: lang === 'bn' ? 'বাস্কেটবল' : 'Basketball', emoji: '🏀', count: counts.basketball },
  ];

  const stateTabs: Array<{ id: StateFilter; label: string; count: number; dot?: boolean }> = [
    { id: 'all', label: lang === 'bn' ? 'সব ম্যাচ' : 'All', count: counts.all },
    { id: 'live', label: lang === 'bn' ? 'লাইভ' : 'Live', count: counts.live, dot: true },
    { id: 'upcoming', label: lang === 'bn' ? 'আসন্ন খেলা' : 'Upcoming', count: counts.upcoming },
    { id: 'recent', label: lang === 'bn' ? 'সম্প্রতি শেষ' : 'Recent', count: counts.recent },
  ];

  return (
    <section
      id="live-sports-schedule"
      aria-label={lang === 'bn' ? 'লাইভ খেলার সময়সূচি' : 'Live Sports Schedule'}
      className="mt-4 rounded-2xl bg-[#0e1526]/92 border border-amber-400/35 p-3.5 sm:p-5 shadow-xl scroll-mt-20"
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white flex items-center justify-center shrink-0">
            <Trophy className="w-5 h-5" />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-lg font-bold text-white leading-tight truncate">
              {lang === 'bn' ? 'লাইভ ও আসন্ন খেলার সময়সূচি' : 'Live & Upcoming Sports Fixtures'}
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-300 mt-0.5 tabular-nums truncate">
              {lang === 'bn'
                ? `লাইভ: ${counts.live} • আসন্ন: ${counts.upcoming} • শেষ: ${counts.recent}`
                : `LIVE: ${counts.live} • UPCOMING: ${counts.upcoming} • RECENT: ${counts.recent}`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void fetchFixtures()}
            disabled={loading}
            aria-label={lang === 'bn' ? 'আপডেট' : 'Refresh'}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/15 text-xs font-semibold text-slate-100 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">{lang === 'bn' ? 'আপডেট' : 'Refresh'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close sports schedule"
            className="p-1.5 rounded-lg bg-[#1A1F2B] hover:bg-[#232A3A] border border-white/15 text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Sport Filter Tabs */}
      <div className="mt-3.5 flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {sportTabs.map((tab) => {
          const active = sportFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSportFilter(tab.id)}
              className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-amber-500 border-amber-300 text-slate-950'
                  : 'bg-[#151c2e] hover:bg-[#1d2740] border-white/12 text-slate-100'
              }`}
            >
              <span aria-hidden="true">{tab.emoji}</span>
              <span>{tab.label}</span>
              <span
                className={`font-mono tabular-nums text-[10px] px-1.5 py-0.5 rounded-md ${
                  active ? 'bg-black/15 text-slate-950' : 'bg-white/10 text-amber-300'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Status Filter Pills */}
      <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {stateTabs.map((st) => {
          const active = stateFilter === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setStateFilter(st.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                  : 'bg-[#111726] hover:bg-[#192238] border-white/12 text-slate-300'
              }`}
            >
              {st.dot && <span className="w-2 h-2 rounded-full bg-rose-500" aria-hidden="true" />}
              <span>{st.label}</span>
              <span className="font-mono text-[10px] opacity-80">({st.count})</span>
            </button>
          );
        })}
      </div>

      {/* Match List */}
      <div className="mt-3.5">
        {loading && !data ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="h-32 rounded-xl bg-[#151c2e] border border-white/10 animate-pulse"
              />
            ))}
          </div>
        ) : error ? (
          <div className="rounded-xl bg-red-500/10 border border-red-400/35 p-6 text-center">
            <p className="text-sm text-red-100 font-medium">
              {lang === 'bn'
                ? 'এই মুহূর্তে খেলার সময়সূচি লোড করা যায়নি। আবার চেষ্টা করুন।'
                : 'Unable to load sports fixtures right now. Please try again.'}
            </p>
            <button
              type="button"
              onClick={() => void fetchFixtures()}
              className="mt-3 px-4 py-1.5 rounded-lg bg-amber-500 text-slate-950 text-xs font-bold"
            >
              {lang === 'bn' ? 'আবার চেষ্টা করুন' : 'Retry'}
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl bg-[#151c2e] border border-white/10 p-6 text-center text-sm text-slate-300">
            {lang === 'bn'
              ? 'এই ফিল্টারে বর্তমানে কোনো ম্যাচ নেই। অন্য ক্যাটাগরি বেছে নিন।'
              : 'No matches found for this filter. Try another category.'}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[540px] overflow-y-auto pr-0.5">
            {filtered.map((match) => (
              <MatchCard
                key={match.id}
                match={match}
                lang={lang}
                nowMs={nowMs}
                onWatchSportsChannels={onWatchSportsChannels}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
