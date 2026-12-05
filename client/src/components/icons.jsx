/** 内联 SVG 图标（无外部资源，离线可用） */
const base = (props) => ({
  width: 22, height: 22, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
  strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', ...props,
});

export const ShieldIcon = (p) => (
  <svg {...base(p)}><path d="M12 3l7 3v5c0 4.6-3 8.4-7 10-4-1.6-7-5.4-7-10V6l7-3z" /><path d="M9 12l2 2 4-4.5" /></svg>
);
export const PinIcon = (p) => (
  <svg {...base(p)}><path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>
);
export const BellIcon = (p) => (
  <svg {...base(p)}><path d="M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8" /><path d="M10.5 21a2 2 0 003 0" /></svg>
);
export const HandoverIcon = (p) => (
  <svg {...base(p)}><path d="M7 11V7a2 2 0 012-2h6a2 2 0 012 2v4" /><path d="M4 11h16v4a2 2 0 01-2 2h-2" /><path d="M4 11l-1.5 3M20 11l1.5 3" /><path d="M9 17v2a1 1 0 001 1h4a1 1 0 001-1v-2" /></svg>
);
export const SyncIcon = (p) => (
  <svg {...base(p)}><path d="M21 12a9 9 0 01-15.5 6.3L3 16" /><path d="M3 21v-5h5" /><path d="M3 12a9 9 0 0115.5-6.3L21 8" /><path d="M21 3v5h-5" /></svg>
);
export const CameraIcon = (p) => (
  <svg {...base(p)}><path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z" /><circle cx="12" cy="13" r="3.5" /></svg>
);
export const CloseIcon = (p) => (
  <svg {...base(p)}><path d="M6 6l12 12M18 6L6 18" /></svg>
);
export const CheckIcon = (p) => (
  <svg {...base(p)}><path d="M5 12.5l4.5 4.5L19 7" /></svg>
);
export const AlertIcon = (p) => (
  <svg {...base(p)}><path d="M12 3l9.5 17h-19L12 3z" /><path d="M12 10v4" /><circle cx="12" cy="17.2" r="0.6" fill="currentColor" /></svg>
);
export const ClockIcon = (p) => (
  <svg {...base(p)}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></svg>
);
export const LogoutIcon = (p) => (
  <svg {...base(p)}><path d="M15 4h4a1 1 0 011 1v14a1 1 0 01-1 1h-4" /><path d="M10 17l-5-5 5-5" /><path d="M5 12h12" /></svg>
);
export const RefreshIcon = (p) => (
  <svg {...base(p)}><path d="M20 11A8 8 0 006.3 5.3L4 7.5" /><path d="M4 4v3.5h3.5" /><path d="M4 13a8 8 0 0013.7 5.7L20 16.5" /><path d="M20 20v-3.5h-3.5" /></svg>
);
export const MapIcon = (p) => (
  <svg {...base(p)}><path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z" /><path d="M9 4v14M15 6v14" /></svg>
);
export const FileIcon = (p) => (
  <svg {...base(p)}><path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" /><path d="M14 3v5h5" /><path d="M9 13h6M9 17h4" /></svg>
);
export const PenIcon = (p) => (
  <svg {...base(p)}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4 12.5-12.5z" /></svg>
);
export const SignalOffIcon = (p) => (
  <svg {...base(p)}><path d="M2 2l20 20" /><path d="M8.5 16.5a5 5 0 017 0" /><path d="M5 13a10 10 0 014.5-3.2" /><path d="M19 13a10 10 0 00-3.2-2.4" /><path d="M2 9a15 15 0 014-2.6" /><path d="M22 9a15 15 0 00-5.6-3.3" /><circle cx="12" cy="20" r="1" fill="currentColor" /></svg>
);
export const WifiIcon = (p) => (
  <svg {...base(p)}><path d="M2 8.5a16 16 0 0120 0" /><path d="M5 12a11 11 0 0114 0" /><path d="M8.5 15.5a6 6 0 017 0" /><circle cx="12" cy="19" r="1" fill="currentColor" /></svg>
);
export const UserIcon = (p) => (
  <svg {...base(p)}><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4 3.6-6 8-6s8 2 8 6" /></svg>
);
export const ChevronRightIcon = (p) => (
  <svg {...base(p)}><path d="M9 6l6 6-6 6" /></svg>
);
export const MergeIcon = (p) => (
  <svg {...base(p)}><circle cx="6" cy="6" r="2.5" /><circle cx="6" cy="18" r="2.5" /><circle cx="18" cy="12" r="2.5" /><path d="M8.5 6H14a2 2 0 012 2v1.5M8.5 18H14a2 2 0 002-2v-1.5" /></svg>
);
export const EyeIcon = (p) => (
  <svg {...base(p)}><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" /></svg>
);
