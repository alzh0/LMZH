// Projects: a list of projects, and one project's page with its
// instructions, its files and its chats. Every chat started here follows the instructions
// and can read the files.
import { useEffect, useState } from 'react';
import type { ChatSummary, Project } from '../lmzh';
import type { ProjectsApi } from './useProjects';
import { sizeLabel } from '../chat/attachments';
import { IconFolder, IconPlus } from '../components/Icons';

type Props = {
  api: ProjectsApi; chats: ChatSummary[]; openId: string | null;
  onOpenProject: (id: string | null) => void;
  onNewChat: (projectId: string) => void; onOpenChat: (id: string) => void;
};

function ProjectPage({ id, api, chats, onBack, onNewChat, onOpenChat }: {
  id: string; api: ProjectsApi; chats: ChatSummary[]; onBack: () => void;
  onNewChat: (projectId: string) => void; onOpenChat: (id: string) => void;
}) {
  const [p, setP] = useState<Project | null>(null);
  const [instructions, setInstructions] = useState('');
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  useEffect(() => {
    window.lmzh.projects.get(id).then((x) => { setP(x); setInstructions(x?.instructions ?? ''); setName(x?.name ?? ''); });
  }, [id]);
  if (!p) return <div className="page wide"><p className="row-sub">Loading…</p></div>;

  const save = async (patch: Partial<Project>) => { const x = await window.lmzh.projects.save({ ...p, ...patch }); setP(x); api.refresh(); };
  const addFiles = async () => {
    const r = await window.lmzh.projects.addFiles(p.id);
    if (!r) return;
    setP(r.project); api.refresh();
    setNote(r.skipped.length ? `Not added: ${r.skipped.join(', ')}. Only text files up to 1 MB.` : '');
  };
  const own = chats.filter((c) => c.projectId === p.id);

  return (
    <div className="page wide project-page">
      <button className="back-link" onClick={onBack}>‹ All projects</button>
      <div className="page-head">
        <input className="project-title" aria-label="Project name" value={name} onChange={(e) => setName(e.target.value)}
          onBlur={() => { if (name.trim() && name !== p.name) save({ name: name.trim() }); }} />
        <button className="btn primary" onClick={() => onNewChat(p.id)}>New chat in project</button>
      </div>

      <div className="project-grid">
        <section className="card">
          <div className="row-title">Chats</div>
          {own.length === 0 && <div className="row-sub">No chats yet. Chats started here follow the instructions and can read the files.</div>}
          {own.map((c) => (
            <button key={c.id} className="project-chat" onClick={() => onOpenChat(c.id)}>
              <span>{c.title}</span><span className="faint">{new Date(c.updatedAt).toLocaleDateString('en-GB')}</span>
            </button>
          ))}
        </section>

        <div className="project-side">
          <section className="card">
            <div className="row-title">Instructions</div>
            <div className="row-sub">How LMZH should work in every chat of this project.</div>
            <textarea className="prompt-box" rows={6} aria-label="Project instructions" value={instructions}
              placeholder="For example: You are helping me plan my garden. Keep answers practical."
              onChange={(e) => setInstructions(e.target.value)}
              onBlur={() => { if (instructions !== p.instructions) save({ instructions }); }} />
          </section>
          <section className="card">
            <div className="row">
              <div><div className="row-title">Files</div><div className="row-sub">Text files every chat here can read (copies, 1 MB each)</div></div>
              <button className="btn" onClick={addFiles}>Add files</button>
            </div>
            {note && <div className="note error">{note}</div>}
            {p.files.map((f, i) => (
              <div className="row file-row" key={`${f.name}-${i}`}>
                <div className="row-sub mono">{f.name} · {sizeLabel(f.text)}</div>
                <button className="btn" onClick={() => save({ files: p.files.filter((_, j) => j !== i) })}>Remove</button>
              </div>
            ))}
          </section>
          <div className="danger-zone">
            {confirmDelete
              ? <>Delete this project? Its instructions and its copies of files go for good; its chats stay, as ordinary chats.
                  <button className="btn" onClick={() => setConfirmDelete(false)}>Keep</button>
                  <button className="btn danger" onClick={async () => { await window.lmzh.projects.remove(p.id); api.refresh(); onBack(); }}>Delete</button></>
              : <button className="btn" onClick={() => setConfirmDelete(true)}>Delete project</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

export function ProjectsScreen({ api, chats, openId, onOpenProject, onNewChat, onOpenChat }: Props) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  if (openId) {
    return <ProjectPage id={openId} api={api} chats={chats} onBack={() => onOpenProject(null)} onNewChat={onNewChat} onOpenChat={onOpenChat} />;
  }
  const create = async () => {
    if (!name.trim()) return;
    const p = await window.lmzh.projects.save({ name: name.trim(), instructions: '', files: [] });
    setNaming(false); setName('');
    await api.refresh();
    onOpenProject(p.id);
  };
  return (
    <div className="page wide">
      <div className="page-head">
        <h2>Projects</h2>
        {!naming && <button className="btn primary" onClick={() => setNaming(true)}><IconPlus /> New project</button>}
      </div>
      {naming && (
        <section className="card new-project">
          <input className="text-input" autoFocus aria-label="New project name" placeholder="Name your project" value={name}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.nativeEvent.isComposing || e.repeat) return; if (e.key === 'Enter') create(); if (e.key === 'Escape') setNaming(false); }} />
          <div className="edit-actions">
            <button className="btn" onClick={() => setNaming(false)}>Cancel</button>
            <button className="btn primary" disabled={!name.trim()} onClick={create}>Create project</button>
          </div>
        </section>
      )}
      {api.list.length === 0 && !naming && (
        <section className="card"><div className="row-sub">A project keeps its own instructions and files for all its chats. Create one to start.</div></section>
      )}
      <div className="project-cards">
        {api.list.map((p) => (
          <button className="card project-card" key={p.id} onClick={() => onOpenProject(p.id)}>
            <IconFolder /><span className="row-title">{p.name}</span>
            <span className="row-sub">{p.files} file{p.files === 1 ? '' : 's'} · updated {new Date(p.updatedAt).toLocaleDateString('en-GB')}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
