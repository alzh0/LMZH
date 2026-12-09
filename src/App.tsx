import { useEffect, useMemo, useState } from 'react';
import { Sidebar, type Screen } from './components/Sidebar';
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
import { systemFromPrefs, usePrefs } from './prefs';
import { ShortcutsDialog, useShortcuts } from './shortcuts';
import { systemFromProject, useProjects } from './projects/useProjects';
import { ProjectsScreen } from './projects/ProjectsScreen';
import { ColibriScreen } from './colibri/ColibriScreen';
import { DiscoverScreen } from './discover/DiscoverScreen';
import { SkillsScreen } from './components/SkillsScreen';

export function App() {
  const [screen, setScreenRaw] = useState<Screen>('chat');
  const [settingsAt, setSettingsAt] = useState<SettingsSection | 'top' | null>(null); // Settings is a window over the app
  const [reporting, setReporting] = useState(false); // Report a problem
  const settingsOpen = settingsAt !== null;
  const setSettingsOpen = (open: boolean, at: SettingsSection | 'top' = 'top') => setSettingsAt(open ? at : null);
  const setScreen = (s: Screen) => { setSettingsOpen(false); setScreenRaw(s); };
  const [collapsed, setCollapsed] = useState(false);
  const engine = useEngine();
  const list = useChatList();
  const chatDefaults = useChatDefaults();
  const prefs = usePrefs();
  const [shortcuts, setShortcuts] = useState(false);
  const [welcome, setWelcome] = useState(false); // the first-start welcome
  useEffect(() => { window.lmzh.welcome.get().then((seen) => setWelcome(!seen)); }, []);
  const [chatProject, setChatProject] = useState<string | null>(null); // the open chat's project
  const [openProject, setOpenProject] = useState<string | null>(null); // the project page shown
  const projects = useProjects(chatProject);
  // Every chat: the project's instructions and files (if it has one), then profile and style.
  const system = [systemFromProject(projects.current), systemFromPrefs(prefs.prefs)].filter(Boolean).join('\n\n');
  const chat = useChat(engine, list.refresh, chatDefaults.defaults, { system, thinking: prefs.prefs.thinking });
  useEffect(() => { setChatProject(chat.projectId); }, [chat.projectId]);
  const models = useModels();
  const presets = usePresets();

  const actions = useMemo(() => ({
    newChat: () => { chat.clear(); setScreen('chat'); requestAnimationFrame(() => document.getElementById('composer-box')?.focus()); },
    search: () => { setCollapsed(false); requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.search input')?.focus()); },
    toggleSidebar: () => setCollapsed((c) => !c),
    settings: () => setSettingsOpen(true),
    focusBox: () => { setScreen('chat'); requestAnimationFrame(() => document.getElementById('composer-box')?.focus()); },
    stop: () => { if (chat.busy) chat.stop(); },
    list: () => setShortcuts((v) => !v),
  }), [chat]);
  useShortcuts(actions);
  useEffect(() => window.lmzh.onQuickEntry(actions.newChat), [actions]);

  return (
    <div className={`app ${collapsed ? 'sidebar-collapsed' : ''}`}>
      <Sidebar
        screen={screen}
        onScreen={setScreen}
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
      />
      <main className="main">
        {screen === 'chat' && <ChatScreen engine={engine} chat={chat} models={models} onManage={() => setScreen('models')} onModelSettings={() => setSettingsOpen(true, 'models')} onPrivacy={() => setSettingsOpen(true, 'privacy')} onSaveDefault={chatDefaults.save} presets={presets} prefs={prefs}
          onSkills={() => setScreen('skills')} onListChanged={list.refresh} onReport={() => setReporting(true)}
          title={list.all.find((c) => c.id === chat.chatId)?.title ?? ''}
          project={projects.current && chat.projectId ? { id: projects.current.id, name: projects.current.name } : null}
          onOpenProject={(id) => { setOpenProject(id); setScreen('projects'); }} />}
        {screen === 'models' && <ModelsScreen engine={engine} api={models} onPrivacy={() => setSettingsOpen(true, 'privacy')} />}
        {screen === 'discover' && <DiscoverScreen onOpenSetting={() => setSettingsOpen(true, 'privacy')} />}
        {screen === 'skills' && <SkillsScreen onPrivacy={() => setSettingsOpen(true, 'privacy')} />}
        {screen === 'colibri' && <ColibriScreen engine={engine} />}
        {screen === 'projects' && (
          <ProjectsScreen api={projects} chats={list.all} openId={openProject} onOpenProject={setOpenProject}
            onNewChat={(pid) => { chat.clear(pid); setScreen('chat'); requestAnimationFrame(() => document.getElementById('composer-box')?.focus()); }}
            onOpenChat={(id) => { chat.open(id); setScreen('chat'); }} />
        )}
        {screen === 'server' && <ServerScreen engine={engine} />}
      </main>
      {settingsOpen && <SettingsScreen prefs={prefs} start={settingsAt === 'top' ? undefined : settingsAt ?? undefined} onShortcuts={() => setShortcuts(true)} onClose={() => setSettingsOpen(false)} onReport={() => setReporting(true)} />}
      {reporting && <ReportDialog chatId={chat.chatId} onClose={() => setReporting(false)} onPrivacy={() => setSettingsOpen(true, 'privacy')} />}
      {shortcuts && <ShortcutsDialog onClose={() => setShortcuts(false)} />}
      {welcome && <WelcomeDialog prefs={prefs} onClose={() => { setWelcome(false); models.refresh(); }} />}
    </div>
  );
}
