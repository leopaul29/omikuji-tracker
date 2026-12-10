import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';

/** Object URL for a stored photo, revoked when it changes or unmounts. */
export function usePhotoUrl(photoId?: number): string | undefined {
  const blob = useLiveQuery(async () => (photoId ? (await db.photos.get(photoId))?.blob : undefined), [photoId]);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!blob) return setUrl(undefined);
    const u = URL.createObjectURL(blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [blob]);
  return url;
}
