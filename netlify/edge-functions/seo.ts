// HOPI VIRTUAL – SEO pro vyhledávače a náhledy při sdílení (Netlify Edge Function)
//
// E-shop je jedna stránka (index.html), obsah dokresluje JavaScript. Robot bez JavaScriptu
// (Seznam, náhledy v Discordu/Facebooku, AI vyhledávače) by viděl prázdnou stránku. Tahle funkce
// proto u úvodu a u produktů doplní do HTML skutečné údaje z databáze:
//   /                 → title, popisek, seznam produktů s odkazy
//   /produkt/12-nazev → title, popisek, cena, fotka, náhled pro sdílení, Product JSON-LD
//                       (špatný nebo chybějící název v adrese → 301 na správný, neexistující → 404)
//   /sitemap.xml      → seznam stránek pro Google a Seznam
// Když cokoli selže (databáze neodpovídá…), vrátí e-shop beze změny – nikdy ho nerozbije.

const SB = "https://jaktgczqpwxhxxtqfvam.supabase.co";
const KEY = "sb_publishable_JZ14aScZgNNtFIxqMunKAg_3waSj_dU"; // veřejný klíč (stejný jako v index.html)
const SITE = "https://eshophopivirtual.com";
const DESC = "Oficiální e-shop virtuální kamionové firmy HOPI VIRTUAL z Euro Truck Simulatoru 2. Trička, kšiltovky a doplňky s logem HOPI, rychlé doručení po ČR i SR.";
const HOME_TITLE = "HOPI VIRTUAL – oficiální e-shop | trička a kšiltovky z ETS2";

// Časté otázky – STEJNÝ seznam je v index.html (HV_FAQ). Test hlídá shodu.
export const FAQ: { q: string; a: string }[] = [
 {
  "q": "Co je HOPI VIRTUAL?",
  "a": "HOPI VIRTUAL je česká virtuální kamionová firma v Euro Truck Simulator 2 (ETS2). Tady je její oficiální e-shop s merchem – trička, kšiltovky, samolepky a další doplňky pro řidiče i fanoušky."
 },
 {
  "q": "Jak dlouho trvá doručení?",
  "a": "Expedujeme do 24 hodin v pracovní dny, doručení po Česku trvá 1–2 pracovní dny."
 },
 {
  "q": "Dodáváte na Slovensko?",
  "a": "Ano, na Slovensko doručujeme za 2–3 pracovní dny."
 },
 {
  "q": "Můžu platit kartou?",
  "a": "Ano – kartou, přes Apple Pay a Google Pay, bankovním převodem i na dobírku."
 },
 {
  "q": "Mohu zboží vrátit?",
  "a": "Ano, do 14 dnů od převzetí bez udání důvodu – nejrychleji tlačítkem Odstoupit od smlouvy v patičce webu. Zboží musí být nepoužité, náklady na zpáteční dopravu hradí zákazník. Peníze vrátíme do 14 dnů od odstoupení."
 },
 {
  "q": "Jak vybrat správnou velikost?",
  "a": "U každého produktu jsou vypsané dostupné velikosti. Rozměry najdeš ve Velikostní tabulce v patičce webu, a když si nejsi jistý, napiš nám."
 }
];
const ABOUT = "HOPI VIRTUAL je česká virtuální kamionová firma (VTC) v Euro Truck Simulator 2. Jezdíme společné konvoje, pořádáme eventy a nabíráme nové řidiče. V oficiálním e-shopu prodáváme merch firmy: trička, kšiltovky, samolepky a další doplňky – pro řidiče, fanoušky i jako dárek pro hráče ETS2.";

type Product = Record<string, any>;
type Ctx = { next: () => Promise<Response> };

