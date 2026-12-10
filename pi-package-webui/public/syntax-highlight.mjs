export const MAX_SYNTAX_HIGHLIGHT_CHARACTERS = 50_000;
export const MAX_SYNTAX_HIGHLIGHT_LINES = 2_000;

const TOKEN_TYPES = new Set([
  "plain",
  "comment",
  "keyword",
  "function",
  "variable",
  "string",
  "number",
  "type",
  "operator",
  "punctuation",
]);

const words = (value) => new Set(String(value || "").trim().split(/\s+/).filter(Boolean));
const lowerWords = (value) => new Set([...words(value)].map((word) => word.toLowerCase()));

const COMMON_JS_KEYWORDS = words(`
  as async await break case catch class const continue debugger default delete do else export extends
  false finally for from function get if import in instanceof let new null of return set static super
  switch this throw true try typeof undefined var void while with yield
`);
const TYPESCRIPT_KEYWORDS = new Set([...COMMON_JS_KEYWORDS, ...words(`
  abstract any asserts bigint boolean declare enum implements infer interface is keyof module namespace
  never number object override private protected public readonly require satisfies string symbol type
  unique unknown using
`)]);
const C_LIKE_KEYWORDS = words(`
  alignas alignof asm auto break case catch class const constexpr continue default delete do else enum
  explicit export extern false final for friend goto if inline mutable namespace new noexcept nullptr
  operator override private protected public register reinterpret_cast return sizeof static struct switch
  template this throw true try typedef typename union using virtual volatile while
`);
const C_LIKE_TYPES = words(`
  bool byte char char16_t char32_t double float int int16_t int32_t int64_t int8_t long ptrdiff_t
  short signed size_t ssize_t string uint uint16_t uint32_t uint64_t uint8_t ulong unsigned void wchar_t
`);

