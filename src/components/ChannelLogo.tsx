import { memo, useEffect, useState } from 'react';
import { Tv } from 'lucide-react';

interface ChannelLogoProps {
  src: string | null;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

const PROXY_FIRST_HOSTS = [
  'imgur.com',
  'i.imgur.com',
  'ibb.co',
  'i.ibb.co',
  'wikia.nocookie.net',
  'wikimedia.org',
  'upload.wikimedia.org',
  'jagobd.com',
  'nktvbangla.com',
  'papaji.freetvindia.com',
  'jiotvimages.cdn.jio.com',
  'tvchinese.net',
  'vivalivetv.com',
];

const EMBLEM_PALETTES = [
  'from-amber-500 via-orange-500 to-rose-600 text-white border-amber-300/45',
  'from-sky-500 via-blue-600 to-indigo-700 text-white border-sky-300/45',
  'from-emerald-500 via-teal-600 to-cyan-700 text-white border-emerald-300/45',
  'from-fuchsia-500 via-purple-600 to-indigo-700 text-white border-fuchsia-300/45',
  'from-rose-500 via-pink-600 to-purple-700 text-white border-rose-300/45',
  'from-cyan-500 via-sky-600 to-blue-700 text-white border-cyan-300/45',
  'from-lime-500 via-emerald-600 to-teal-700 text-white border-lime-300/45',
  'from-orange-500 via-red-600 to-pink-700 text-white border-orange-300/45',
];

function hashName(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i += 1) {
    h = (h * 31 + name.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function isExternalHttpUrl(raw: string): boolean {
  return /^https?:\/\//i.test(raw);
}

function shouldProxyFirst(raw: string): boolean {
  if (!isExternalHttpUrl(raw)) return false;
  try {
    const host = new URL(raw).hostname.toLowerCase();
    return PROXY_FIRST_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

function buildLogoProxyUrl(raw: string): string {
  return `/api/logo-proxy?url=${encodeURIComponent(raw)}`;
}

export const ChannelLogo = memo(function ChannelLogo({
  src,
  name,
  size = 'md',
}: ChannelLogoProps) {
  const [stage, setStage] = useState<'primary' | 'proxy' | 'failed'>('primary');

  useEffect(() => {
    setStage('primary');
  }, [src]);

  const initials = name
    .replace(/[()[\]{}]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  const sizeClass =
    size === 'sm'
      ? 'w-9 h-9 text-xs rounded-md'
      : size === 'lg'
        ? 'w-14 h-14 text-base rounded-lg'
        : 'w-11 h-11 text-sm rounded-lg';

  const resolvedSrc = (() => {
    if (!src || stage === 'failed') return null;
    if (src.startsWith('/')) return src;
    if (!isExternalHttpUrl(src)) return null;
    if (stage === 'proxy') return buildLogoProxyUrl(src);
    if (shouldProxyFirst(src)) return buildLogoProxyUrl(src);
    return src;
  })();

  const handleError = () => {
    if (!src) {
      setStage('failed');
      return;
    }
    if (stage === 'primary' && isExternalHttpUrl(src) && !shouldProxyFirst(src)) {
      setStage('proxy');
      return;
    }
    setStage('failed');
  };

  const sizePx = size === 'sm' ? 36 : size === 'lg' ? 56 : 44;

  if (resolvedSrc) {
    return (
      <div
        className={`${sizeClass} shrink-0 bg-[#1A1F2B] border border-white/15 flex items-center justify-center overflow-hidden p-1`}
      >
        <img
          src={resolvedSrc}
          alt={name}
          width={sizePx}
          height={sizePx}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          fetchPriority="low"
          onError={handleError}
          className="w-full h-full object-contain rounded-sm"
        />
      </div>
    );
  }

  const palette = EMBLEM_PALETTES[hashName(name || 'TV') % EMBLEM_PALETTES.length];
  return (
    <div
      className={`${sizeClass} shrink-0 relative bg-gradient-to-br border flex flex-col items-center justify-center font-display font-extrabold tracking-tight ${palette}`}
      aria-label={name}
    >
      <span className="leading-none">
        {initials || <Tv className="w-4 h-4 text-white" />}
      </span>
      <span className="text-[7px] font-mono font-bold tracking-widest opacity-90 leading-none mt-0.5">
        TV
      </span>
    </div>
  );
});