export const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// stejné jako hvSlug() v index.html
export const slug = (s: unknown) => String(s ?? "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/, "");
export const productPath = (p: Product) => "/produkt/" + Number(p.id) + (slug(p.name) ? "-" + slug(p.name) : "");
const clip = (t: unknown, n: number) => { const s = String(t ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s; };
const price = (n: unknown) => Math.round(Number(n) || 0).toLocaleString("cs-CZ").replace(/\u00a0/g, " ");
export function stockCount(p: Product): number {
  if (p.stock === undefined || p.stock === null) return 999;
  if (typeof p.stock === "object") return Object.values(p.stock).reduce((a: number, v) => a + Math.max(0, Number(v) || 0), 0);
  return Number(p.stock) || 0;
}
const images = (p: Product): string[] => {
  const im = Array.isArray(p.images) && p.images.length ? p.images : (p.photo ? [p.photo] : []);
  return im.map(String).filter((u: string) => /^https?:\/\//i.test(u));
};

async function db(path: string): Promise<any> {
  const r = await fetch(`${SB}/rest/v1/${path}`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` }, signal: AbortSignal.timeout(2500) });
  if (!r.ok) throw new Error("db " + r.status);
  return await r.json();
}

// Schválená hodnocení (hopi-hodnoceni.sql → hopi_public_reviews). Chyba = bez hodnocení, stránka jede dál.
export type Review = { rating: number; comment?: string | null; name?: string; date?: string; products?: number[] };
async function publicReviews(): Promise<Review[]> {
  try {
    const r = await fetch(`${SB}/rest/v1/rpc/hopi_public_reviews`, { method: "POST", headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" }, body: "{}", signal: AbortSignal.timeout(1500) });
    if (!r.ok) return [];
    const d = await r.json();
    return Array.isArray(d) ? d : [];
  } catch { return []; }
}
export const reviewsFor = (all: Review[], id: number) => all.filter((r) => Array.isArray(r.products) && r.products.map(Number).includes(Number(id)) && Number(r.rating) >= 1 && Number(r.rating) <= 5);
export function reviewLd(list: Review[]) {
  if (!list.length) return {};
  const avg = Math.round(list.reduce((s, r) => s + Number(r.rating), 0) / list.length * 10) / 10;
  return {
    aggregateRating: { "@type": "AggregateRating", ratingValue: avg, reviewCount: list.length, bestRating: 5, worstRating: 1 },
    review: list.slice(0, 10).map((r) => ({ "@type": "Review", reviewRating: { "@type": "Rating", ratingValue: Number(r.rating), bestRating: 5, worstRating: 1 },
      author: { "@type": "Person", name: String(r.name || "Zákazník") }, ...(r.date ? { datePublished: r.date } : {}), ...(r.comment ? { reviewBody: String(r.comment) } : {}) })),
  };
}

// ---------- Doprava a vrácení pro Google (Merchant listings) ----------
// Stejná logika jako hvMerchantLd() v index.html. Ceny z Admin → Nastavení (hopi_settings, shipping_config).
export type Shop = { settings?: Record<string, any>; shipping?: Record<string, any>; social?: Record<string, any> };
async function shopSettings(): Promise<Shop> {
  try {
    const r = await db("app_settings?select=key,value&key=in.(hopi_settings,shipping_config,social_links)");
    const m: Record<string, any> = {};
    if (Array.isArray(r)) for (const x of r) m[x.key] = x.value;
    return { settings: m.hopi_settings || {}, shipping: m.shipping_config || {}, social: m.social_links || {} };
  } catch { return {}; }
}
const RETURN_DAYS = 14;
const FREE_DEFAULT = ["zasilkovna", "zasilkovna_address", "balikovna", "ppl"]; // = FREE_METHODS_DEFAULT v index.html
export function merchantLd(priceCzk: unknown, shop: Shop, now = new Date()) {
  const st = shop.settings || {}, sc = shop.shipping || {};
  const r = (n: unknown) => Math.round(Number(n) || 0);
  const cz = r(st.shippingPrice != null ? st.shippingPrice : 79);
  const sk = st.shippingPriceSK != null && st.shippingPriceSK !== "" ? r(st.shippingPriceSK) : cz;
  // doprava zdarma (Admin → Doprava zdarma); starý formát = vždy zapnuto od freeShippingOver
  const f = sc.freeShip && typeof sc.freeShip === "object" ? sc.freeShip : null;
  const fs = f
    ? { enabled: !!f.enabled, min: Math.max(0, r(f.min != null ? f.min : (st.freeShippingOver || 1500))), methods: Array.isArray(f.methods) ? f.methods : FREE_DEFAULT, from: String(f.from || ""), to: String(f.to || "") }
    : { enabled: true, min: r(st.freeShippingOver || 1500), methods: FREE_DEFAULT, from: "", to: "" };
  const day = new Date(now.getTime() + 3600e3).toISOString().slice(0, 10);
  const free = fs.enabled && !(fs.from && day < fs.from) && !(fs.to && day > fs.to) && fs.methods.includes("zasilkovna") && (Number(priceCzk) || 0) >= fs.min;
  const days = (a: number, b: number) => ({ "@type": "QuantitativeValue", minValue: a, maxValue: b, unitCode: "DAY" });
  const ship = (country: string, rate: number, maxT: number) => ({
    "@type": "OfferShippingDetails",
    shippingRate: { "@type": "MonetaryAmount", value: free ? 0 : rate, currency: "CZK" },
    shippingDestination: { "@type": "DefinedRegion", addressCountry: country },
    deliveryTime: { "@type": "ShippingDeliveryTime", handlingTime: days(0, 2), transitTime: days(1, maxT) },
  });
  return {
    shippingDetails: [ship("CZ", cz, 2), ship("SK", sk, 3)],
    hasMerchantReturnPolicy: {
      "@type": "MerchantReturnPolicy", applicableCountry: ["CZ", "SK"], returnPolicyCountry: "CZ",
      returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow", merchantReturnDays: RETURN_DAYS,
      returnMethod: "https://schema.org/ReturnByMail", returnFees: "https://schema.org/ReturnFeesCustomerResponsibility",
      merchantReturnLink: SITE + "/odstoupeni",
    },
  };
}

// Nahradí blok <!--seo-->…<!--/seo--> v hlavičce a obsah <div id="app"></div>
export function inject(html: string, head: string, body: string): string {
  const a = html.indexOf("<!--seo-->"), b = html.indexOf("<!--/seo-->");
  if (a < 0 || b < a) return html;
  let out = html.slice(0, a) + "<!--seo-->\n" + head + "\n" + html.slice(b);
  if (body) out = out.replace('<div id="app"></div>', `<div id="app">${body}</div>`);
  return out;
}

// Titulek produktu do ~60 znaků: značka jen když v názvu chybí
export function productTitle(name: string) {
  if (!/hopi/i.test(name)) return `${name} | HOPI VIRTUAL merch`;
  return name.length <= 42 ? `${name} | oficiální merch` : name;
}
export function headTags(o: { title: string; desc: string; url: string; img: string; type: string; robots?: string; ld: unknown[] }) {
  return [
    `<title>${esc(o.title)}</title>`,
    `<meta name="description" content="${esc(o.desc)}">`,
    o.robots ? `<meta name="robots" content="${esc(o.robots)}">` : `<link rel="canonical" href="${esc(o.url)}">`,
    `<meta property="og:type" content="${esc(o.type)}">`,
    `<meta property="og:site_name" content="HOPI VIRTUAL">`,
    `<meta property="og:locale" content="cs_CZ">`,
    `<meta property="og:title" content="${esc(o.title)}">`,
    `<meta property="og:description" content="${esc(o.desc)}">`,
    `<meta property="og:url" content="${esc(o.url)}">`,
    `<meta property="og:image" content="${esc(o.img)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    ...o.ld.map((x, i) => `<script type="application/ld+json"${i === 0 ? ' id="hvLdSite"' : ' data-edge="1"'}>${JSON.stringify(x).replace(/</g, "\\u003c")}</script>`),
  ].join("\n");
}

// Organizace pro Google a AI (kdo jsme, kontakt, sociální sítě z Admin → Nastavení → Sociální sítě)
export function siteLd(shop: Shop = {}) {
  const st = shop.settings || {}, so = shop.social || {};
  const sameAs = Object.values(so).map((v: any) => v && v.enabled !== false && typeof v.url === "string" ? v.url.trim() : "").filter((u) => /^https?:\/\//i.test(u));
  const email = String(st.email || "eshophopivirtual@gmail.com"), phone = String(st.phone || "").trim();
  const name = String(st.shopName || "HOPI VIRTUAL").trim() || "HOPI VIRTUAL";
  const bl = st.brand && typeof st.brand.logo === "string" && /^https:\/\//i.test(st.brand.logo.trim()) ? st.brand.logo.trim() : SITE + "/logo-hero.png";
  return {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": ["Organization", "OnlineStore"], "@id": SITE + "/#org", name, url: SITE + "/", logo: bl, image: bl,
        description: ABOUT, email, ...(phone ? { telephone: phone } : {}), areaServed: ["CZ", "SK"], ...(sameAs.length ? { sameAs } : {}),
        contactPoint: { "@type": "ContactPoint", contactType: "customer support", email, ...(phone ? { telephone: phone } : {}), availableLanguage: ["cs", "sk"] } },
      { "@type": "WebSite", "@id": SITE + "/#web", name, alternateName: [name + " e-shop", name + " merch", "eshophopivirtual.com"], url: SITE + "/", inLanguage: "cs", publisher: { "@id": SITE + "/#org" } },
    ],
  };
}
const SITE_LD = siteLd();
export const faqLd = () => ({ "@context": "https://schema.org", "@type": "FAQPage", mainEntity: FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })) });
const faqHtml = () => `<section><h2>Časté otázky</h2>${FAQ.map((f) => `<h3>${esc(f.q)}</h3><p>${esc(f.a)}</p>`).join("")}</section>`;
// fakta o dopravě a vrácení – stejné údaje jako merchantLd (ceny z nastavení)
function factsHtml(shop: Shop) {
  const st = shop.settings || {};
  const cz = Math.round(Number(st.shippingPrice != null ? st.shippingPrice : 79)) || 79;
  const f = shop.shipping && shop.shipping.freeShip && typeof shop.shipping.freeShip === "object" ? shop.shipping.freeShip : null;
  const freeMin = f ? (f.enabled ? Math.round(Number(f.min != null ? f.min : (st.freeShippingOver || 1500))) : 0) : Math.round(Number(st.freeShippingOver || 1500));
  return `<ul><li>Doprava po ČR od ${price(cz)} Kč${freeMin ? `, nad ${price(freeMin)} Kč zdarma` : ""} · Zásilkovna, na adresu i na Slovensko</li><li>Odesíláme do 24 hodin, doručení 1–2 pracovní dny</li><li>Platba kartou, Apple Pay, Google Pay, převodem i na dobírku</li><li>Vrácení do 14 dnů – i online tlačítkem <a href="/odstoupeni">Odstoupit od smlouvy</a></li></ul>`;
}
// Jednoduchý obsah pro roboty i pro první okamžik, než se načte e-shop (pak ho JavaScript nahradí)
const STATIC_CSS = `<style>.seo-static{max-width:980px;margin:0 auto;padding:120px 20px 60px;color:#e8e8e8;font-family:Archivo,system-ui,sans-serif}.seo-static h1{font-size:clamp(28px,5vw,44px);margin:0 0 12px;color:#fff}.seo-static p{color:#a8a8a8;line-height:1.6}.seo-static ul{list-style:none;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}.seo-static li a{display:block;padding:14px 16px;border:1px solid #222;color:#fff;text-decoration:none}.seo-static li span{display:block;color:#00c853;margin-top:4px}.seo-static img{max-width:min(100%,520px);height:auto;display:block;margin:16px 0}</style>`;