const PROFILES = {
  python: {
    keywords: words(`
      False None True and as assert async await break case class continue def del elif else except finally
      for from global if import in is lambda match nonlocal not or pass raise return try while with yield
    `),
    types: words("bool bytes complex dict float frozenset int list memoryview object range set slice str tuple type"),
    lineComments: ["#"],
    quotes: ["\"", "'"],
    tripleQuotes: true,
  },
  javascript: {
    keywords: COMMON_JS_KEYWORDS,
    types: words("Array ArrayBuffer BigInt Boolean Date Error Function Map Number Object Promise RegExp Set String Symbol Uint8Array WeakMap WeakSet"),
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'", "`"],
    multilineQuotes: new Set(["`"]),
    dollarVariables: true,
  },
  typescript: {
    keywords: TYPESCRIPT_KEYWORDS,
    types: words("Array ArrayBuffer BigInt Boolean Date Error Function Map Number Object Promise Record RegExp Set String Symbol Uint8Array WeakMap WeakSet any bigint boolean never number object string symbol unknown"),
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'", "`"],
    multilineQuotes: new Set(["`"]),
    dollarVariables: true,
  },
  bash: {
    keywords: words("break case continue coproc do done elif else esac fi for function if in select then time until while"),
    lineComments: ["#"],
    boundaryComments: new Set(["#"]),
    quotes: ["\"", "'", "`"],
    multilineQuotes: new Set(["\"", "'", "`"]),
    dollarVariables: true,
  },
  powershell: {
    keywords: lowerWords(`
      begin break catch class continue data define do dynamicparam else elseif end enum exit filter finally
      for foreach from function hidden if in inlineScript parallel param process return sequence switch
      throw trap try until using var while workflow
    `),
    types: lowerWords("array bool byte char datetime decimal double float guid hashtable int int16 int32 int64 long object psobject scriptblock string switch timespan type uint uint16 uint32 uint64 xml"),
    lineComments: ["#"],
    blockComments: [["<#", "#>"]],
    quotes: ["\"", "'", "`"],
    multilineQuotes: new Set(["\"", "'", "`"]),
    dollarVariables: true,
    dashVariables: true,
    caseInsensitive: true,
  },
  cmd: {
    keywords: lowerWords("assoc break call cd chdir cls color copy date del dir echo else endlocal erase exit for ftype goto if md mkdir move path pause popd prompt pushd rd rem ren rename rmdir set setlocal shift start time title type ver verify vol"),
    quotes: ["\""],
    cmdVariables: true,
    caseInsensitive: true,
    cmdComments: true,
  },
  json: {
    keywords: words("false null true"),
    quotes: ["\""],
    quotedKeys: true,
    keySeparators: new Set([":"]),
  },
  jsonc: {
    keywords: words("false null true"),
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    quotes: ["\""],
    quotedKeys: true,
    keySeparators: new Set([":"]),
  },
  ini: {
    keywords: lowerWords("false no null off on true yes"),
    lineComments: [";", "#"],
    boundaryComments: new Set([";", "#"]),
    quotes: ["\"", "'"],
    keySeparators: new Set(["=", ":"]),
    sections: true,
    hyphenIdentifiers: true,
    caseInsensitive: true,
  },
  toml: {
    keywords: lowerWords("false inf nan true"),
    lineComments: ["#"],
    quotes: ["\"", "'"],
    tripleQuotes: true,
    keySeparators: new Set(["="]),
    sections: true,
    hyphenIdentifiers: true,
    caseInsensitive: true,
  },
  yaml: {
    keywords: lowerWords("false no null off on true yes"),
    lineComments: ["#"],
    boundaryComments: new Set(["#"]),
    quotes: ["\"", "'"],
    keySeparators: new Set([":"]),
    hyphenIdentifiers: true,
    caseInsensitive: true,
  },
  diff: { custom: "diff" },
  sql: {
    keywords: lowerWords(`
      add all alter and any as asc between by case check column constraint create cross database default
      delete desc distinct drop else end except exists foreign from full grant group having in index inner
      insert intersect into is join left like limit not null offset on or order outer primary references
      return returning revoke right select set table then union unique update using values view when where with
    `),
    types: lowerWords("bigint binary bit blob boolean char date datetime decimal double float int integer json numeric real text time timestamp uuid varchar"),
    lineComments: ["--"],
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'", "`"],
    caseInsensitive: true,
  },
  css: {
    keywords: lowerWords("important inherit initial revert unset auto none block flex grid inline relative absolute fixed sticky transparent currentcolor"),
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'"],
    keySeparators: new Set([":"]),
    hyphenIdentifiers: true,
    caseInsensitive: true,
  },
  html: { custom: "markup" },
  xml: { custom: "markup" },
  dockerfile: {
    keywords: lowerWords("add arg cmd copy entrypoint env expose from healthcheck label maintainer onbuild run shell stopsignal user volume workdir"),
    lineComments: ["#"],
    boundaryComments: new Set(["#"]),
    quotes: ["\"", "'", "`"],
    multilineQuotes: new Set(["\"", "'", "`"]),
    dollarVariables: true,
    lineLeadingKeywords: true,
    caseInsensitive: true,
  },
  c: {
    keywords: C_LIKE_KEYWORDS,
    types: C_LIKE_TYPES,
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'"],
  },
  cpp: {
    keywords: C_LIKE_KEYWORDS,
    types: C_LIKE_TYPES,
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'"],
  },
  java: {
    keywords: words("abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new null package private protected public return short static strictfp super switch synchronized this throw throws transient true try void volatile while false"),
    types: words("BigDecimal BigInteger Boolean Byte Character Class Double Exception Float Integer Long Object Optional Short String StringBuilder Throwable Void"),
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'"],
  },
  go: {
    keywords: words("break case chan const continue default defer else fallthrough false for func go goto if import interface map nil package range return select struct switch true type var"),
    types: words("bool byte complex128 complex64 error float32 float64 int int16 int32 int64 int8 rune string uint uint16 uint32 uint64 uint8 uintptr"),
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'", "`"],
    multilineQuotes: new Set(["`"]),
  },
  rust: {
    keywords: words("Self as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type unsafe use where while"),
    types: words("bool char f32 f64 i128 i16 i32 i64 i8 isize str u128 u16 u32 u64 u8 usize String Vec Option Result"),
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'"],
  },
  csharp: {
    keywords: words("abstract as async await base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while yield"),
    types: words("Boolean Byte Char DateTime Decimal Double Guid Int16 Int32 Int64 Object SByte Single String UInt16 UInt32 UInt64 bool byte char decimal double float int long object sbyte short string uint ulong ushort void"),
    lineComments: ["//"],
    blockComments: [["/*", "*/"]],
    quotes: ["\"", "'"],
    dollarVariables: true,
  },
};

