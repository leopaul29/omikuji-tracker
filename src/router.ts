import { useEffect, useState } from 'react';

/** Current hash path without the leading '#', e.g. '/o/3/edit'. Hash routing works on any static host. */
export function useRoute(): string {
  const read = () => location.hash.slice(1) || '/';
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const onChange = () => setRoute(read());
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

export const go = (path: string) => { location.hash = path; };
export const replace = (path: string) => location.replace(`#${path}`);
