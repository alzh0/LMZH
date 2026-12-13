// Small line icons, drawn here so nothing is fetched from the web.
const base = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const IconPlus = () => <svg {...base}><path d="M12 5v14M5 12h14" /></svg>;
/** New chat: a page with a pen. */
export const IconCompose = () => <svg {...base}><path d="M11 4.5H7a2.5 2.5 0 0 0-2.5 2.5v10A2.5 2.5 0 0 0 7 19.5h10a2.5 2.5 0 0 0 2.5-2.5v-4" /><path d="M17.6 4.4a1.9 1.9 0 0 1 2.7 2.7L13 14.4l-3.5.9.9-3.5z" /></svg>;
export const IconSearch = () => <svg {...base}><circle cx="10.5" cy="10.5" r="6" /><path d="m15.2 15.2 4.3 4.3" /><path d="M8 9a3 3 0 0 1 2-1.4" opacity=".6" /></svg>;
export const IconPanel = () => <svg {...base}><rect x="3.5" y="5" width="17" height="14" rx="4" /><path d="M10 5v14M6.2 9h1.3M6.2 12h1.3" /></svg>;
export const IconCube = () => <svg {...base}><path d="m12 3 8 4.5v9L12 21l-8-4.5v-9z" /><path d="m4 7.5 8 4.5 8-4.5M12 12v9" /></svg>;
export const IconServer = () => <svg {...base}><rect x="4" y="4" width="16" height="6.5" rx="2" /><rect x="4" y="13.5" width="16" height="6.5" rx="2" /><path d="M8 7.25h.01M8 16.75h.01" /></svg>;
/** Settings: LMZH's own six-sided nut with a hole. */
export const IconGear = () => <svg {...base}><path d="m12 3.2 7.6 4.4v8.8L12 20.8l-7.6-4.4V7.6z" /><circle cx="12" cy="12" r="3" /></svg>;
export const IconArrowUp = () => <svg {...base}><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>;
export const IconStop = () => <svg {...base}><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none" /></svg>;
export const IconChevron = () => <svg {...base} width={14} height={14}><path d="m6 9 6 6 6-6" /></svg>;
/** Images: a picture with a hill and a sun. */
export const IconImage = () => <svg {...base}><rect x="3.5" y="4.5" width="17" height="15" rx="4" /><circle cx="9" cy="9.6" r="1.7" /><path d="m4.5 17 4.8-4.6a1.6 1.6 0 0 1 2.2 0l2.2 2.1 1.6-1.5a1.6 1.6 0 0 1 2.2 0l3 2.9" /></svg>;
export const IconSliders = () => <svg {...base}><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>;

