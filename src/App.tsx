import { useEffect, useMemo, useRef, useState } from 'react';
import { OPEN_SEARCH, Sidebar, type Screen } from './components/Sidebar';
import { HelperAsk } from './components/HelperAsk';
import { TooltipLayer } from './components/TooltipLayer';
import { IconBug } from './components/Icons';
import { ChatScreen } from './components/ChatScreen';
import { SettingsScreen, type SettingsSection } from './components/SettingsScreen';
import { ReportDialog } from './components/ReportDialog';
import { WelcomeDialog } from './components/WelcomeDialog';
import { useEngine } from './engine';
import { useChat } from './chat/useChat';
import { useChatList } from './chat/useChatList';
import { useChatDefaults } from './chat/useChatDefaults';
import { usePresets } from './chat/usePresets';
import { useModels } from './models/useModels';
import { ModelsScreen } from './models/ModelsScreen';
import { ServerScreen } from './server/ServerScreen';
import { PrefsContext, systemFromPrefs, usePrefs } from './prefs';
import { ShortcutsDialog, useShortcuts } from './shortcuts';
import { systemFromProject, useProjects } from './projects/useProjects';
import { ProjectsScreen } from './projects/ProjectsScreen';
import { ColibriScreen } from './colibri/ColibriScreen';
import { DiscoverScreen } from './discover/DiscoverScreen';
import { SkillsScreen } from './components/SkillsScreen';
import { ImagesScreen } from './images/ImagesScreen';
import { useModelChatDefaults } from './models/ModelLibrary';
import { withDefaults } from './chat/sampling';
import { ChatTabs, useChatTabs } from './components/ChatTabs';
import { version } from '../package.json';

