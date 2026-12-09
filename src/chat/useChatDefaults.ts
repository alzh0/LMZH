import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_SETTINGS, withDefaults, type ChatSettings } from './sampling';

/** The settings new chats start with; the user can save their own. */
export function useChatDefaults() {
  const [defaults, setDefaults] = useState<ChatSettings>(DEFAULT_SETTINGS);
  useEffect(() => { window.lmzh.chatDefaults().then((d) => setDefaults(withDefaults(d))); }, []);
  const save = useCallback(async (s: ChatSettings) => { await window.lmzh.setChatDefaults(s); setDefaults(s); }, []);
  return { defaults, save };
}