export const SYNTAX_LANGUAGE_ALIASES = Object.freeze({
  python: "python", py: "python",
  javascript: "javascript", js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript", node: "javascript",
  typescript: "typescript", ts: "typescript", tsx: "typescript",
  bash: "bash", sh: "bash", shell: "bash", zsh: "bash",
  powershell: "powershell", pwsh: "powershell", ps1: "powershell",
  cmd: "cmd", bat: "cmd", batch: "cmd", dos: "cmd",
  json: "json", jsonc: "jsonc",
  ini: "ini", cfg: "ini", conf: "ini", properties: "ini",
  toml: "toml",
  yaml: "yaml", yml: "yaml",
  diff: "diff", patch: "diff",
  sql: "sql",
  css: "css",
  html: "html", htm: "html",
  xml: "xml", svg: "xml",
  dockerfile: "dockerfile", docker: "dockerfile",
  c: "c", h: "c",
  cpp: "cpp", "c++": "cpp", cc: "cpp", cxx: "cpp", hpp: "cpp", hxx: "cpp",
  java: "java",
  go: "go", golang: "go",
  rust: "rust", rs: "rust",
  csharp: "csharp", cs: "csharp", "c#": "csharp", dotnet: "csharp",
});

const CC_ALPHA = 1;
const CC_DIGIT = 2;
const CC_IDENT_START = 4;
const CC_SPACE = 8;
const CC_OP = 16;
const CC_PUNCT = 32;
const CC_HEX = 64;

const CHAR_CLASS = new Uint8Array(128);
for (let c = 65; c <= 90; c += 1) CHAR_CLASS[c] |= CC_ALPHA | CC_IDENT_START;
for (let c = 97; c <= 122; c += 1) CHAR_CLASS[c] |= CC_ALPHA | CC_IDENT_START;
CHAR_CLASS[95] |= CC_IDENT_START | CC_HEX; // _
for (let c = 48; c <= 57; c += 1) CHAR_CLASS[c] |= CC_DIGIT | CC_HEX;
for (let c = 65; c <= 70; c += 1) CHAR_CLASS[c] |= CC_HEX;
for (let c = 97; c <= 102; c += 1) CHAR_CLASS[c] |= CC_HEX;
for (const ch of [" ", "\t", "\r", "\n"]) CHAR_CLASS[ch.charCodeAt(0)] |= CC_SPACE;
for (const ch of "+-*/%=!<>|&^~?\\") CHAR_CLASS[ch.charCodeAt(0)] |= CC_OP;
for (const ch of "(){}[],:;.@") CHAR_CLASS[ch.charCodeAt(0)] |= CC_PUNCT;

const DOLLAR_SPECIAL = new Uint8Array(128);
for (const ch of "0123456789?*@#$!-") DOLLAR_SPECIAL[ch.charCodeAt(0)] = 1;

