import type { ReactNode } from 'react';

const PATHS = {
  today: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" />
    </>
  ),
  talk: <path d="M4 10v4M8 6.5v11M12 3.5v17M16 6.5v11M20 10v4" />,
  words: (
    <>
      <rect x="6.5" y="3.5" width="14" height="13" rx="2.5" />
      <path d="M17.5 20.5h-11a3 3 0 0 1-3-3v-9M10.5 8.5h6M10.5 12h4" />
    </>
  ),
  sound: (
    <>
      <path d="M3.5 12c2.6-4.2 5.4-6.3 8.5-6.3s5.9 2.1 8.5 6.3c-2.6 4.2-5.4 6.3-8.5 6.3S6.1 16.2 3.5 12Z" />
      <path d="M3.5 12c3 .9 5.3-.8 8.5-.8s5.5 1.7 8.5.8M9 15.2c1.9.9 4.1.9 6 0" />
    </>
  ),
  scenes: (
    <>
      <path d="M4 5.5h10.5v7.2a3 3 0 0 1-3 3H8.3L4 19V5.5Z" />
      <path d="M17.5 9.5H20V21l-3.6-2.8H11" />
    </>
  ),
  bookmark: <path d="M7.5 4h9A1.5 1.5 0 0 1 18 5.5V20l-6-4-6 4V5.5A1.5 1.5 0 0 1 7.5 4Z" />,
  bubble: (
    <>
      <path d="M12 4c4.9 0 8.5 3.1 8.5 7.2s-3.6 7.2-8.5 7.2c-.9 0-1.8-.1-2.6-.3L5 20.5l.6-3.7c-1.3-1.4-2.1-3.3-2.1-5.6C3.5 7.1 7.1 4 12 4Z" />
      <path d="M8.5 11.2h.01M12 11.2h.01M15.5 11.2h.01" />
    </>
  ),
  group: (
    <>
      <circle cx="9" cy="8.5" r="3.5" />
      <path d="M3 19.5a6 6 0 0 1 12 0M15.5 5.4a3.5 3.5 0 0 1 0 6.2M17.5 14.2a6 6 0 0 1 3.5 5.3" />
    </>
  ),
  copy: (
    <>
      <rect x="8.5" y="8.5" width="11" height="11.5" rx="2.5" />
      <path d="M15.5 5.5a2 2 0 0 0-2-2h-7a2.5 2.5 0 0 0-2.5 2.5v7.5a2 2 0 0 0 2 2" />
    </>
  ),
  table: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />
    </>
  ),
  micOff: (
    <>
      <path d="M9 9.5V11a3 3 0 0 0 4.6 2.5M15 10.5V6a3 3 0 0 0-5.7-1.3" />
      <path d="M5.5 11.5a6.5 6.5 0 0 0 10.2 5.3M18.5 11.5c0 1-.2 2-.6 2.8M12 18v3M4 3.5l16 17" />
    </>
  ),
  phone: (
    <path d="M7.2 4h2.3l1.4 3.8-2 1.5a11.5 11.5 0 0 0 5.8 5.8l1.5-2 3.8 1.4v2.3A2.7 2.7 0 0 1 17.1 19.5 14.4 14.4 0 0 1 4.5 6.9 2.7 2.7 0 0 1 7.2 4Z" />
  ),
  phoneOff: (
    <path d="M3.4 13.2c4.9-4.4 12.3-4.4 17.2 0l-.2 2.6-3.5.9-1.5-1.6v-1.8a12.6 12.6 0 0 0-6.8 0v1.8l-1.5 1.6-3.5-.9-.2-2.6Z" />
  ),
  stop: <rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" />,
  skip: <path d="M6 6.5 14 12l-8 5.5v-11ZM17.5 6.5v11" />,
  play: <path d="M8 5.5 18.5 12 8 18.5v-13Z" />,
  playing: <path d="M7 9.5v5M11 6.5v11M15 8.5v7M19 10.5v3" />,
  slow: (
    <>
      <path d="M3 19h13.5a5.75 5.75 0 1 0-5.75-5.75 3.4 3.4 0 0 0 3.4 3.4 2.6 2.6 0 0 0 .3-5.2" />
      <path d="M3 19c3.4 0 4.6-2.2 4.6-5.2V9M7.6 9 6 6.5M7.6 9l1.6-2.5" />
    </>
  ),
  send: <path d="M5 12h13M12.5 6 18.5 12l-6 6" />,
  telegram: <path d="M20.5 4.5 3.5 11l5.4 2 2.1 6 3-3.7 4.3 3.2 2.2-14ZM8.9 13l7.4-5" />,
  keyboard: (
    <>
      <rect x="3" y="6" width="18" height="12" rx="2.5" />
      <path d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8.5 14h7" />
    </>
  ),
  close: <path d="m6.5 6.5 11 11M17.5 6.5l-11 11" />,
  down: <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />,
  right: <path d="m9.5 6.5 5.5 5.5-5.5 5.5" />,
  back: <path d="M19 12H5.5M11 6l-6 6 6 6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  history: (
    <>
      <path d="M4.5 9.2A8 8 0 1 1 4 12M4.2 5v4.2h4.2" />
      <path d="M12 8v4.2l3 1.8" />
    </>
  ),
  flame: (
    <path d="M12 3.5c.6 3.2 5.5 5 5.5 10a5.5 5.5 0 0 1-11 0c0-2 .9-3.3 2-4.5.3 1.3.9 2 1.7 2.4C10 8.5 10.5 5.7 12 3.5Z" />
  ),
  lock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9.5" rx="2.5" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  edit: <path d="M5 19h3.2L18.6 8.6a2.2 2.2 0 0 0-3.2-3.2L5 15.8V19ZM13.6 7.2l3.2 3.2" />,
  trash: <path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12.5h8.4L17 7" />,
  refresh: <path d="M19.5 9A8 8 0 1 0 20 12.5M19.8 4.5V9h-4.5" />,
  share: <path d="M12 14.5V4M8 7.5 12 3.5l4 4M5 12.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5.5" />,
  bulb: (
    <path d="M9.5 17.5h5M10.5 20.5h3M8.7 14.5a5.8 5.8 0 1 1 6.6 0c-.5.4-.8 1-.8 1.6h-5c0-.6-.3-1.2-.8-1.6Z" />
  ),
  logout: <path d="M10 4.5H6.5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M14.5 8l4 4-4 4M18 12H9.5" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof PATHS;

/** One stroke set for the whole app. Decorative: the control around it carries the label. */
export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {PATHS[name]}
    </svg>
  );
}
