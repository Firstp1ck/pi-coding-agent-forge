// Self-contained vectors also work when opened directly from the full-size link.
const palettes = [
  ['#ffb56b', '#ff7968'], ['#60e1d2', '#63a2ff'], ['#c4a1ff', '#ff85b3'],
  ['#83caff', '#a290ff'], ['#c9e478', '#52dbb3'], ['#ff9fa9', '#ffc176'],
];

const escape = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function lines(value, limit) {
  const rows = [];
  for (const word of value.split(/\s+/)) {
    if (!rows.length || rows.at(-1).length + word.length + 1 > limit) rows.push(word);
    else rows[rows.length - 1] += ' ' + word;
  }
  if (rows.length === 2) {
    const middle = value.length / 2;
    const split = [...value.matchAll(/ /g)].map(m => m.index)
      .sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0];
    return [value.slice(0, split), value.slice(split + 1)];
  }
  return rows;
}

function textBlock(value, x, y, width, size, limit, weight) {
  const rows = lines(value, limit);
  // Allow long command names without inserting breaks inside a token.
  const longest = Math.max(...rows.map(row => row.length));
  const font = Math.min(size, Math.floor(144 / rows.length), Math.floor(width / (longest * .58)));
  const top = y - (rows.length - 1) * font * .59;
  return `<g font-size="${font}" font-weight="${weight}">${rows.map((row, i) =>
    `<text x="${x}" y="${top + i * font * 1.18}">${escape(row)}</text>`).join('')}</g>`;
}

// The large diagram communicates the task at thumbnail size. The inset stamp
// distinguishes related tasks, e.g. finding a document and editing one.
function diagram(key) {
  switch (key) {
    case 'library': case 'memory':
      return `<path d="M15 31q66-18 125 10 59-28 125-10v151q-69-15-125 12-56-27-125-12Z" fill="#16263c"/>
        <path d="M140 41v153M40 68q35-8 74 8M40 96q35-8 74 8M40 124q35-8 65 6M167 76q34-14 72-8M167 104q34-14 72-8M167 132q34-14 62-9"/>
        <path d="M73 22h31v66L88 75 73 88Z" fill="url(#paint)" stroke="none"/>`;
    case 'search':
      return `<rect x="16" y="19" width="236" height="167" rx="17" fill="#15243c"/>
        <path d="M43 54h119M43 90h73M43 126h49M43 154h73" opacity=".7" stroke-width="8"/>
        <circle cx="173" cy="89" r="56" fill="#101b2a" stroke="url(#paint)" stroke-width="13"/>
        <path d="m212 130 44 43" stroke-width="17"/><path d="M148 89h50m-50 18h20" stroke-width="6"/>`;
    case 'pen':
      return `<path d="M36 10h162v187H36z" fill="#172740"/>
        <path d="M60 50h108M60 82h80M60 114h46M60 168h57" stroke-width="7"/>
        <path d="M125 138 231 16q10-10 21 0l12 12q8 8-1 18L156 166l-48 19Z" fill="url(#paint)"/>
        <path d="m128 137 27 25m56-121 29 28" stroke="#172740" stroke-width="7"/>`;
    case 'db':
      return `<path d="M40 47v111a99 34 0 0 0 198 0V47Z" fill="#14263f"/>
        <ellipse cx="139" cy="47" rx="99" ry="34" fill="url(#paint)"/>
        <path d="M40 101a99 34 0 0 0 198 0M66 95l15 5m-15 47 15 5" stroke-width="6"/>`;
    case 'publish': case 'layers':
      return `<g stroke-width="3.5">
        ${[68, 34, 0].map((offset, index) =>
          `<path transform="translate(0 ${offset})" d="M32 67 143 17 254 67v13l-111 51L32 80Z" fill="#15263e"/>
           <path transform="translate(0 ${offset})" d="M32 67 143 17 254 67 143 118Z" fill="${index === 2 ? 'url(#paint)' : '#24415b'}"/>`).join('')}
        <path d="M113 68h60m-30-16v32" stroke="#0b1524" stroke-width="9"/>
      </g>`;
    case 'flow': case 'git':
      return `<path d="M61 108h57q16 0 16-16V65q0-17 17-17h51M61 108h57q16 0 16 16v27q0 17 17 17h51" stroke-width="8"/>
        ${[[53,108],[221,48],[221,168]].map(([x,y], i) =>
          `<g transform="translate(${x} ${y})"><rect x="-37" y="-37" width="74" height="74" rx="19" stroke-width="3" fill="#16283e"/>
          ${i === 0 ? '<path d="M-10-17 16 0-10 17z" fill="url(#paint)"/>' : '<path d="m-15 0 10 11 20-23" stroke-width="8"/>'}</g>`).join('')}`;
    case 'ask':
      return `<path d="M99 79h134q18 0 18 18v58q0 18-18 18h-9v27l-39-27H99q-18 0-18-18V97q0-18 18-18z" fill="#172b45"/>
        <path d="M41 19h133q18 0 18 18v64q0 18-18 18H95l-46 29v-29h-8q-18 0-18-18V37q0-18 18-18Z" fill="url(#paint)"/>
        <path d="M70 69h.5m36 0h.5m36 0h.5" stroke="#121d31" stroke-width="16"/>`;
    case 'palette': case 'monitor': case 'photo':
      return `<rect x="17" y="19" width="246" height="175" rx="16" fill="#172942"/>
        <path d="M18 57h244"/><path d="M40 39h.2m16 0h.2m16 0h.2" stroke-width="7"/>
        ${key === 'palette' ? ['url(#paint)', '#feae75', '#bc9dff', '#63dcca'].map((color,i) =>
          `<rect x="${37 + i * 54}" y="78" width="45" height="92" rx="7" stroke="none" fill="${color}"/>`).join('') :
          '<circle cx="188" cy="94" r="16" fill="currentColor"/><path d="M36 174l65-80 54 57 33-23 54 46Z" fill="url(#paint)"/>'}`;
    case 'terminal': case 'code': case 'back':
      return `<rect x="14" y="20" width="254" height="174" rx="18" fill="#101c31"/>
        <path d="M15 61h252"/><path d="M39 41h.1m17 0h.1m17 0h.1" stroke-width="8"/>
        <path d="m43 93 21 20-21 20m41 0h42" stroke-width="10"/>
        <path d="M43 163h108m20 0h27" stroke="url(#paint)" stroke-width="7"/>`;
    case 'chart': case 'fast':
      return `<rect x="17" y="20" width="247" height="170" rx="19" fill="#14263f"/>
        ${[35,69,46,88,113].map((h,i)=>`<rect x="${42+i*42}" y="${174-h}" width="22" height="${h}" rx="4" fill="url(#paint)" opacity=".68" stroke="none"/>`).join('')}
        <path d="M49 111 96 76 134 96 219 33m-32 1 32-1-5 29" stroke="#f4fbff" stroke-width="6"/>`;
    case 'shield':
      return `<path d="M140 6 231 42v46q0 73-91 113-91-40-91-113V42Z" fill="url(#paint)"/>
        <path d="M140 27 212 55v33q0 58-72 92-72-34-72-92V55Z" stroke="none" fill="#14243a"/>
        <path d="m102 98 25 25 49-51" stroke-width="13"/>`;
    default:
      return `<rect x="63" y="12" width="159" height="187" rx="11" transform="rotate(-12 142 105)" fill="#16273f"/>
        <path d="M69 12h119l35 35v153H69Z" fill="#202f45"/><path d="M188 12v35h35" fill="url(#paint)"/>
        ${[73,113,153].map(y => `<path d="M124 ${y}h68" stroke-width="7" opacity=".72"/><path d="M89 ${y}l6 6 12-14" stroke-width="6"/>`).join('')}`;
  }
}