export function homePage(html: string, products: Product[], shop: Shop = {}) {
  const items = products.map((p) =>
    `<li><a href="${esc(productPath(p))}">${esc(p.name)}<span>${price(p.price)} Kč${stockCount(p) === 0 ? " · vyprodáno" : ""}</span></a></li>`).join("");
  const body = `${STATIC_CSS}<main class="seo-static"><h1>HOPI VIRTUAL – oficiální e-shop virtuální kamionové firmy z ETS2</h1><p>${esc(DESC)}</p>${items ? `<h2>Produkty</h2><ul>${items}</ul>` : ""}<section><h2>O HOPI VIRTUAL</h2><p>${esc(ABOUT)}</p></section><section><h2>Doprava, platba a vrácení</h2>${factsHtml(shop)}</section>${faqHtml()}<p><a href="/spoluprace/ridic">Nábor řidičů</a> · <a href="/spoluprace/firma">Spolupráce s firmami</a> · <a href="/odstoupeni">Odstoupit od smlouvy</a></p></main>`;
  const list = products.length ? [{ "@context": "https://schema.org", "@type": "ItemList", itemListElement: products.map((p, i) => ({ "@type": "ListItem", position: i + 1, url: SITE + productPath(p), name: String(p.name ?? "") })) }] : [];
  return inject(html, headTags({ title: HOME_TITLE, desc: DESC, url: SITE + "/", img: SITE + "/logo-hero.png", type: "website", ld: [siteLd(shop), ...list, faqLd()] }), body);
}

