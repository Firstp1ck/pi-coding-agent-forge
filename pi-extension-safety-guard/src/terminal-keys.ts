/** Terminal key decoding for the omp rows UI (no pi-tui import at load time). */

const MOD_SHIFT = 1;
const MOD_ALT = 2;
const MOD_CTRL = 4;
const MOD_SUPER = 8;
const LOCK_MASK = 64 + 128;

const FUNCTIONAL = {
  delete: -10,
  insert: -11,
  pageUp: -12,
  pageDown: -13,
  home: -14,
  end: -15,
} as const;

const ARROW = { up: -1, down: -2, right: -3, left: -4 } as const;

const LEGACY_SEQUENCE_KEY_IDS: Record<string, string> = {
  "\x1bOA": "up",
  "\x1bOB": "down",
  "\x1bOC": "right",
  "\x1bOD": "left",
  "\x1bOH": "home",
  "\x1bOF": "end",
  "\x1b[E": "clear",
  "\x1bOE": "clear",
  "\x1b[2~": "insert",
  "\x1b[[5~": "pageUp",
  "\x1b[[6~": "pageDown",
  "\x1b[a": "shift+up",
  "\x1b[b": "shift+down",
  "\x1b[c": "shift+right",
  "\x1b[d": "shift+left",
  "\x1bOa": "ctrl+up",
  "\x1bOb": "ctrl+down",
  "\x1bOc": "ctrl+right",
  "\x1bOd": "ctrl+left",
  "\x1b[5$": "shift+pageUp",
  "\x1b[6$": "shift+pageDown",
  "\x1b[5^": "ctrl+pageUp",
  "\x1b[6^": "ctrl+pageDown",
};

const RAW_KEYS: Record<string, string> = {
  "\r": "enter",
  "\n": "enter",
  "\x1b": "escape",
  "\x03": "ctrl+c",
  "\x13": "ctrl+s",
  "\x1b[A": "up",
  "\x1b[B": "down",
  "\x1b[C": "right",
  "\x1b[D": "left",
  "\x1b[5~": "pageUp",
  "\x1b[6~": "pageDown",
  "\x1b[H": "home",
  "\x1b[F": "end",
  "\x1b[3~": "delete",
  "\x1bOM": "enter",
  " ": "space",
};

function formatWithModifiers(keyName: string, modifier: number): string | undefined {
  const mods: string[] = [];
  const effective = modifier & ~LOCK_MASK;
  const supported = MOD_SHIFT | MOD_CTRL | MOD_ALT | MOD_SUPER;
  if ((effective & ~supported) !== 0) return undefined;
  if (effective & MOD_CTRL) mods.push("ctrl");
  if (effective & MOD_ALT) mods.push("alt");
  if (effective & MOD_SHIFT) mods.push("shift");
  if (effective & MOD_SUPER) mods.push("super");
  return mods.length > 0 ? `${mods.join("+")}+${keyName}` : keyName;
}

function codepointToKeyName(codepoint: number): string | undefined {
  if (codepoint === 27) return "escape";
  if (codepoint === 9) return "tab";
  if (codepoint === 13 || codepoint === 57414) return "enter";
  if (codepoint === 32) return "space";
  if (codepoint === 127) return "backspace";
  if (codepoint === FUNCTIONAL.delete) return "delete";
  if (codepoint === FUNCTIONAL.insert) return "insert";
  if (codepoint === FUNCTIONAL.home) return "home";
  if (codepoint === FUNCTIONAL.end) return "end";
  if (codepoint === FUNCTIONAL.pageUp) return "pageUp";
  if (codepoint === FUNCTIONAL.pageDown) return "pageDown";
  if (codepoint === ARROW.up) return "up";
  if (codepoint === ARROW.down) return "down";
  if (codepoint === ARROW.left) return "left";
  if (codepoint === ARROW.right) return "right";
  if (codepoint >= 97 && codepoint <= 122) return String.fromCharCode(codepoint);
  if (codepoint >= 48 && codepoint <= 57) return String.fromCharCode(codepoint);
  if (
    (codepoint >= 33 && codepoint <= 47) ||
    (codepoint >= 58 && codepoint <= 64) ||
    (codepoint >= 91 && codepoint <= 96) ||
    (codepoint >= 123 && codepoint <= 126)
  ) return String.fromCharCode(codepoint);
  return undefined;
}

