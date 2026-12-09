// Projects: the list, and the one the open chat belongs to.
import { useCallback, useEffect, useState } from 'react';
import type { Project, ProjectSummary } from '../lmzh';
import { documents } from '../chat/attachments';

export function useProjects(openProjectId: string | null) {
  const [list, setList] = useState<ProjectSummary[]>([]);
  const [current, setCurrent] = useState<Project | null>(null);
  const refresh = useCallback(async () => setList(await window.lmzh.projects.list()), []);
  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    let live = true;
    if (!openProjectId) { setCurrent(null); return; }
    window.lmzh.projects.get(openProjectId).then((p) => { if (live) setCurrent(p); });
    return () => { live = false; };
  }, [openProjectId, list]);
  return { list, current, refresh };
}

export type ProjectsApi = ReturnType<typeof useProjects>;

/** What a project adds to the system message of each of its chats: its instructions and files. */
export function systemFromProject(p: Project | null): string {
  if (!p) return '';
  const parts = [`This chat is part of the project "${p.name}".`];
  if (p.instructions.trim()) parts.push(`Project instructions:\n${p.instructions.trim()}`);
  if (p.files.length) parts.push(`The project's files:\n${documents(p.files)}`);
  return parts.join('\n\n');
}