export function productPage(html: string, p: Product, reviews: Review[] = [], shop: Shop = {}) {
  const url = SITE + productPath(p), stock = stockCount(p), ims = images(p);
  const desc = clip(p.description ? p.description : `${p.name} – oficiální merch HOPI VIRTUAL za ${price(p.price)} Kč. ${stock === 0 ? "Momentálně vyprodáno." : "Skladem, doručení po celé ČR a SR."}`, 158);
  const title = productTitle(String(p.name || ""));
  const ld = {
    "@context": "https://schema.org", "@type": "Product", name: String(p.name ?? ""), description: desc, sku: String(p.id), url,
    brand: { "@type": "Brand", name: "HOPI VIRTUAL" }, ...(ims.length ? { image: ims } : {}),
    ...(p.categoryLabel || p.category ? { category: String(p.categoryLabel || p.category) } : {}),
    offers: { "@type": "Offer", url, priceCurrency: "CZK", price: Number(p.price) || 0, itemCondition: "https://schema.org/NewCondition",
      availability: stock === 0 ? "https://schema.org/OutOfStock" : "https://schema.org/InStock", seller: { "@type": "Organization", name: "HOPI VIRTUAL" },
      ...merchantLd(p.price, shop) },
    ...reviewLd(reviews),
  };
  const rvHtml = reviews.length ? `<section><h2>Hodnocení zákazníků</h2>${reviews.slice(0, 10).map((r) => `<p>${"★".repeat(Number(r.rating))} ${esc(r.name || "Zákazník")}${r.comment ? ": " + esc(r.comment) : ""}</p>`).join("")}</section>` : "";
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [
    { "@type": "ListItem", position: 1, name: "HOPI VIRTUAL", item: SITE + "/" },
    { "@type": "ListItem", position: 2, name: String(p.name ?? ""), item: url }] };
  const body = `${STATIC_CSS}<main class="seo-static"><p><a href="/">HOPI VIRTUAL</a> / ${esc(p.categoryLabel || p.category || "Merch")}</p><h1>${esc(p.name)}</h1>${ims[0] ? `<img src="${esc(ims[0])}" alt="${esc(p.name)}" width="520" height="520">` : ""}<p><strong>${price(p.price)} Kč</strong> · včetně DPH · ${stock === 0 ? "vyprodáno" : "skladem"}${p.sizes ? " · velikosti " + esc(p.sizes) : ""}</p><p>${esc(p.description || desc)}</p><h2>Doprava a vrácení</h2>${factsHtml(shop)}${rvHtml}</main>`;
  return inject(html, headTags({ title, desc, url, img: ims[0] || SITE + "/logo-hero.png", type: "product", ld: [siteLd(shop), ld, crumbs] }), body);
}

