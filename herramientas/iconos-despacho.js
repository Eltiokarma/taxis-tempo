// Los íconos de las tres pantallas de despacho, dibujados con código: el mismo
// letrero de techo encendido, y adentro lo que hace cada una.
//   NODE_PATH=$(npm root -g) node herramientas/iconos-despacho.js
// Lo que importa va dentro del círculo central del 80 %: Android recorta el resto.
const path = require('path');
const { chromium } = require('playwright');

const CUAL = {
  conductor: ['#0B6B33', '#064722', `<g fill="none" stroke="#0B6B33" stroke-width="17"><circle cx="256" cy="222" r="56"/><path d="M203 209q53-20 106 0M256 238v38" stroke-linecap="round"/></g><circle cx="256" cy="222" r="19" fill="#0B6B33"/>`],
  carreras: ['#1668C4', '#0B417F', `<rect x="232" y="158" width="48" height="82" rx="24" fill="#0F529E"/><path d="M206 216a50 50 0 0 0 100 0M256 266v22M226 288h60" fill="none" stroke="#0F529E" stroke-width="16" stroke-linecap="round"/>`],
  empresa: ['#2B3947', '#121A22', `<path d="M196 284v-42M256 284v-80M316 284V164" fill="none" stroke="#1B2733" stroke-width="36" stroke-linecap="round"/>`],
};
const dibujo = ([a, b, dentro]) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="f" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
    <radialGradient id="h"><stop stop-color="#FFF6C8" stop-opacity=".55"/><stop offset="1" stop-color="#FFF6C8" stop-opacity="0"/></radialGradient>
    <linearGradient id="c" x2="0" y2="1"><stop stop-color="#FFFFFF"/><stop offset="1" stop-color="#C9D5DF"/></linearGradient></defs>
  <rect width="512" height="512" fill="url(#f)"/><ellipse cx="256" cy="222" rx="250" ry="190" fill="url(#h)"/>
  <path d="M40 512Q96 356 256 356T472 512z" fill="url(#c)"/><path d="M104 512Q148 402 256 402T408 512z" fill="#14222E"/>
  <path d="M176 318h30v46h-30zM306 318h30v46h-30z" fill="#17212A"/>
  <rect x="104" y="122" width="304" height="204" rx="50" fill="#22303C"/><rect x="118" y="136" width="276" height="176" rx="38" fill="#FFFBEA"/>${dentro}</svg>`;

(async () => {
  const b = await chromium.launch();
  for (const [n, c] of Object.entries(CUAL)) for (const t of [192, 512]) {
    const p = await b.newPage({ viewport: { width: t, height: t } });
    await p.setContent(`<style>*{margin:0}svg{display:block;width:${t}px;height:${t}px}</style>${dibujo(c)}`);
    await p.screenshot({ path: path.join(__dirname, '..', 'project', `icon-${n}-${t}.png`) });
    await p.close();
  }
  await b.close();
})();
