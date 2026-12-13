// The Skills page (sidebar): NVIDIA skill scanner, skills, and tools from MCP servers.
import { ScannerCard, SkillsCard, ToolsCard } from './SkillsToolsCard';
import { CodeRunnerCard } from './CodeRunnerCard';
import { Switch } from './SettingsScreen';
import { HubCard } from './HubCard';

export function SkillsScreen({ onPrivacy }: { onPrivacy?: () => void }) {
  return (
    <div className="page wide skills-page">
      <div className="page-head">
        <div>
          <h2>Skills</h2>
          <p className="row-sub">Skills and tools the model can use in your chats. Only skill-maker comes turned on; everything else is used once you add it, and every tool asks you first.</p>
        </div>
      </div>
      <ScannerCard Switch={Switch} />
      <SkillsCard Switch={Switch} />
      <ToolsCard Switch={Switch} />
      <CodeRunnerCard Switch={Switch} />
      <HubCard Switch={Switch} onPrivacy={onPrivacy} />
    </div>
  );
}
