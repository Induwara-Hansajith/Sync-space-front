import React, { useState } from 'react';
import { resolveMediaUrl } from '../../services/api';

interface UserAvatarProps {
  src?: string | null;
  name?: string | null;
  color?: string | null;
  alt?: string;
  className?: string;
  fallbackColor?: string;
  children?: React.ReactNode;
}

export const UserAvatar: React.FC<UserAvatarProps> = ({
  src,
  name,
  color,
  alt,
  className = '',
  fallbackColor = '#5865F2',
  children,
}) => {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const resolvedSrc = resolveMediaUrl(src);
  const showImage = Boolean(resolvedSrc && failedSrc !== resolvedSrc);
  const initial = name && name.trim() ? name.trim()[0].toUpperCase() : 'U';

  return (
    <div
      className={className}
      style={showImage ? undefined : { backgroundColor: color || fallbackColor }}
    >
      {showImage ? (
        <img
          src={resolvedSrc}
          alt={alt ?? name ?? ''}
          onError={() => setFailedSrc(resolvedSrc!)}
          className="h-full w-full rounded-full object-cover"
        />
      ) : (
        <span>{initial}</span>
      )}
      {children}
    </div>
  );
};
