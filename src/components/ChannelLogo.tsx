import { useEffect, useState } from 'react';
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
];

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

export function ChannelLogo({ src, name, size = 'md' }: ChannelLogoProps) {
  const [stage, setStage] = useState<'primary' | 'proxy' | 'failed'>('primary');

  useEffect(() => {
    setStage('primary');
  }, [src]);

  const initials = name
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

  if (resolvedSrc) {
    return (
      <div
        className={`${sizeClass} shrink-0 bg-[#1A1F2B] border border-white/10 flex items-center justify-center overflow-hidden p-1.5`}
      >
        <img
          src={resolvedSrc}
          alt={name}
          referrerPolicy="no-referrer"
          loading="lazy"
          decoding="async"
          onError={handleError}
          className="w-full h-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      className={`${sizeClass} shrink-0 bg-gradient-to-br from-[#1f2636] to-[#131722] border border-white/10 flex items-center justify-center font-display font-semibold tracking-tight text-amber-400/90`}
      aria-hidden="true"
    >
      {initials || <Tv className="w-4 h-4 text-slate-400" />}
    </div>
  );
}