function parseKittyCsiU(data: string): { codepoint: number; modifier: number } | undefined {
  const match = data.match(/^\x1b\[(\d+)(?::(\d*))?(?::(\d+))?(?:;(\d+))?(?::(\d+))?u$/);
  if (!match) return undefined;
  const codepoint = Number.parseInt(match[1], 10);
  const modValue = match[4] ? Number.parseInt(match[4], 10) : 1;
  return { codepoint, modifier: modValue - 1 };
}

function parseKittyArrow(data: string): { codepoint: number; modifier: number } | undefined {
  const match = data.match(/^\x1b\[1;(\d+)(?::(\d+))?([ABCD])$/);
  if (!match) return undefined;
  const arrowCodes: Record<string, number> = { A: ARROW.up, B: ARROW.down, C: ARROW.right, D: ARROW.left };
  return { codepoint: arrowCodes[match[3]]!, modifier: Number.parseInt(match[1], 10) - 1 };
}

function parseKittyFunctional(data: string): { codepoint: number; modifier: number } | undefined {
  const match = data.match(/^\x1b\[(\d+)(?:;(\d+))?(?::(\d+))?~$/);
  if (!match) return undefined;
  const keyNum = Number.parseInt(match[1], 10);
  const funcCodes: Record<number, number> = {
    2: FUNCTIONAL.insert,
    3: FUNCTIONAL.delete,
    5: FUNCTIONAL.pageUp,
    6: FUNCTIONAL.pageDown,
    7: FUNCTIONAL.home,
    8: FUNCTIONAL.end,
  };
  const codepoint = funcCodes[keyNum];
  if (codepoint === undefined) return undefined;
  const modValue = match[2] ? Number.parseInt(match[2], 10) : 1;
  return { codepoint, modifier: modValue - 1 };
}

function parseModifyOtherKeys(data: string): { codepoint: number; modifier: number } | undefined {
  const match = data.match(/^\x1b\[27;(\d+);(\d+)~$/);
  if (!match) return undefined;
  return { codepoint: Number.parseInt(match[2], 10), modifier: Number.parseInt(match[1], 10) - 1 };
}

function fromParsed(parsed: { codepoint: number; modifier: number }): string | undefined {
  const keyName = codepointToKeyName(parsed.codepoint);
  if (!keyName) return undefined;
  return formatWithModifiers(keyName, parsed.modifier);
}

/** Parse raw terminal bytes into a stable key id (`up`, `ctrl+s`, `j`, ...). */
export function decodeTerminalKey(data: string): string | undefined {
  const direct = RAW_KEYS[data];
  if (direct) return direct;

  const legacy = LEGACY_SEQUENCE_KEY_IDS[data];
  if (legacy) return legacy;

  for (const parser of [parseKittyCsiU, parseKittyArrow, parseKittyFunctional, parseModifyOtherKeys]) {
    const parsed = parser(data);
    if (parsed) {
      const id = fromParsed(parsed);
      if (id) return id;
    }
  }

  if (data === "\t") return "tab";
  if (data === "\x1b\r") return "alt+enter";
  if (data === "\x7f") return "backspace";
  if (data === "\x1b[Z") return "shift+tab";

  if (data.length === 1) {
    const code = data.charCodeAt(0);
    if (code >= 1 && code <= 26) return `ctrl+${String.fromCharCode(96 + code)}`;
    if (code >= 32 && code <= 126) return data;
  }

  if (data.length === 2 && data[0] === "\x1b") {
    const code = data.charCodeAt(1);
    if (code >= 97 && code <= 122) return `alt+${data[1]}`;
  }

  return undefined;
}
