const fs = require('fs');
const SYMBOL = fs.readFileSync(__dirname + '/logo-symbol.svg', 'utf8');
// extract symbol inner content (without outer svg tag) to embed in lockups
const inner = SYMBOL.replace(/<\?xml[^>]*>/, '').replace(/<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
const FONT = "font-family=\"'Noto Sans','Inter','Segoe UI',Arial,sans-serif\" font-weight=\"800\"";

function lockup({ bg, onnoFill, sub }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 132">
  ${bg ? `<rect width="600" height="132" rx="24" fill="${bg}"/>` : ''}
  <g transform="translate(14,18)">${inner}</g>
  <text x="130" y="82" ${FONT} font-size="52" letter-spacing="2"><tspan fill="${onnoFill}">ONNO</tspan><tspan dx="7" fill="#2F9DFF">AI</tspan></text>
  ${sub ? `<text x="132" y="110" font-family="'Noto Sans','Inter',Arial,sans-serif" font-size="14.5" letter-spacing="4.5" fill="${sub}">YOUR AI ECOSYSTEM</text>` : ''}
</svg>`;
}

fs.writeFileSync(__dirname + '/logo-horizontal-dark.svg', lockup({ bg: '#070B1D', onnoFill: '#FFFFFF', sub: '#8E97C4' }));
fs.writeFileSync(__dirname + '/logo-horizontal-light.svg', lockup({ bg: '#FFFFFF', onnoFill: '#11162E', sub: '#5A648C' }));
fs.writeFileSync(__dirname + '/logo-horizontal-transparent.svg', lockup({ bg: null, onnoFill: '#FFFFFF', sub: '#8E97C4' }));

const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#101736"/><stop offset=".55" stop-color="#0A0E26"/><stop offset="1" stop-color="#05070F"/>
    </linearGradient>
    <radialGradient id="halo" cx=".5" cy=".38" r=".75">
      <stop offset="0" stop-color="#7C6CFF" stop-opacity=".38"/><stop offset="1" stop-color="#7C6CFF" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
      <stop offset="0" stop-color="#7C6CFF"/><stop offset="1" stop-color="#22D3EE"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="114" fill="url(#bg)"/>
  <rect width="512" height="512" rx="114" fill="url(#halo)"/>
  <rect x="2.5" y="2.5" width="507" height="507" rx="112" fill="none" stroke="url(#ring)" stroke-opacity=".45" stroke-width="3"/>
  <g transform="translate(88,88) scale(3.5)">${inner}</g>
</svg>`;
fs.writeFileSync(__dirname + '/app-icon.svg', icon);
console.log('lockups written');