/** The logo (the "LZ ribbon"): one line drawing an L and a Z that share the bottom stroke. */
export const LogoMark = ({ size = 26 }: { size?: number }) => (
  <svg className="logo-mark" width={size} height={size} viewBox="-32 -33 64 64" role="img" aria-label="LMZH">
    <g fill="none" stroke="var(--accent)" strokeWidth="8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M-26 -28V26H26" /><path d="M-10 -28H24L-6 14" />
    </g>
  </svg>
);
export const IconCopy = () => <svg {...base} width={16} height={16}><rect x="8" y="8" width="12" height="12" rx="3.5" /><path d="M16 8V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3h1" /></svg>;
export const IconCheck = () => <svg {...base} width={16} height={16}><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>;
export const IconRetry = () => <svg {...base} width={16} height={16}><path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" /><path d="M4.5 4.5v4h4" /></svg>;
export const IconEdit = () => <svg {...base} width={16} height={16}><path d="M4.5 19.5h3.8L18.6 9.2a2.2 2.2 0 0 0-3.1-3.1L5.2 16.4z" /><path d="m14 7.6 2.4 2.4" /></svg>;
export const IconArrowDown = () => <svg {...base} width={16} height={16}><path d="M12 5v14M5.5 12.5 12 19l6.5-6.5" /></svg>;
/** Help: a speech bubble with a question mark. */
export const IconHelp = () => <svg {...base}><path d="M5 5.5h14a1.5 1.5 0 0 1 1.5 1.5v9a1.5 1.5 0 0 1-1.5 1.5H11l-4 3v-3H5A1.5 1.5 0 0 1 3.5 16V7A1.5 1.5 0 0 1 5 5.5z" /><path d="M10.2 9.6a1.9 1.9 0 1 1 2.6 1.8c-.5.2-.8.6-.8 1.1v.3M12 14.8h.01" /></svg>;
/** Branch: a path that splits in two. */
export const IconDots = () => <svg {...base} width={16} height={16}><path d="M6 12h.01M12 12h.01M18 12h.01" strokeWidth="2.6" /></svg>;
export const IconBranch =() => <svg {...base} width={16} height={16}><circle cx="7" cy="5.5" r="2" /><circle cx="7" cy="18.5" r="2" /><circle cx="17" cy="8.5" r="2" /><path d="M7 7.5v9M17 10.5c0 3.5-4 3.5-8.6 6.4" /></svg>;
/** Pin: keeps a skill on for the whole chat. */
export const IconPin = () => <svg {...base} width={14} height={14}><path d="M9 4h6l-1 5 3 3v2H7v-2l3-3z" /><path d="M12 14v6" /></svg>;
export const IconX = () => <svg {...base}><path d="M6 6l12 12M18 6 6 18" /></svg>;
/** Settings icons, LMZH's own: you in a rounded badge, a half-dark circle, "A" with lines, an app window, a shield with a keyhole. */
export const IconUser = () => <svg {...base}><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="10" r="2.8" /><path d="M7.6 17.3c.9-2 2.5-3 4.4-3s3.5 1 4.4 3" /></svg>;
export const IconPalette = () => <svg {...base}><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" /></svg>;
export const IconPen = () => <svg {...base}><path d="M3.5 18.5 8.5 6l5 12.5M5.5 14h6" /><path d="M16 9.5h4.5M16 13.5h4.5M16 17.5h3" /></svg>;
export const IconMonitor = () => <svg {...base}><rect x="3.5" y="4.5" width="17" height="15" rx="3.5" /><path d="M3.5 9h17" /><path d="M6.6 6.8h.01M8.8 6.8h.01" strokeWidth="2.2" /></svg>;
export const IconShield = () => <svg {...base}><path d="M12 3.5 5 6.5v5c0 4.3 3 7.6 7 9 4-1.4 7-4.7 7-9v-5z" /><circle cx="12" cy="10.8" r="1.7" /><path d="M12 12.5v2.8" /></svg>;
export const IconFolder = () => <svg {...base}><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /></svg>;
/** A small hummingbird-like mark for the Colibri section (drawn here, not Colibri's own logo). */
export const IconBird = () => <svg {...base}><path d="M4 13c3-1 5-4 7-7 1 3 3 4 6 4l3-2-1 4c-1 4-5 7-10 7-2 0-4-1-5-2l3-1z" /><path d="M14.5 8.5h.01" /></svg>;
export const IconBolt = () => <svg {...base} width={14} height={14}><path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" /></svg>;
export const IconCompass = () => <svg {...base}><circle cx="12" cy="12" r="8.5" /><path d="m15.5 8.5-2 5-5 2 2-5z" /></svg>;
/** Report a problem: a small beetle, LMZH's own drawing. */
export const IconBug = () => <svg {...base}><rect x="7.5" y="8" width="9" height="11.5" rx="4.5" /><path d="M9.5 8a2.5 2.5 0 0 1 5 0M12 11.5v8M7.5 12.5H4.5M16.5 12.5h3M7.8 16.5l-2.8 1.8M16.2 16.5l2.8 1.8M8 9.5 5.5 7.5M16 9.5l2.5-2" /></svg>;