// Precompute fast charCode dispatch tables per language profile once at module load.
for (const profile of Object.values(PROFILES)) {
  if (profile.custom) continue;
  const quoteCodes = new Uint8Array(128);
  for (const q of profile.quotes || []) {
    const code = q.charCodeAt(0);
    if (code < 128) quoteCodes[code] = 1;
  }
  profile._quoteCodes = quoteCodes;

  const commentLeadCodes = new Uint8Array(128);
  for (const [open] of profile.blockComments || []) {
    const code = open.charCodeAt(0);
    if (code < 128) commentLeadCodes[code] = 1;
  }
  for (const prefix of profile.lineComments || []) {
    const code = prefix.charCodeAt(0);
    if (code < 128) commentLeadCodes[code] = 1;
  }
  if (profile.cmdComments) {
    commentLeadCodes[58] = 1; // :
    commentLeadCodes[82] = 1; // R
    commentLeadCodes[114] = 1; // r
  }
  profile._commentLeadCodes = commentLeadCodes;

  const keySepCodes = new Uint8Array(128);
  for (const sep of profile.keySeparators || []) {
    const code = sep.charCodeAt(0);
    if (code < 128) keySepCodes[code] = 1;
  }
  profile._keySepCodes = keySepCodes;
  profile._hasKeySeparators = Boolean(profile.keySeparators?.size);

  // Characters that can start any non-plain token in tokenizeGeneric.
  const specialCodes = new Uint8Array(128);
  for (let c = 0; c < 128; c += 1) {
    if (
      commentLeadCodes[c]
      || quoteCodes[c]
      || (CHAR_CLASS[c] & (CC_DIGIT | CC_IDENT_START | CC_OP | CC_PUNCT))
    ) {
      specialCodes[c] = 1;
    }
  }
  if (profile.sections) specialCodes[91] = 1; // [
  if (profile.dollarVariables) specialCodes[36] = 1; // $
  if (profile.cmdVariables) { specialCodes[37] = 1; specialCodes[33] = 1; } // % !
  if (profile.dashVariables) specialCodes[45] = 1; // -
  profile._specialCodes = specialCodes;
}

export const SUPPORTED_SYNTAX_LANGUAGES = Object.freeze(Object.keys(PROFILES));

export function normalizeSyntaxLanguage(language) {
  const alias = String(language || "").trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SYNTAX_LANGUAGE_ALIASES, alias) ? SYNTAX_LANGUAGE_ALIASES[alias] : "";
}

function pushToken(tokens, type, text) {
  if (!text) return;
  const safeType = TOKEN_TYPES.has(type) ? type : "plain";
  const previous = tokens[tokens.length - 1];
  if (previous?.type === safeType) previous.text += text;
  else tokens.push({ type: safeType, text });
}

function pushKnownToken(tokens, type, text) {
  if (!text) return;
  const previous = tokens[tokens.length - 1];
  if (previous?.type === type) previous.text += text;
  else tokens.push({ type, text });
}

function plainTokens(source) {
  return source ? [{ type: "plain", text: source }] : [];
}

function exceedsHighlightBounds(source) {
  if (source.length > MAX_SYNTAX_HIGHLIGHT_CHARACTERS) return true;
  let lines = 1;
  let pos = source.indexOf("\n");
  while (pos !== -1) {
    if (++lines > MAX_SYNTAX_HIGHLIGHT_LINES) return true;
    pos = source.indexOf("\n", pos + 1);
  }
  return false;
}

function isAsciiLetterCode(code) {
  return code < 128 && (CHAR_CLASS[code] & CC_ALPHA) !== 0;
}

function isDigitCode(code) {
  return code < 128 && (CHAR_CLASS[code] & CC_DIGIT) !== 0;
}

function isIdentifierStartCode(code) {
  return code < 128 && (CHAR_CLASS[code] & CC_IDENT_START) !== 0;
}

function isIdentifierPartCode(code, hyphen) {
  return (code < 128 && (CHAR_CLASS[code] & (CC_IDENT_START | CC_DIGIT)) !== 0) || (hyphen && code === 45);
}

function isWhitespaceCode(code) {
  return code < 128 && (CHAR_CLASS[code] & CC_SPACE) !== 0;
}

function nextNonWhitespace(source, start) {
  let index = start;
  const len = source.length;
  while (index < len && isWhitespaceCode(source.charCodeAt(index))) index += 1;
  return index;
}

function linePrefixIsWhitespace(source, index) {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const code = source.charCodeAt(cursor);
    if (code === 10) return true;
    if (code !== 32 && code !== 9 && code !== 13) return false;
  }
  return true;
}

