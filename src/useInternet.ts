import { useEffect, useState } from 'react';

/** The Internet access setting, kept live: off unless the user confirmed turning it on. */
export function useInternet() {
  const [on, setOn] = useState(false);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    let live = true;
    window.lmzh.internet.status().then((v) => { if (live) setOn(v); });
    const off = window.lmzh.internet.onChange((v) => setOn(v));
    return () => { live = false; off(); };
  }, []);
  /** Turning on opens the app's warning; the setting changes only if the user confirms. */
  const change = async (want: boolean) => {
    setAsking(true);
    try { setOn(await window.lmzh.internet.set(want)); } finally { setAsking(false); }
  };
  return { on, asking, change };
}
