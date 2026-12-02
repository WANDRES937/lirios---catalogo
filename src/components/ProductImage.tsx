import { useEffect, useState } from 'react';
import { Package } from 'lucide-react';

interface ProductImageProps {
  src: string;
  alt: string;
  category?: string;
  className?: string;
  objectFit?: 'cover' | 'contain';
}

function getDriveIdFromUrl(url: string): string | null {
  const match = url.match(/(?:thumbnail\?id=|\/d\/|open\?id=)([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

export function ProductImage({
  src,
  alt,
  category = 'Perfumes',
  className = '',
  objectFit = 'contain',
}: ProductImageProps) {
  const [activeSrc, setActiveSrc] = useState(src);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setActiveSrc(src);
    setFailed(false);
  }, [src]);

  if (!activeSrc || failed) {
    return (
      <div
        className={`w-full h-full bg-gradient-to-br from-[#FFFDFD] via-[#FDF2F6] to-[#F7E2EA] flex flex-col items-center justify-center p-4 text-center ${className}`}
      >
        <Package className="w-6 h-6 text-[#B5446E] mb-2 opacity-80" strokeWidth={1.5} />
        <span className="text-xs font-medium text-stone-700 line-clamp-2">{alt}</span>
        <span className="text-[11px] text-stone-500 mt-0.5">{category}</span>
      </div>
    );
  }

  return (
    <img
      src={activeSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => {
        const driveId = getDriveIdFromUrl(activeSrc);
        const lh3Url = driveId ? `https://lh3.googleusercontent.com/d/${driveId}=w1000` : null;
        if (lh3Url && activeSrc !== lh3Url) {
          setActiveSrc(lh3Url);
          return;
        }
        setFailed(true);
      }}
      className={`w-full h-full ${objectFit === 'contain' ? 'object-contain' : 'object-cover'} ${className}`}
    />
  );
}