function consumeQuoted(source, start, quote, profile) {
  const quoteCode = quote.charCodeAt(0);
  const triple = Boolean(
    profile.tripleQuotes
    && (quoteCode === 34 || quoteCode === 39)
    && source.charCodeAt(start + 1) === quoteCode
    && source.charCodeAt(start + 2) === quoteCode
  );
  const multiline = triple || Boolean(profile.multilineQuotes?.has(quote));
  const len = source.length;
  let index = start + (triple ? 3 : 1);
  while (index < len) {
    const code = source.charCodeAt(index);
    if (code === 92) { // \
      index = index + 2 <= len ? index + 2 : len;
      continue;
    }
    if (code === quoteCode) {
      if (!triple) return index + 1;
      if (source.charCodeAt(index + 1) === quoteCode && source.charCodeAt(index + 2) === quoteCode) return index + 3;
    }
    if (!multiline && code === 10) return index;
    index += 1;
  }
  return len;
}

function consumeNumber(source, start) {
  const len = source.length;
  let index = start;
  if (source.charCodeAt(index) === 48 && index + 1 < len) { // '0'
    const nextCode = source.charCodeAt(index + 1);
    if (nextCode === 98 || nextCode === 66 || nextCode === 111 || nextCode === 79 || nextCode === 120 || nextCode === 88) {
      index += 2;
      while (index < len) {
        const c = source.charCodeAt(index);
        if (c < 128 && (CHAR_CLASS[c] & CC_HEX) !== 0) index += 1;
        else break;
      }
      return index;
    }
  }
  while (index < len) {
    const c = source.charCodeAt(index);
    if ((c >= 48 && c <= 57) || c === 95) index += 1;
    else break;
  }
  if (index < len && source.charCodeAt(index) === 46 && index + 1 < len && isDigitCode(source.charCodeAt(index + 1))) {
    index += 1;
    while (index < len) {
      const c = source.charCodeAt(index);
      if ((c >= 48 && c <= 57) || c === 95) index += 1;
      else break;
    }
  }
  if (index < len) {
    const e = source.charCodeAt(index);
    if (e === 101 || e === 69) { // e / E
      const exponentStart = index;
      index += 1;
      if (index < len) {
        const sign = source.charCodeAt(index);
        if (sign === 43 || sign === 45) index += 1;
      }
      const digitsStart = index;
      while (index < len) {
        const c = source.charCodeAt(index);
        if ((c >= 48 && c <= 57) || c === 95) index += 1;
        else break;
      }
      if (index === digitsStart) index = exponentStart;
    }
  }
  return index;
}

function consumeDollarVariable(source, start) {
  const len = source.length;
  if (start + 1 < len && source.charCodeAt(start + 1) === 123) { // '{'
    const end = source.indexOf("}", start + 2);
    if (end !== -1) return end + 1;
  }
  let index = start + 1;
  if (index < len) {
    const c = source.charCodeAt(index);
    if (c < 128 && DOLLAR_SPECIAL[c] === 1) return index + 1;
  }
  while (index < len) {
    const c = source.charCodeAt(index);
    if (isIdentifierPartCode(c, false) || c === 58) index += 1;
    else break;
  }
  return Math.max(start + 1, index);
}

function consumeCmdVariable(source, start) {
  const delimiter = source[start];
  const nextCode = start + 1 < source.length ? source.charCodeAt(start + 1) : 0;
  if (delimiter === "%" && (isDigitCode(nextCode) || nextCode === 42 || nextCode === 126)) return Math.min(source.length, start + 2);
  const lineEnd = source.indexOf("\n", start + 1);
  const end = source.indexOf(delimiter, start + 1);
  if (end !== -1 && (lineEnd === -1 || end < lineEnd)) return end + 1;
  return start + 1;
}

