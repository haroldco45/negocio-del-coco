// Robot de El Negocio del Coco (Vibras Positivas HM)
// Cada 30 minutos: noticias reales del coco (Google News).
// Cada 7 días (o si faltan): fotos reales de Wikimedia Commons con su crédito.
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { execSync } from "node:child_process";

const BUSQUEDAS = [
  { q: "cultivo de coco Colombia", idioma: "es" },
  { q: "precio del coco", idioma: "es" },
  { q: "agua de coco Colombia", idioma: "es" },
  { q: "cocoteros Córdoba OR Sucre OR Urabá OR Tumaco", idioma: "es" },
  { q: "Fedecoco OR \"productores de coco\"", idioma: "es" },
  { q: "coconut market prices", idioma: "en" },
  { q: "coconut water demand", idioma: "en" }
];

const FOTOS = [
  "coconut farm",
  "coconut plantation",
  "coconut palms with fruits",
  "green coconuts bunch",
  "coconut harvest",
  "coconut water vendor",
  "dwarf coconut palm",
  "Cocos nucifera Colombia",
  "coconut nursery seedlings"
];

const hora = () => new Date().toLocaleString("sv-SE", { timeZone: "America/Bogota" }).replace(" ", "T") + "-05:00";
const limpiar = s => (s || "").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]+>/g, "")
  .replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").trim();
const tag = (xml, t) => { const m = xml.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? limpiar(m[1]) : ""; };
const UA = { "User-Agent": "NegocioDelCocoBot/1.0 (Vibras Positivas HM; github.com/haroldco45/negocio-del-coco)" };

async function noticias({ q, idioma }) {
  const en = idioma === "en";
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:30d")}&hl=${en ? "en-US" : "es-419"}&gl=${en ? "US" : "CO"}&ceid=${en ? "US:en" : "CO:es-419"}`;
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(q + " " + r.status);
  const xml = await r.text();
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 8).map(([, it]) => {
    const fuente = tag(it, "source");
    let titulo = tag(it, "title");
    if (fuente && titulo.endsWith(" - " + fuente)) titulo = titulo.slice(0, -(fuente.length + 3));
    return { titulo, enlace: tag(it, "link"), fuente, fecha: new Date(tag(it, "pubDate")).toISOString(), tema: q, idioma };
  });
}

async function buscarFotos(q) {
  const api = "https://commons.wikimedia.org/w/api.php?" + new URLSearchParams({
    action: "query", format: "json", generator: "search", gsrsearch: q + " filetype:bitmap",
    gsrnamespace: "6", gsrlimit: "12", prop: "imageinfo", iiprop: "url|size|extmetadata|mime", iiurlwidth: "1600"
  });
  const r = await fetch(api, { headers: UA });
  if (!r.ok) throw new Error("commons " + r.status);
  const j = await r.json();
  return Object.values(j.query?.pages || {}).map(p => {
    const ii = p.imageinfo?.[0] || {}; const m = ii.extmetadata || {};
    return {
      titulo: p.title, thumb: ii.thumburl, pagina: ii.descriptionurl, ancho: ii.width, alto: ii.height, mime: ii.mime,
      autor: limpiar(m.Artist?.value || "").slice(0, 80) || "Wikimedia Commons",
      licencia: limpiar(m.LicenseShortName?.value || ""), descripcion: limpiar(m.ImageDescription?.value || "").slice(0, 160)
    };
  }).filter(f => f.thumb && /jpe?g/i.test(f.mime || "") && f.ancho >= 1000 && f.ancho > f.alto * 1.1
    && /(CC|Public domain|PD)/i.test(f.licencia) && /coconut|cocos|coco\b|cocotero|coqueiro|kelapa/i.test(f.titulo)
    && !/map|logo|diagram|drawing|stamp|copra|coprah|oil|crab|cake|curry|salan|recipe/i.test(f.titulo));
}

async function bajar(url, destino) {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error("foto " + r.status);
  writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
}

// ---------- Noticias ----------
const previo = existsSync("data/hoy.json") ? JSON.parse(readFileSync("data/hoy.json", "utf8")) : {};
const salida = { actualizado: hora(), noticias: previo.noticias || [] };
const todas = [];
for (const b of BUSQUEDAS) {
  try { todas.push(...await noticias(b)); } catch (e) { console.error("Noticias:", e.message); }
}
if (todas.length) {
  const vistos = new Set();
  salida.noticias = todas
    .filter(n => n.titulo && /\bcocos?\b|cocoteros?|coconuts?|copra|agua de coco/i.test(n.titulo)
      && !/chanel|tipo de cambio|exchange rate|BRL|crypto|token|gauff|coco jones|coco bandicoot|cóctel|cocktail|receta|recipe/i.test(n.titulo)
      && !vistos.has(n.titulo.toLowerCase()) && vistos.add(n.titulo.toLowerCase()))
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
    .slice(0, 30);
}
writeFileSync("data/hoy.json", JSON.stringify(salida, null, 2));
console.log(`Noticias listas ${salida.actualizado}: ${salida.noticias.length}`);

// ---------- Fotos reales (semanal) ----------
const fotosPrev = existsSync("data/fotos.json") ? JSON.parse(readFileSync("data/fotos.json", "utf8")) : null;
const viejas = !fotosPrev || fotosPrev.v !== 2 || (Date.now() - new Date(fotosPrev.fecha).getTime()) > 7 * 864e5 || process.env.FORZAR_FOTOS === "1";
if (viejas) {
  mkdirSync("img/fotos", { recursive: true });
  try { execSync("rm -f img/fotos/coco-*.jpg img/fotos/og-coco.jpg", { shell: "/bin/bash" }); } catch {}
  const elegidas = []; const usados = new Set();
  for (const q of FOTOS) {
    try {
      const lista = await buscarFotos(q);
      for (const f of lista.slice(0, 3)) {
        if (usados.has(f.titulo) || elegidas.length >= 14) continue;
        usados.add(f.titulo);
        const n = elegidas.length + 1;
        const archivo = `img/fotos/coco-${n}.jpg`;
        try { await bajar(f.thumb, archivo); elegidas.push({ ...f, archivo, tema: q }); } catch (e) { console.error(e.message); }
      }
    } catch (e) { console.error("Fotos:", q, e.message); }
  }
  if (elegidas.length) {
    try { execSync("command -v convert || (sudo apt-get update -qq && sudo apt-get install -y -qq imagemagick)", { shell: "/bin/bash", stdio: "inherit" }); } catch (e) { console.error("apt:", e.message); }
    try {
      execSync(`convert "${elegidas[0].archivo}" -resize 1200x630^ -gravity center -extent 1200x630 -quality 82 img/fotos/og-coco.jpg`);
      execSync(`for f in img/fotos/coco-*.jpg; do mogrify -resize 1600x1600\\> -quality 80 "$f"; done`, { shell: "/bin/bash" });
    } catch (e) { console.error("ImageMagick:", e.message); }
    if (!existsSync("img/fotos/og-coco.jpg")) { try { writeFileSync("img/fotos/og-coco.jpg", readFileSync(elegidas[0].archivo)); } catch {} }
    writeFileSync("data/fotos.json", JSON.stringify({ v: 2, fecha: new Date().toISOString(), fotos: elegidas }, null, 2));
    console.log(`Fotos reales: ${elegidas.length}`);
  }
}
