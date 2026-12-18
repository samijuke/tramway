type P = { size?: number; className?: string };
const s = (n = 15) => ({ width: n, height: n, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const });

export const IconSearch = ({ size }: P) => (<svg {...s(size)}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>);
export const IconChevron = ({ size, className }: P) => (<svg {...s(size ?? 13)} className={className}><path d="m6 9 6 6 6-6" /></svg>);
export const IconPlus = ({ size }: P) => (<svg {...s(size)}><path d="M12 5v14M5 12h14" /></svg>);
export const IconEdit = ({ size }: P) => (<svg {...s(size ?? 13)}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>);
export const IconClose = ({ size }: P) => (<svg {...s(size ?? 13)}><path d="M18 6 6 18M6 6l12 12" /></svg>);
export const IconMinimise = ({ size }: P) => (<svg {...s(size ?? 12)}><path d="M5 12h14" /></svg>);
export const IconMaximise = ({ size }: P) => (<svg {...s(size ?? 11)}><rect x="4" y="4" width="16" height="16" rx="2" /></svg>);
export const IconSettings = ({ size }: P) => (<svg {...s(size)}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0-1.2-2.9H1a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 2.6 7a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 7 2.6h.1A1.7 1.7 0 0 0 9 1V1a2 2 0 1 1 4 0v.1A1.7 1.7 0 0 0 15 2.6" /></svg>);
export const IconFolder = ({ size }: P) => (<svg {...s(size)}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></svg>);
export const IconRecord = ({ size }: P) => (<svg {...s(size)}><circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none" /></svg>);
export const IconSave = ({ size }: P) => (<svg {...s(size)}><path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" /><path d="M17 21v-8H7v8M7 3v5h8" /></svg>);
export const IconTrash = ({ size }: P) => (<svg {...s(size ?? 13)}><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></svg>);
export const IconPower = ({ size }: P) => (<svg {...s(size)}><path d="M12 3v9" /><path d="M6.6 6.6a9 9 0 1 0 10.8 0" /></svg>);
export const IconCopy = ({ size }: P) => (<svg {...s(size ?? 14)}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></svg>);
export const IconPaste = ({ size }: P) => (<svg {...s(size ?? 14)}><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><rect x="8" y="2" width="8" height="4" rx="1" /></svg>);
export const IconTerminal = ({ size }: P) => (<svg {...s(size)}><path d="m5 8 4 4-4 4M12 16h7" /></svg>);
export const IconClock = ({ size }: P) => (<svg {...s(size ?? 14)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></svg>);
export const IconLayers = ({ size }: P) => (<svg {...s(size)}><path d="m12 3 9 5-9 5-9-5Z" /><path d="m3 13 9 5 9-5" /></svg>);
export const IconRefresh = ({ size }: P) => (<svg {...s(size)}><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" /><path d="M3 21v-5h5" /></svg>);
export const IconBookmark = ({ size }: P) => (<svg {...s(size)}><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2Z" /></svg>);
export const IconSplitRight = ({ size }: P) => (<svg {...s(size)}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 4v16" /></svg>);
export const IconSplitDown = ({ size }: P) => (<svg {...s(size)}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 12h18" /></svg>);
export const IconDetach = ({ size }: P) => (<svg {...s(size)}><rect x="3" y="8" width="13" height="13" rx="2" /><path d="M10 3h11v11" /><path d="m21 3-8 8" /></svg>);
export const IconGrip = ({ size }: P) => (<svg {...s(size ?? 12)}><circle cx="9" cy="6" r="1" fill="currentColor" /><circle cx="15" cy="6" r="1" fill="currentColor" /><circle cx="9" cy="12" r="1" fill="currentColor" /><circle cx="15" cy="12" r="1" fill="currentColor" /><circle cx="9" cy="18" r="1" fill="currentColor" /><circle cx="15" cy="18" r="1" fill="currentColor" /></svg>);
export const IconUnplugged = ({ size }: P) => (<svg {...s(size)}><path d="m19 5 3-3" /><path d="m2 22 3-3" /><path d="M6.3 20.3a2.4 2.4 0 0 0 3.4 0L12 18l-6-6-2.3 2.3a2.4 2.4 0 0 0 0 3.4Z" /><path d="M7.5 13.5 10 11" /><path d="M10.5 16.5 13 14" /><path d="m12 6 6 6 2.3-2.3a2.4 2.4 0 0 0 0-3.4l-2.6-2.6a2.4 2.4 0 0 0-3.4 0Z" /></svg>);
export const IconBolt = ({ size }: P) => (<svg {...s(size)}><path d="M13 2 4 14h7l-1 8 9-12h-7Z" /></svg>);

/** The app mark, matching the window icon. */
export const IconTram = ({ size = 16 }: P) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
    <defs>
      <linearGradient id="tw-g" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#6C8CFF" />
        <stop offset="1" stopColor="#A678FF" />
      </linearGradient>
    </defs>
    <rect width="24" height="24" rx="5.4" fill="url(#tw-g)" />
    <path d="M12 6.4 18.2 2.6" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
    <circle cx="18.6" cy="2.4" r="1.25" fill="#fff" />
    <rect x="5.3" y="5" width="13.4" height="14.2" rx="3.4" fill="#fff" />
    <rect x="7.1" y="7.1" width="9.8" height="5.2" rx="1.5" fill="#0d0d13" />
    <circle cx="8.9" cy="14.9" r="1.25" fill="#0d0d13" />
    <circle cx="15.1" cy="14.9" r="1.25" fill="#0d0d13" />
    <rect x="6.6" y="17.1" width="10.8" height="1.6" rx="0.8" fill="#0d0d13" />
  </svg>
);