function commentEnd(source, start, profile) {
  const blockComments = profile.blockComments;
  if (blockComments) {
    for (let i = 0; i < blockComments.length; i += 1) {
      const [open, close] = blockComments[i];
      if (!source.startsWith(open, start)) continue;
      const end = source.indexOf(close, start + open.length);
      return end === -1 ? source.length : end + close.length;
    }
  }
  const lineComments = profile.lineComments;
  if (lineComments) {
    for (let i = 0; i < lineComments.length; i += 1) {
      const prefix = lineComments[i];
      if (!source.startsWith(prefix, start)) continue;
      if (profile.boundaryComments?.has(prefix) && start > 0 && !isWhitespaceCode(source.charCodeAt(start - 1))) continue;
      const end = source.indexOf("\n", start + prefix.length);
      return end === -1 ? source.length : end;
    }
  }
  if (profile.cmdComments) {
    const c0 = source.charCodeAt(start);
    const isColon = c0 === 58 && source.charCodeAt(start + 1) === 58;
    let commentCandidate = isColon;
    if (!commentCandidate && (c0 === 114 || c0 === 82)) {
      const rest = source.slice(start, start + 4).toLowerCase();
      commentCandidate = rest.startsWith("rem") && (rest.length === 3 || isWhitespaceCode(rest.charCodeAt(3)));
    }
    if (commentCandidate && linePrefixIsWhitespace(source, start)) {
      const end = source.indexOf("\n", start + 2);
      return end === -1 ? source.length : end;
    }
  }
  return -1;
}

function sectionEnd(source, start, profile) {
  if (!profile.sections || source.charCodeAt(start) !== 91 || !linePrefixIsWhitespace(source, start)) return null;
  const doubled = source.charCodeAt(start + 1) === 91;
  const close = doubled ? "]]" : "]";
  const contentStart = start + (doubled ? 2 : 1);
  const end = source.indexOf(close, contentStart);
  const newline = source.indexOf("\n", contentStart);
  if (end === -1 || (newline !== -1 && newline < end)) return null;
  return { open: doubled ? "[[" : "[", contentStart, contentEnd: end, close, end: end + close.length };
}

function classifyIdentifier(source, start, end, profile) {
  const original = source.slice(start, end);
  const comparable = profile.caseInsensitive ? original.toLowerCase() : original;
  if (profile.types?.has(comparable)) return "type";
  if (profile.keywords?.has(comparable)) return "keyword";
  if (profile.lineLeadingKeywords && linePrefixIsWhitespace(source, start)) return "keyword";
  const next = nextNonWhitespace(source, end);
  if (next < source.length) {
    const nextCode = source.charCodeAt(next);
    if (profile._hasKeySeparators && nextCode < 128 && profile._keySepCodes[nextCode] === 1) return "variable";
    if (nextCode === 40) return "function"; // '('
  }
  return "plain";
}