export function App() {
  const [screen, setScreenRaw] = useState<Screen>('chat');
  const [settingsAt, setSettingsAt] = useState<SettingsSection | 'top' | null>(null); // Settings is a window over the app
  // The setting a link points at (a CSS selector), lit for a moment; `n` makes the same link light it again.
  const [focus, setFocus] = useState<{ sel: string; n: number } | null>(null);
  const [reporting, setReporting] = useState(false); // Report a problem
  const settingsOpen = settingsAt !== null;
  const setSettingsOpen = (open: boolean, at: SettingsSection | 'top' = 'top', sel = '') => {
    setSettingsAt(open ? at : null);
    setFocus(open && (sel || at === 'privacy') ? { sel: sel || '.internet-toggle', n: Date.now() } : null);
  };
  const setScreen = (s: Screen) => { setSettingsOpen(false); setScreenRaw(s); };
  const [discoverMode, setDiscoverMode] = useState<'chat' | 'pictures'>('chat'); // Images' "Open Discover" opens it at picture models
  // The sidebar folded or not is remembered on this PC (the button at its top, or Ctrl+B).
  const [collapsed, setCollapsedRaw] = useState(() => { try { return localStorage.getItem('lmzh.sidebarCollapsed') === '1'; } catch { return false; } });
  const setCollapsed = (v: boolean | ((c: boolean) => boolean)) => setCollapsedRaw((c) => {
    const next = typeof v === 'function' ? v(c) : v;
    try { localStorage.setItem('lmzh.sidebarCollapsed', next ? '1' : '0'); } catch { /* full */ }
    return next;
  });
  // The window's title shows the version.
  useEffect(() => { document.title = `LM Manager LMZH ${version}`; }, []);
  // A narrow window (or a big zoom) folds the sidebar away so the chat keeps its room; widening the
  // window brings it back as the user had it.
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 900px)');
    let before = false;
    const apply = () => {
      if (narrow.matches) setCollapsed((c) => { before = c; return true; });
      else setCollapsed(before);
    };
    if (narrow.matches) apply();
    narrow.addEventListener('change', apply);
    return () => narrow.removeEventListener('change', apply);
  }, []);
  // Ctrl+A outside a text field selects the conversation only (or nothing), never the whole window.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'a' || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      e.preventDefault();
      const thread = document.querySelector('.thread');
      const sel = window.getSelection();
      sel?.removeAllRanges();
      if (thread && sel) { const r = document.createRange(); r.selectNodeContents(thread); sel.addRange(r); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const engine = useEngine();
  const prefs = usePrefs();
  const list = useChatList(prefs.prefs.behave);
  const chatDefaults = useChatDefaults();
  const [shortcuts, setShortcuts] = useState(false);
  const [welcome, setWelcome] = useState(false); // the first-start welcome
  useEffect(() => { window.lmzh.welcome.get().then((seen) => setWelcome(!seen)); }, []);
  const [chatProject, setChatProject] = useState<string | null>(null); // the open chat's project
  const [openProject, setOpenProject] = useState<string | null>(null); // the project page shown
  const projects = useProjects(chatProject);
  // Every chat: the project's instructions and files (if it has one), then profile and style.
  const system = [systemFromProject(projects.current), systemFromPrefs(prefs.prefs)].filter(Boolean).join('\n\n');
  // A model's own chat defaults (Models › its details › Chat defaults) start new chats while it is loaded.
  const modelDefaults = useModelChatDefaults();
  const own = engine.file ? modelDefaults.all[engine.file] : undefined;
  const startWith = useMemo(() => (own ? withDefaults(own) : chatDefaults.defaults), [own, chatDefaults.defaults]);
  const chat = useChat(engine, list.refresh, startWith, { system, thinking: prefs.prefs.thinking, autoTitle: prefs.prefs.behave.autoTitle });
  useEffect(() => { setChatProject(chat.projectId); }, [chat.projectId]);
  const models = useModels();
  const presets = usePresets();
  // Chat tabs (Settings › General › Chat options, off).
  const tabsOn = prefs.prefs.behave.chatTabs === true;
  const chatTabs = useChatTabs(tabsOn, chat.chatId, list.all);

  // The latest chat, read when a shortcut fires (the shortcuts themselves are set up once, not on every token).
  const chatRef = useRef(chat);
  chatRef.current = chat;
  const behaveRef = useRef(prefs.prefs.behave);
  behaveRef.current = prefs.prefs.behave;
  const actions = useMemo(() => ({
    newChat: () => { chatRef.current.clear(); setScreen('chat'); requestAnimationFrame(() => document.getElementById('composer-box')?.focus()); },
    search: () => { setCollapsed(false); requestAnimationFrame(() => window.dispatchEvent(new Event(OPEN_SEARCH))); },
    toggleSidebar: () => setCollapsed((c) => !c),
    settings: () => setSettingsOpen(true),
    focusBox: () => { setScreen('chat'); requestAnimationFrame(() => document.getElementById('composer-box')?.focus()); },
    stop: () => { if (chatRef.current.busy) chatRef.current.stop(); },
    list: () => setShortcuts((v) => !v),
    // Ctrl+R (when turned on in Settings › General › Chat options): a new version of the last reply.
    retry: () => {
      const c = chatRef.current;
      const last = c.messages.length - 1;
      if (!behaveRef.current.ctrlRRetry || c.busy || last < 0 || c.messages[last].role !== 'assistant') return;
      setScreen('chat');
      c.retry(last);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);
  useShortcuts(actions);
  useEffect(() => window.lmzh.onQuickEntry(actions.newChat), [actions]);

  return (
    <PrefsContext.Provider value={prefs.prefs}>
    <div className={`app ${collapsed ? 'sidebar-collapsed' : ''} ${prefs.prefs.look.sidebarSide === 'right' ? 'side-right' : ''}`}>
      <Sidebar
        screen={screen}
        onScreen={(s) => { if (s === 'discover') setDiscoverMode('chat'); setScreen(s); }}
        onNewChat={() => { chat.clear(); setScreen('chat'); }}
        onSearch={actions.search}
        onSettings={() => setSettingsOpen(true)}
        onPrivacy={() => setSettingsOpen(true, 'privacy')}
        settingsOpen={settingsOpen}
        name={prefs.prefs.name}
        collapsed={collapsed}
        onToggle={() => setCollapsed((c) => !c)}
        list={list}
        openId={chat.chatId}
        onOpen={(id) => { chat.open(id); setScreen('chat'); }}
        onRenamed={(id, t) => { if (id === chat.chatId) chat.renamed(t); }}
        onDeleted={(id) => { window.lmzh.files.forget(id); chat.deleted(id); }}
        layout={prefs.prefs.sidebar}
        onCustomize={() => setSettingsOpen(true, 'appearance', '#setting-sidebar')}
      />
      <main className={`main ${screen === 'chat' && tabsOn && chatTabs.tabs.length ? 'has-tabs' : ''}`}>
        {screen === 'chat' && tabsOn && <ChatTabs tabs={chatTabs.tabs} openId={chat.chatId} all={list.all}
          onOpen={(id) => chat.open(id)} onClose={(id) => { const next = chatTabs.close(id); if (id === chat.chatId) { if (next) chat.open(next); else chat.clear(); } }} />}
        {screen === 'chat' && <ChatScreen engine={engine} chat={chat} models={models} onManage={() => setScreen('models')} onModelSettings={() => setSettingsOpen(true, 'models', '#setting-auto-switch')} onPrivacy={() => setSettingsOpen(true, 'privacy')} onFileSetting={() => setSettingsOpen(true, 'privacy', '#setting-files-reading')} onPrivacyProof={() => setSettingsOpen(true, 'privacy', '.privacy-card')} onSaveDefault={chatDefaults.save} presets={presets} prefs={prefs}
          onSkills={() => setScreen('skills')} onImages={() => setScreen('images')} onListChanged={list.refresh} onReport={() => setReporting(true)}
          title={list.all.find((c) => c.id === chat.chatId)?.title ?? ''}
          project={projects.current && chat.projectId ? { id: projects.current.id, name: projects.current.name } : null}
          onOpenProject={(id) => { setOpenProject(id); setScreen('projects'); }} />}
        {screen === 'images' && <ImagesScreen onPrivacy={() => setSettingsOpen(true, 'privacy')} onDiscover={() => { setDiscoverMode('pictures'); setScreen('discover'); }} />}
        {screen === 'models' && <ModelsScreen engine={engine} api={models} onPrivacy={() => setSettingsOpen(true, 'privacy')} onOpenImages={() => setScreen('images')}
          prefs={prefs} defaults={modelDefaults} usual={chatDefaults.defaults}
          onNewChat={(file) => {
            if (engine.file !== file || engine.status !== 'ready') window.lmzh.loadModel(file);
            chat.clear(); setScreen('chat');
            requestAnimationFrame(() => document.getElementById('composer-box')?.focus());
          }} />}
        {screen === 'discover' && <DiscoverScreen mode={discoverMode} onOpenImages={() => setScreen('images')} onOpenSetting={() => setSettingsOpen(true, 'privacy')} />}
        {screen === 'skills' && <SkillsScreen onPrivacy={() => setSettingsOpen(true, 'privacy')} />}
        {screen === 'colibri' && <ColibriScreen engine={engine} onModels={() => setScreen('models')} />}
        {screen === 'projects' && (
          <ProjectsScreen api={projects} chats={list.all} openId={openProject} onOpenProject={setOpenProject}
            onNewChat={(pid) => { chat.clear(pid); setScreen('chat'); requestAnimationFrame(() => document.getElementById('composer-box')?.focus()); }}
            onOpenChat={(id) => { chat.open(id); setScreen('chat'); }} />
        )}
        {screen === 'server' && <ServerScreen engine={engine} />}
      </main>
      {/* Floating on every page: the helper at the chat area's bottom-left, Report a problem at the window's bottom-right. */}
      <div className="float-helper"><HelperAsk /></div>
      <button className="icon-btn float-report" onClick={() => setReporting(true)} aria-label="Report a problem" data-tip="Report a problem" data-tip-pos="above-end"><IconBug /></button>
      {settingsOpen && <SettingsScreen prefs={prefs} onChatsChanged={list.refresh} start={settingsAt === 'top' ? undefined : settingsAt ?? undefined} focus={focus} onShortcuts={() => setShortcuts(true)} onClose={() => setSettingsOpen(false)} onReport={() => setReporting(true)} onOpenSkills={() => setScreen('skills')} />}
      {reporting && <ReportDialog chatId={chat.chatId} onClose={() => setReporting(false)} onPrivacy={() => setSettingsOpen(true, 'privacy')} />}
      {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
      <TooltipLayer />
      {welcome && <WelcomeDialog prefs={prefs} onClose={() => { setWelcome(false); models.refresh(); }} />}
    </div>
    </PrefsContext.Provider>
  );
}
