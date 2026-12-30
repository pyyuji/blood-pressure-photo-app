import { useEffect, useState } from 'react';

interface PhotoThumbnailProps {
  blob: Blob;
  alt: string;
  className?: string;
  onClick?: () => void;
}

export function PhotoThumbnail({
  blob,
  alt,
  className,
  onClick,
}: PhotoThumbnailProps) {
  const [url, setUrl] = useState<string>('');

  useEffect(() => {
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);

  if (!url) return null;

  return (
    <img
      src={url}
      alt={alt}
      className={className}
      onClick={onClick}
    />
  );
}