function tokenizeGeneric(source, profile) {
  const tokens = [];
  const len = source.length;
  const commentLeadCodes = profile._commentLeadCodes;
  const quoteCodes = profile._quoteCodes;
  const keySepCodes = profile._keySepCodes;
  const specialCodes = profile._specialCodes;
  const hyphenIdentifiers = Boolean(profile.hyphenIdentifiers);
  let index = 0;

  while (index < len) {
    const code = source.charCodeAt(index);

    // Fast-path plain runs (spaces, newlines, non-ASCII, non-special chars).
    if (code >= 128 || specialCodes[code] === 0) {
      let end = index + 1;
      while (end < len) {
        const nextCode = source.charCodeAt(end);
        if (nextCode < 128 && specialCodes[nextCode] === 1) break;
        end += 1;
      }
      pushKnownToken(tokens, "plain", source.slice(index, end));
      index = end;
      continue;
    }

    if (commentLeadCodes[code] === 1) {
      const commentStop = commentEnd(source, index, profile);
      if (commentStop !== -1) {
        pushKnownToken(tokens, "comment", source.slice(index, commentStop));
        index = commentStop;
        continue;
      }
    }

    if (code === 91 && profile.sections) {
      const section = sectionEnd(source, index, profile);
      if (section) {
        pushKnownToken(tokens, "punctuation", section.open);
        pushKnownToken(tokens, "type", source.slice(section.contentStart, section.contentEnd));
        pushKnownToken(tokens, "punctuation", section.close);
        index = section.end;
        continue;
      }
    }

    if (quoteCodes[code] === 1) {
      const quoteChar = source[index];
      const end = consumeQuoted(source, index, quoteChar, profile);
      let type = "string";
      if (profile.quotedKeys && profile._hasKeySeparators) {
        const next = nextNonWhitespace(source, end);
        if (next < len) {
          const nc = source.charCodeAt(next);
          if (nc < 128 && keySepCodes[nc] === 1) type = "variable";
        }
      }
      pushKnownToken(tokens, type, source.slice(index, end));
      index = end;
      continue;
    }

    if (code === 36 && profile.dollarVariables && index + 1 < len) {
      const end = consumeDollarVariable(source, index);
      pushKnownToken(tokens, "variable", source.slice(index, end));
      index = end;
      continue;
    }

    if ((code === 37 || code === 33) && profile.cmdVariables) {
      const end = consumeCmdVariable(source, index);
      if (end > index + 1) {
        pushKnownToken(tokens, "variable", source.slice(index, end));
        index = end;
        continue;
      }
    }

    if (code === 45 && profile.dashVariables && index + 1 < len && isAsciiLetterCode(source.charCodeAt(index + 1))) {
      const prevCode = index > 0 ? source.charCodeAt(index - 1) : 0;
      if (index === 0 || isWhitespaceCode(prevCode) || prevCode === 40 || prevCode === 44 || prevCode === 91) {
        let end = index + 2;
        while (end < len && isIdentifierPartCode(source.charCodeAt(end), true)) end += 1;
        pushKnownToken(tokens, "variable", source.slice(index, end));
        index = end;
        continue;
      }
    }

    const cls = CHAR_CLASS[code];
    if ((cls & CC_DIGIT) !== 0) {
      const end = consumeNumber(source, index);
      pushKnownToken(tokens, "number", source.slice(index, end));
      index = end;
      continue;
    }

    if ((cls & CC_IDENT_START) !== 0) {
      let end = index + 1;
      while (end < len && isIdentifierPartCode(source.charCodeAt(end), hyphenIdentifiers)) end += 1;
      pushKnownToken(tokens, classifyIdentifier(source, index, end, profile), source.slice(index, end));
      index = end;
      continue;
    }

    if ((cls & CC_OP) !== 0) {
      let end = index + 1;
      while (end < len) {
        const nc = source.charCodeAt(end);
        if (nc < 128 && (CHAR_CLASS[nc] & CC_OP) !== 0) end += 1;
        else break;
      }
      pushKnownToken(tokens, "operator", source.slice(index, end));
      index = end;
      continue;
    }

    if ((cls & CC_PUNCT) !== 0) {
      let end = index + 1;
      while (end < len) {
        const nc = source.charCodeAt(end);
        if (nc < 128 && (CHAR_CLASS[nc] & CC_PUNCT) !== 0 && commentLeadCodes[nc] === 0 && !(nc === 91 && profile.sections)) end += 1;
        else break;
      }
      pushKnownToken(tokens, "punctuation", source.slice(index, end));
      index = end;
      continue;
    }

    pushKnownToken(tokens, "plain", source[index]);
    index += 1;
  }

  return tokens;
}

function tokenizeDiff(source) {
  const tokens = [];
  const len = source.length;
  let index = 0;
  while (index < len) {
    const newline = source.indexOf("\n", index);
    const end = newline === -1 ? len : newline + 1;
    const c0 = source.charCodeAt(index);
    let type = "plain";
    if (
      (c0 === 64 && source.charCodeAt(index + 1) === 64)
      || (c0 === 100 && source.startsWith("diff ", index))
      || (c0 === 105 && source.startsWith("index ", index))
    ) {
      type = "keyword";
    } else if (
      (c0 === 43 && source.charCodeAt(index + 1) === 43 && source.charCodeAt(index + 2) === 43)
      || (c0 === 45 && source.charCodeAt(index + 1) === 45 && source.charCodeAt(index + 2) === 45)
    ) {
      type = "type";
    } else if (c0 === 43) {
      type = "string";
    } else if (c0 === 45) {
      type = "comment";
    }
    pushKnownToken(tokens, type, source.slice(index, end));
    index = end;
  }
  return tokens;
}