export function illustration({id, title, type}, [request, outcome], key, stamp) {
  const variant = [...id].reduce((n,c) => (n * 31 + c.charCodeAt(0)) >>> 0, 0);
  const [accent, secondary] = palettes[variant % palettes.length];
  const command = request.startsWith('/') || request.startsWith('npx ');
  const alt = `Illustrated example for ${title}. ${request}${command ? '.' : ''} ${outcome}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="660" viewBox="0 0 1000 660" font-family="Arial, Liberation Sans, sans-serif" fill="#f6f8ff">
  <title>${escape(alt)}</title>
  <view id="icon" viewBox="560 0 440 300"/>
  <defs>
    <linearGradient id="paint" x2="1" y2="1"><stop stop-color="${accent}"/><stop offset="1" stop-color="${secondary}"/></linearGradient>
    <radialGradient id="glow"><stop stop-color="${accent}" stop-opacity=".27"/><stop offset="1" stop-color="${secondary}" stop-opacity="0"/></radialGradient>
    <pattern id="dots" width="18" height="18" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.2" fill="${accent}" opacity=".22"/></pattern>
  </defs>
  <rect width="1000" height="660" fill="#0d1523"/>
  <ellipse cx="792" cy="126" rx="520" ry="325" fill="url(#glow)"/>
  <path d="M520 0h480v324H520Z" fill="url(#dots)"/>
  <g transform="translate(608 25) scale(1.22)" stroke-linecap="round" stroke-linejoin="round" fill="none" color="${accent}" stroke="currentColor" stroke-width="4">
    <g transform="rotate(${variant % 2 ? 6 : -6} 140 105)">${diagram(key)}</g>
    <g transform="translate(236 174)">
      <circle r="42" stroke="#0d1523" stroke-width="7" fill="url(#paint)"/>
      <path d="${stamp}" transform="translate(-23 -23) scale(1.92)" stroke="#101b2a" stroke-width="1.9"/>
    </g>
  </g>
  <g font-size="23" font-weight="bold" letter-spacing="2" fill="${accent}">
    <text x="50" y="56">PI FORGE  /  ${escape(type.toUpperCase())}</text>
    <text x="50" y="284" fill="#adbdcf">ILLUSTRATED EXAMPLE</text>
  </g>
  ${textBlock(title, 48, 177, 500, 62, 17, 750)}
  <rect x="28" y="318" width="944" height="314" rx="22" fill="#162235" stroke="#314159" stroke-width="2"/>
  <path d="M55 475H945" stroke="#314159" stroke-width="2"/>
  <g fill="${accent}" font-weight="bold" font-size="23" letter-spacing="2">
    <text x="60" y="359">${command ? 'COMMAND' : 'TRY ASKING'}</text>
    <text x="60" y="516">WHAT TO EXPECT</text>
  </g>
  ${textBlock(request, 60, 419, 875, 38, 39, 550)}
  ${textBlock(outcome, 60, 576, 875, 38, 39, 450)}
</svg>`;
  return {svg, alt};
}