const COOP: Record<string, { title: string; desc: string; h1: string; text: string; crumb?: string }> = {
  "/odstoupeni": { title: "Odstoupení od smlouvy online | HOPI VIRTUAL", desc: "Vrať zboží z e-shopu HOPI VIRTUAL do 14 dnů bez udání důvodu. Vyplň online formulář pro odstoupení od smlouvy a potvrzení ti přijde e-mailem.",
    h1: "Odstoupení od smlouvy", crumb: "Odstoupení od smlouvy",
    text: "Zboží z e-shopu HOPI VIRTUAL můžeš vrátit do 14 dnů od převzetí bez udání důvodu. Na této stránce vyplníš jméno, e-mail a číslo objednávky, odešleš prohlášení a potvrzení ti přijde e-mailem. Zboží musí být nepoužité, náklady na zpáteční dopravu hradí zákazník a peníze vrátíme do 14 dnů od odstoupení." },
  "/spoluprace/ridic": { title: "Nábor řidičů do virtuální firmy HOPI VIRTUAL (ETS2)", desc: "Jezdi s námi konvoje v Euro Truck Simulator 2. Vyplň přihlášku do HOPI VIRTUAL – pravidla, výhody a jak to u nás chodí.",
    h1: "Nábor řidičů do HOPI VIRTUAL", text: "Hledáme aktivní hráče do virtuální kamionové firmy HOPI VIRTUAL v Euro Truck Simulator 2. Jezdíme společné konvoje a eventy. Přihlášku vyplníš přímo na této stránce." },
  "/spoluprace/firma": { title: "Spolupráce s virtuálními firmami | HOPI VIRTUAL", desc: "Máte virtuální kamionovou firmu? Pojeďme spolu – společné konvoje, vzájemná propagace a eventy s HOPI VIRTUAL.",
    h1: "Spolupráce s virtuálními firmami", text: "Máte virtuální kamionovou firmu v ETS2? Nabízíme společné konvoje, vzájemnou propagaci a eventy. Žádost o spolupráci vyplníte na této stránce." },
};
export function coopPage(html: string, path: string, shop: Shop = {}) {
  const c = COOP[path]; const url = SITE + path;
  const crumbs = { "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: [{ "@type": "ListItem", position: 1, name: "HOPI VIRTUAL", item: SITE + "/" }, { "@type": "ListItem", position: 2, name: c.h1, item: url }] };
  const body = `${STATIC_CSS}<main class="seo-static"><p><a href="/">HOPI VIRTUAL</a> / ${esc(c.crumb || "Spolupráce")}</p><h1>${esc(c.h1)}</h1><p>${esc(c.text)}</p><p><a href="/">Zpět do e-shopu</a></p></main>`;
  return inject(html, headTags({ title: c.title, desc: c.desc, url, img: SITE + "/logo-hero.png", type: "website", ld: [siteLd(shop), crumbs] }), body);
}
// /llms.txt – stručný přehled webu pro AI asistenty (ChatGPT, Claude, Perplexity…)
export function llmsTxt(products: Product[], shop: Shop = {}) {
  const st = shop.settings || {};
  const lines = [
    "# HOPI VIRTUAL – oficiální merch e-shop", "",
    "> " + ABOUT, "",
    "Jazyk: čeština. Doručujeme po Česku a na Slovensko. Ceny v Kč včetně DPH.",
    `Kontakt: ${st.email || "eshophopivirtual@gmail.com"}${st.phone ? " · " + st.phone : ""}`, "",
    "## Produkty",
    ...products.filter((p) => p && p.name).map((p) => `- [${String(p.name)}](${SITE + productPath(p)}): ${price(p.price)} Kč${stockCount(p) === 0 ? ", vyprodáno" : ", skladem"}${p.sizes ? ", velikosti " + String(p.sizes) : ""}`),
    "", "## Nakupování",
    "- Doprava, platba a vrácení: " + factsHtml(shop).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    `- [Odstoupit od smlouvy online](${SITE}/odstoupeni)`, "",
    "## Časté otázky", ...FAQ.map((f) => `- **${f.q}** ${f.a}`), "",
    "## Další stránky", `- [Nábor řidičů do HOPI VIRTUAL](${SITE}/spoluprace/ridic)`, `- [Spolupráce s virtuálními firmami](${SITE}/spoluprace/firma)`, `- [Mapa webu](${SITE}/sitemap.xml)`, "",
  ];
  return lines.join("\n");
}

export function sitemapXml(products: Product[]) {
  const u = (loc: string, extra = "") => `<url><loc>${esc(loc)}</loc>${extra}</url>`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n` +
    [u(SITE + "/"), u(SITE + "/spoluprace/ridic"), u(SITE + "/spoluprace/firma"), u(SITE + "/odstoupeni"),
      ...products.map((p) => u(SITE + productPath(p), images(p).slice(0, 5).map((i) => `<image:image><image:loc>${esc(i)}</image:loc></image:image>`).join("")))].join("\n") +
    "\n</urlset>\n";
}

const isHtml = (r: Response) => (r.headers.get("content-type") || "").includes("text/html");
const withHtml = (r: Response, html: string, status = r.status) => {
  const h = new Headers(r.headers);
  h.delete("content-length"); h.delete("etag");
  h.set("content-type", "text/html; charset=utf-8");
  h.set("cache-control", "public, max-age=0, must-revalidate");
  return new Response(html, { status, headers: h });
};

export default async function handler(req: Request, context: Ctx): Promise<Response | undefined> {
  const url = new URL(req.url);
  const path = url.pathname;

  if (path === "/sitemap.xml") {
    try {
      const products = await db("products?select=*&order=id.asc");
      return new Response(sitemapXml(Array.isArray(products) ? products : []), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=3600" } });
    } catch { return new Response(sitemapXml([]), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" } }); }
  }

  if (path === "/llms.txt") {
    try {
      const [products, shop] = await Promise.all([db("products?select=*&order=id.asc"), shopSettings()]);
      return new Response(llmsTxt(Array.isArray(products) ? products : [], shop), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
    } catch { return new Response(llmsTxt([], {}), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } }); }
  }
  const coop = COOP[path.replace(/\/$/, "")] ? path.replace(/\/$/, "") : "";
  if (coop) {
    const res = await context.next();
    if (!isHtml(res)) return res;
    try { const html = await res.text(); if (!html.includes("<!--seo-->")) return withHtml(res, html); return withHtml(res, coopPage(html, coop, await shopSettings())); } catch { return res; }
  }

  const m = path.match(/^\/produkt\/(\d+)(?:-([^\/]*))?\/?$/);
  if (path !== "/" && !m) return undefined; // nic nedělat

  // produkt: nejdřív data (kvůli 301/404), pak stránka
  let product: Product | null = null, products: Product[] = [], dbOk = true;
  try {
    if (m) { const r = await db(`products?select=*&id=eq.${Number(m[1])}`); product = Array.isArray(r) && r[0] ? r[0] : null; }
    else { const r = await db("products?select=*&order=id.asc"); products = Array.isArray(r) ? r : []; }
  } catch { dbOk = false; }

  if (m && product) {
    const want = productPath(product);
    if (decodeURIComponent(path).replace(/\/$/, "") !== want) {
      return new Response(null, { status: 301, headers: { location: want + url.search, "cache-control": "public, max-age=300" } });
    }
  }

  const res = await context.next();
  if (!dbOk || !isHtml(res)) return res;
  let html: string;
  try { html = await res.text(); } catch { return res; }
  if (!html.includes("<!--seo-->")) return withHtml(res, html);
  try {
    if (!m) return withHtml(res, homePage(html, products, await shopSettings()));
    if (product) { const [rv, shop] = await Promise.all([publicReviews(), shopSettings()]); return withHtml(res, productPage(html, product, reviewsFor(rv, Number(product.id)), shop)); }
    // neexistující produkt → 404, ať se v Googlu neobjeví prázdná stránka
    const head = headTags({ title: "Produkt nenalezen | HOPI VIRTUAL", desc: DESC, url: SITE + path, img: SITE + "/logo-hero.png", type: "website", robots: "noindex", ld: [SITE_LD] });
    return withHtml(res, inject(html, head, ""), 404);
  } catch {
    return withHtml(res, html);
  }
}

export const config = { path: ["/", "/produkt/*", "/sitemap.xml", "/llms.txt", "/spoluprace/*", "/odstoupeni"] };
