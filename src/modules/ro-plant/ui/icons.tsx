const P: Record<string, string> = {
  orbit: 'M12 5c5.5 0 10 3.1 10 7s-4.5 7-10 7S2 15.9 2 12s4.5-7 10-7Zm0 4.500a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
  walk: 'M13 3.500a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3ZM9 21l2-6-2-2 1-5 3 1 2 3h3M11 15l3 2v4M10 8l-3 2v3',
  xray: 'M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M8 12h8M12 8v8',
  explode: 'M9 9h6v6H9zM12 2v4M12 18v4M2 12h4M18 12h4',
  flow: 'M3 8c3-3 6 3 9 0s6 3 9 0M3 15c3-3 6 3 9 0s6 3 9 0',
  label: 'M3 11V4a1 1 0 0 1 1-1h7l10 10-8 8L3 11Zm4.5-3.500h.01',
  home: 'M4 11 12 4l8 7M6 10v9h12v-9',
  target: 'M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  sheets: 'M5 3h10l4 4v14H5zM15 3v4h4M8 12h8M8 16h5',
  fx: 'M4 19c3 0 3-14 7-14M4 11h6M13 11l6 8M19 11l-6 8',
  help: 'M9 9a3 3 0 1 1 4.2 2.700c-.8.4-1.2 1-1.2 1.800M12 17h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z',
  play: 'M7 4.500v15l12-7.500z', pause: 'M8 5v14M16 5v14', prev: 'M18 5v14L8 12zM6 5v14', next: 'M6 5v14l10-7zM18 5v14',
  close: 'M6 6l12 12M18 6 6 18', panel: 'M3 5h18v14H3zM9 5v14', panelR: 'M3 5h18v14H3zM15 5v14', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Zm12-10a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7', warn: 'M12 4 2.5 20h19zM12 10v4M12 17h.01',
};
export function Icon({ n, size = 18 }: { n: keyof typeof P | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={n === 'play' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={P[n]} />
    </svg>
  );
}