function markupNameEnd(source, start) {
  let index = start;
  const len = source.length;
  while (index < len) {
    const c = source.charCodeAt(index);
    if (isIdentifierPartCode(c, true) || c === 58 || c === 33) index += 1;
    else break;
  }
  return index;
}

function tokenizeMarkup(source) {
  const tokens = [];
  const len = source.length;
  let index = 0;
  while (index < len) {
    const c0 = source.charCodeAt(index);
    if (c0 !== 60) { // '<'
      const end = source.indexOf("<", index);
      pushKnownToken(tokens, "plain", source.slice(index, end === -1 ? len : end));
      index = end === -1 ? len : end;
      continue;
    }
    if (source.startsWith("<!--", index)) {
      const close = source.indexOf("-->", index + 4);
      const end = close === -1 ? len : close + 3;
      pushKnownToken(tokens, "comment", source.slice(index, end));
      index = end;
      continue;
    }
    if (source.startsWith("<![CDATA[", index)) {
      const close = source.indexOf("]]>", index + 9);
      const end = close === -1 ? len : close + 3;
      pushKnownToken(tokens, "string", source.slice(index, end));
      index = end;
      continue;
    }

    const openStart = index;
    index += 1;
    if (index < len) {
      const nc = source.charCodeAt(index);
      if (nc === 47 || nc === 63 || nc === 33) index += 1; // / ? !
    }
    pushKnownToken(tokens, "punctuation", source.slice(openStart, index));

    const wsStart = index;
    while (index < len && isWhitespaceCode(source.charCodeAt(index))) index += 1;
    if (index > wsStart) pushKnownToken(tokens, "plain", source.slice(wsStart, index));

    const nameEnd = markupNameEnd(source, index);
    if (nameEnd > index) {
      pushKnownToken(tokens, "type", source.slice(index, nameEnd));
      index = nameEnd;
    }

    while (index < len) {
      const c = source.charCodeAt(index);
      if ((c === 47 || c === 63) && source.charCodeAt(index + 1) === 62) { // /> or ?>
        pushKnownToken(tokens, "punctuation", source.slice(index, index + 2));
        index += 2;
        break;
      }
      if (c === 62) { // '>'
        pushKnownToken(tokens, "punctuation", ">");
        index += 1;
        break;
      }
      if (c === 34 || c === 39) { // " or '
        const end = consumeQuoted(source, index, source[index], { quotes: [source[index]] });
        pushKnownToken(tokens, "string", source.slice(index, end));
        index = end;
        continue;
      }
      if (c === 61) { // '='
        pushKnownToken(tokens, "operator", "=");
        index += 1;
        continue;
      }
      if (isIdentifierStartCode(c)) {
        const end = markupNameEnd(source, index);
        pushKnownToken(tokens, "variable", source.slice(index, end));
        index = end;
        continue;
      }
      if (isWhitespaceCode(c)) {
        let end = index + 1;
        while (end < len && isWhitespaceCode(source.charCodeAt(end))) end += 1;
        pushKnownToken(tokens, "plain", source.slice(index, end));
        index = end;
        continue;
      }
      pushKnownToken(tokens, "punctuation", source[index]);
      index += 1;
    }
  }
  return tokens;
}

export function tokenizeCode(code, language) {
  const source = String(code ?? "");
  if (!source) return [];
  const normalized = normalizeSyntaxLanguage(language);
  if (!normalized || exceedsHighlightBounds(source)) return plainTokens(source);
  const profile = PROFILES[normalized];
  if (profile.custom === "diff") return tokenizeDiff(source);
  if (profile.custom === "markup") return tokenizeMarkup(source);
  return tokenizeGeneric(source, profile);
}
