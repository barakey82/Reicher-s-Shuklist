const PATHS = {
  showroom: 'M3 20V9l9-5 9 5v11M7 20v-7h10v7M7 16.500h10',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  camera: 'M4 8h3.500L9 5.500h6L16.5 8H20v11H4zM12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  gallery: 'M4 5h16v14H4zM4 16l4.5-5 4 4.5 2.5-2.500L20 17.500M15.5 9.500h.01',
  gear: 'M12 15.200a3.2 3.2 0 1 0 0-6.4 3.2 3.2 0 0 0 0 6.400zM12 2.500v3M12 18.500v3M2.5 12h3M18.5 12h3M5.3 5.300l2.1 2.100M16.6 16.600l2.1 2.100M18.7 5.300l-2.1 2.100M7.4 16.600l-2.1 2.1',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  play: 'M7 4.500l12 7.5-12 7.500z',
  replay: 'M4.5 12a7.5 7.5 0 1 0 2.5-5.600M7 2.500v4h4',
  sound: 'M4 9.500v5h3.500L12 18.500v-13L7.5 9.500zM15.5 9a4 4 0 0 1 0 6M18 6.500a7.5 7.5 0 0 1 0 11',
  mute: 'M4 9.500v5h3.500L12 18.500v-13L7.5 9.500zM16 9.500l5 5M21 9.500l-5 5',
  trash: 'M5 7h14M10 7V4.500h4V7M7 7l1 13h8l1-13M10.5 11v5.500M13.5 11v5.5',
  pencil: 'M4 20l1-4.500L16 4.500l3.5 3.500L8.5 19zM13.5 7l3.5 3.5',
  search: 'M11 17.500a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13zM16 16l4.5 4.5',
  skip: 'M5 5l9 7-9 7zM18 5v14',
  flag: 'M5 21V4M5 5h14l-3 4 3 4H5M10 5v8',
  room: 'M4 20V10a8 8 0 0 1 16 0v10M8 20v-9a4 4 0 0 1 8 0v9M2.5 20h19',
  cube: 'M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9',
  turn: 'M20 12a8 8 0 1 1-2.500-5.800M20 3v5h-5',
  bolt: 'M13 2.500L5 13.500h6l-1 8 8-11h-6z',
  check: 'M4.5 12.500l5 5L19.5 7',
} as const;

export function Icon({ name, size = 24 }: { name: keyof typeof PATHS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={name === 'play' || name === 'bolt' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={PATHS[name]} />
    </svg>
  );
}
