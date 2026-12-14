// Colors from the old game (func/globals.py): empire colors by name, and the colors of damage text.

export const NAMED_COLORS: Record<string, string> = {
  yellow: '#ebe80c', orange: '#fe5c00', green: '#3ef84f', cyan: '#00c2e1', red: '#ee1414', pink: '#fd9cb0', white: '#fdf5f7',
  ltpurple: '#ee90fa', blue: '#39a5f2', brown: '#b46531', blood: '#990000', dkgrey: '#3c3c3c', black: '#0a0a0a', dkyellow: '#999900',
  dkgreen: '#009900', dkpurple: '#6e047a',
};

/** What a hit met first: shields (green), armor (blue) or the bare hull (red). */
export const LAYER_COLORS = { shield: '#00ff66', armor: '#2a8bff', hull: '#ff3030' } as const;

export function empireColor(name: string): string {
  return NAMED_COLORS[name] ?? '#ffffff';
}

/** The sprites are made per empire number, 0 (neutral) to 8. */
export function spriteIndex(empireId: string): number {
  const n = Number.parseInt(empireId, 10);
  return Number.isFinite(n) && n >= 0 && n <= 8 ? n : 0;
}
