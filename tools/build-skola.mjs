// Builds the learning section vimmi.space/skola from Markdown in skola/_obsah/.
//
//   npm install --prefix tools          (once)
//   node tools/build-skola.mjs          (writes skola/**/index.html)
//   node tools/build-skola.mjs --check  (only validates the content)
//
// Content: skola/_obsah/<předmět>/_predmet.md describes a subject, every other .md file there is a topic.
// A new subject is a new folder, a new topic a new file. Topic files have front matter (title, order,
// summary, cermat) and these sections:
//   ## Výklad, ## Příklady       ordinary Markdown
//   ## Procvičování              exercises in ::: blocks (see parseExercise)
//   ## Zápis do Vimmi            one ::: zapis block with the Markdown note the reader can copy
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { marked } from "marked";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC = path.join(ROOT, "skola", "_obsah");
const OUT = path.join(ROOT, "skola");
const CHECK_ONLY = process.argv.includes("--check");
const SCHOOL_YEAR = "2026/2027";

marked.setOptions({ gfm: true, breaks: false });

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const md = (s) => marked.parse(s);
const mdInline = (s) => marked.parseInline(s);
const errors = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);

// ---------- reading ----------

function frontMatter(text, where) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) {
    fail(where, "chybí hlavička (--- … ---)");
    return { data: {}, body: text };
  }
  const data = {};
  for (const line of m[1].split("\n")) {
    const kv = line.match(/^([a-z_]+):\s*(.*)$/);
    if (kv) data[kv[1]] = kv[2].trim();
  }
  return { data, body: text.slice(m[0].length) };
}

/** Splits "## Heading" sections. */
function sections(body) {
  const out = {};
  let name = "_";
  let inBlock = false;
  for (const line of body.split("\n")) {
    // Headings inside ::: blocks (e.g. in the note for Vimmi) belong to the block.
    if (/^:::\S/.test(line)) inBlock = true;
    else if (/^:::[ \t]*$/.test(line)) inBlock = false;
    const h = !inBlock && line.match(/^## (.+)$/);
    if (h) {
      name = h[1].trim();
      out[name] = "";
    } else out[name] = (out[name] ?? "") + line + "\n";
  }
  return out;
}

/** ::: blocks: [{ kind, args, text }] */
function blocks(text) {
  const out = [];
  const re = /^:::(\S+)[ \t]*(.*)\n([\s\S]*?)^:::[ \t]*$/gm;
  let m;
  while ((m = re.exec(text))) out.push({ kind: m[1], args: m[2].trim(), text: m[3].replace(/\n+$/, "") });
  return out;
}

/**
 * One exercise:
 *   :::uloha                 one correct answer:  "- [x] správně" / "- [ ] špatně"
 *   :::uloha ano-ne          statements:          "- [A] platí" / "- [N] neplatí"
 *   :::uloha odpoved         open answer:         "= 12 | 12,0" (accepted answers)
 * Lines starting "? " are the explanation shown after answering; the rest is the question (Markdown).
 */
function parseExercise(block, where) {
  const kind = block.args || "vyber";
  const q = [];
  const options = [];
  const explain = [];
  let answers = null;
  for (const line of block.text.split("\n")) {
    let m;
    if ((m = line.match(/^- \[( |x)\] (.+)$/))) options.push({ text: m[2], ok: m[1] === "x" });
    else if ((m = line.match(/^- \[(A|N)\] (.+)$/))) options.push({ text: m[2], ok: m[1] === "A" });
    else if ((m = line.match(/^= (.+)$/))) answers = m[1].split("|").map((a) => a.trim()).filter(Boolean);
    else if ((m = line.match(/^\? ?(.*)$/))) explain.push(m[1]);
    else q.push(line);
  }
  const question = q.join("\n").trim();
  if (!question) fail(where, "úloha bez zadání");
  if (!explain.join("").trim()) fail(where, `úloha „${question.slice(0, 40)}…“ nemá vysvětlení (?)`);
  if (kind === "vyber") {
    if (options.length < 2) fail(where, `úloha „${question.slice(0, 40)}…“ má méně než 2 možnosti`);
    if (options.filter((o) => o.ok).length !== 1) fail(where, `úloha „${question.slice(0, 40)}…“ nemá právě jednu správnou možnost`);
  } else if (kind === "ano-ne") {
    if (options.length < 2) fail(where, `úloha ANO/NE „${question.slice(0, 40)}…“ má méně než 2 tvrzení`);
  } else if (kind === "odpoved") {
    if (!answers?.length) fail(where, `otevřená úloha „${question.slice(0, 40)}…“ nemá správnou odpověď (=)`);
  } else fail(where, `neznámý typ úlohy: ${kind}`);
  return { kind, question, options, answers, explain: explain.join("\n").trim() };
}

function readSubjects() {
  const subjects = [];
  for (const slug of fs.readdirSync(SRC).sort()) {
    const dir = path.join(SRC, slug);
    if (!fs.statSync(dir).isDirectory()) continue;
    if (!/^[a-z0-9-]+$/.test(slug)) fail(slug, "název složky jen malými písmeny bez diakritiky");
    const metaFile = path.join(dir, "_predmet.md");
    if (!fs.existsSync(metaFile)) {
      fail(slug, "chybí _predmet.md");
      continue;
    }
    const meta = frontMatter(fs.readFileSync(metaFile, "utf8"), `${slug}/_predmet.md`);
    const topics = [];
    for (const file of fs.readdirSync(dir).sort()) {
      if (!file.endsWith(".md") || file.startsWith("_")) continue;
      const tslug = file.replace(/\.md$/, "");
      const where = `${slug}/${file}`;
      if (!/^[a-z0-9-]+$/.test(tslug)) fail(where, "název souboru jen malými písmeny bez diakritiky");
      const { data, body } = frontMatter(fs.readFileSync(path.join(dir, file), "utf8"), where);
      for (const k of ["title", "order", "summary"]) if (!data[k]) fail(where, `chybí ${k} v hlavičce`);
      const sec = sections(body);
      for (const k of ["Výklad", "Příklady", "Procvičování", "Zápis do Vimmi"]) if (!sec[k]?.trim()) fail(where, `chybí sekce ## ${k}`);
      const exercises = blocks(sec["Procvičování"] ?? "")
        .filter((b) => b.kind === "uloha")
        .map((b) => parseExercise(b, where));
      if (exercises.length < 6) fail(where, `jen ${exercises.length} úloh (aspoň 6)`);
      const note = blocks(sec["Zápis do Vimmi"] ?? "").find((b) => b.kind === "zapis");
      if (!note) fail(where, "chybí blok :::zapis");
      topics.push({ slug: tslug, ...data, order: Number(data.order) || 99, sec, exercises, note: note?.text ?? "" });
    }
    topics.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
    subjects.push({ slug, ...meta.data, order: Number(meta.data.order) || 99, intro: meta.body.trim(), topics });
  }
  subjects.sort((a, b) => a.order - b.order);
  return subjects;
}

// ---------- page frame ----------

const ICON_SUN = `<svg class="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/></svg>`;
const ICON_MOON = `<svg class="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/></svg>`;
const LOGO = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 4h5l5 10 1.75-3.5h5L14 20h-4z" fill="currentColor"/><circle cx="18.38" cy="6.24" r="2.24" fill="#e8d68a"/></svg>`;

function page({ title, description, crumbs, body, canonical, wide = false }) {
  const trail = crumbs
    .map((c, i) => (i === crumbs.length - 1 ? `<li aria-current="page">${esc(c.label)}</li>` : `<li><a href="${c.href}">${esc(c.label)}</a></li>`))
    .join("");
  return `<!doctype html>
<html lang="cs">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="https://vimmi.space${canonical}">
<meta property="og:image" content="https://vimmi.space/share.jpg">
<link rel="canonical" href="https://vimmi.space${canonical}">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<meta name="theme-color" content="#1b2420">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Patrick+Hand&family=Inter:wght@400..600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/skola/skola.css">
<script>(function(){var t="dark";try{t=localStorage.getItem("vimmi-theme")||"dark"}catch(e){}document.documentElement.dataset.theme=t})()</script>
</head>
<body>
<a class="skip" href="#obsah">Přeskočit na obsah</a>
<header class="top">
  <div class="wrap${wide ? " wrap--wide" : ""} top__bar">
    <a class="brand" href="/">${LOGO}Vimmi</a>
    <a class="top__link" href="/skola/">Škola</a>
    <span class="grow"></span>
    <a class="top__link" href="/">Hlavní stránka</a>
    <button class="theme" type="button" data-theme-toggle aria-label="Přepnout světlý a tmavý režim">${ICON_SUN}${ICON_MOON}</button>
  </div>
</header>
<main id="obsah" class="wrap${wide ? " wrap--wide" : ""}">
<nav class="crumbs" aria-label="Drobečková navigace"><ol><li><a href="/">Vimmi</a></li>${trail}</ol></nav>
${body}
</main>
<footer class="foot">
  <div class="wrap${wide ? " wrap--wide" : ""}">
    <p>Témata podle <a href="https://prijimacky.cermat.cz/menu/specifikace-pozadavku-k-jpz.html">Specifikace požadavků CERMAT pro školní rok ${SCHOOL_YEAR}</a> (čtyřleté obory). Výklad i úlohy jsou vlastní, nejsou převzaté z testů CERMAT. Oficiální testy najdeš na <a href="https://prijimacky.cermat.cz/">prijimacky.cermat.cz</a>.</p>
    <p><a href="/">← Zpět na hlavní stránku Vimmi</a></p>
  </div>
</footer>
<script src="/skola/skola.js" defer></script>
</body>
</html>
`;
}

// ---------- pages ----------

function exerciseHtml(ex, i) {
  const q = md(ex.question);
  const explain = `<div class="ex__explain" hidden>${md(ex.explain)}</div>`;
  const head = `<p class="ex__num">Úloha ${i + 1}</p><div class="ex__q">${q}</div>`;
  if (ex.kind === "vyber") {
    const letters = "ABCDEFG";
    const opts = ex.options
      .map((o, k) => `<li><button type="button" class="opt" data-ok="${o.ok ? 1 : 0}"><span class="opt__l">${letters[k]}</span><span>${mdInline(o.text)}</span></button></li>`)
      .join("");
    return `<section class="ex" data-kind="vyber">${head}<ol class="opts">${opts}</ol>${explain}</section>`;
  }
  if (ex.kind === "ano-ne") {
    const rows = ex.options
      .map(
        (o) =>
          `<li class="yn" data-ok="${o.ok ? "A" : "N"}"><span class="yn__t">${mdInline(o.text)}</span><span class="yn__b"><button type="button" data-v="A">ANO</button><button type="button" data-v="N">NE</button></span></li>`,
      )
      .join("");
    return `<section class="ex" data-kind="ano-ne">${head}<ul class="yns">${rows}</ul>${explain}</section>`;
  }
  const accepted = esc(JSON.stringify(ex.answers));
  return `<section class="ex" data-kind="odpoved" data-answers="${accepted}">${head}<form class="open"><label class="sr" for="a${i}">Tvoje odpověď</label><input id="a${i}" autocomplete="off" inputmode="text" placeholder="Odpověď"><button type="submit">Zkontrolovat</button></form><p class="open__right" hidden>Správně: <b>${esc(ex.answers[0])}</b></p>${explain}</section>`;
}

/** Text in the practice section outside the exercise blocks (e.g. an article the exercises are about). */
function practiceIntro(topic) {
  const rest = (topic.sec["Procvičování"] ?? "").replace(/^:::\S+[ \t]*.*\n[\s\S]*?^:::[ \t]*$/gm, "").trim();
  return rest ? `<div class="practice__intro">${md(rest)}</div>` : "";
}

function topicPage(subject, topic, idx) {
  const prev = subject.topics[idx - 1];
  const next = subject.topics[idx + 1];
  const zapis = esc(topic.note);
  // Text with its own heading is an article the tasks are about (left column); a short note is an instruction (right).
  const intro = practiceIntro(topic);
  const article = /<h[2-4]/.test(intro) ? intro : "";
  const instruction = article ? "" : intro;
  const n = topic.exercises.length;
  const dots = topic.exercises.map((_, k) => `<button type="button" class="dot" data-dot="${k}" aria-label="Úloha ${k + 1}">${k + 1}</button>`).join("");
  const body = `
<article class="topic">
  <header class="topic__head">
    <p class="kicker">${esc(subject.title)} · téma ${idx + 1} z ${subject.topics.length}</p>
    <h1>${esc(topic.title)}</h1>
    <p class="lead">${esc(topic.summary)}</p>
    ${topic.cermat ? `<p class="cermat-note">${mdInline(topic.cermat)}</p>` : ""}
  </header>
  <div class="split">
    <div class="split__read">
      <section class="block"><h2>Výklad</h2>${md(topic.sec["Výklad"])}</section>
      <section class="block"><h2>Příklady</h2>${md(topic.sec["Příklady"])}</section>
      ${article ? `<section class="block read-text"><h2>Text k úlohám</h2>${article}</section>` : ""}
    </div>
    <aside class="split__practice" aria-label="Procvičování">
      <section class="block practice" data-practice>
        <div class="practice__head"><h2>Procvičování</h2><p class="score" data-score aria-live="polite">0 z ${n} hotovo</p></div>
        ${article ? `<p class="muted small-note">Úlohy jsou k textu vlevo (na telefonu nad úlohami).</p>` : ""}
        ${instruction ? `<div class="muted small-note">${instruction}</div>` : ""}
        ${topic.exercises.map(exerciseHtml).join("\n")}
        <p class="practice__end" data-end hidden></p>
        <nav class="ex-nav" aria-label="Úlohy">
          <button type="button" class="ghost" data-prev>← Zpět</button>
          <div class="dots">${dots}</div>
          <button type="button" class="ghost" data-next>Další →</button>
        </nav>
        <button type="button" class="ghost" data-reset>Zkusit znovu</button>
      </section>
    </aside>
  </div>
  <section class="block zapis">
    <h2>Zápis do Vimmi</h2>
    <p>Stručné zápisky k tématu. Zkopíruj je a vlož do Vimmi jako novou poznámku.</p>
    <div class="row"><button type="button" class="btn" data-show-zapis aria-expanded="false">Ukázat zápis do Vimmi</button><button type="button" class="ghost" data-copy hidden>Kopírovat</button><span class="copied" data-copied aria-live="polite"></span></div>
    <pre class="zapis__text" data-zapis hidden>${zapis}</pre>
  </section>
  <section class="block official">
    <h2>Oficiální testy</h2>
    <p>Úlohy na tohle téma najdeš ve všech minulých testech. Zadání, klíče správných řešení a průvodce řešením jsou na stránkách CERMAT:</p>
    <p><a class="btn btn--quiet" href="${esc(subject.tests)}">Testy z minulých let – ${esc(subject.title.toLowerCase())}</a></p>
  </section>
  <nav class="pager" aria-label="Další témata">
    ${prev ? `<a href="/skola/${subject.slug}/${prev.slug}/"><small>Předchozí</small>${esc(prev.title)}</a>` : "<span></span>"}
    ${next ? `<a class="next" href="/skola/${subject.slug}/${next.slug}/"><small>Další</small>${esc(next.title)}</a>` : `<a class="next" href="/skola/${subject.slug}/"><small>Hotovo</small>Všechna témata</a>`}
  </nav>
</article>`;
  return page({
    title: `${topic.title} – ${subject.title} na přijímačky | Vimmi`,
    description: `${topic.summary} Výklad, příklady a procvičování na přijímačky (CERMAT).`,
    crumbs: [
      { label: "Škola", href: "/skola/" },
      { label: subject.title, href: `/skola/${subject.slug}/` },
      { label: topic.title },
    ],
    canonical: `/skola/${subject.slug}/${topic.slug}/`,
    body,
    wide: true,
  });
}

function subjectPage(subject) {
  const list = subject.topics
    .map(
      (t, i) =>
        `<li><a class="tile tile--row" href="/skola/${subject.slug}/${t.slug}/"><span class="tile__n">${i + 1}</span><span><strong>${esc(t.title)}</strong><span class="muted">${esc(t.summary)}</span></span></a></li>`,
    )
    .join("");
  const body = `
<header class="hub__head">
  <h1>${esc(subject.title)}</h1>
  <p class="lead">${esc(subject.description)}</p>
</header>
<div class="facts">${md(subject.intro)}</div>
<h2 class="list-title">Témata</h2>
<ol class="topics">${list}</ol>
<section class="block official">
  <h2>Oficiální testy</h2>
  <p>Zadání, klíče správných řešení a komentovaná řešení z minulých let:</p>
  <p><a class="btn btn--quiet" href="${esc(subject.tests)}">Testy z minulých let – ${esc(subject.title.toLowerCase())}</a> <a class="btn btn--quiet" href="https://procvicprijimacky.cermat.cz/">Procvičování na webu CERMAT</a></p>
</section>`;
  return page({
    title: `${subject.title} na přijímačky (CERMAT) | Vimmi`,
    description: subject.description,
    crumbs: [{ label: "Škola", href: "/skola/" }, { label: subject.title }],
    canonical: `/skola/${subject.slug}/`,
    body,
  });
}

function hubPage(subjects) {
  const tiles = subjects
    .map(
      (s) =>
        `<li><a class="tile" href="/skola/${s.slug}/"><span class="tile__icon" aria-hidden="true">${esc(s.icon ?? "")}</span><strong>${esc(s.title)}</strong><span class="muted">${esc(s.description)}</span><span class="tile__meta">${s.topics.length} ${s.topics.length === 1 ? "téma" : s.topics.length < 5 ? "témata" : "témat"}</span></a></li>`,
    )
    .join("");
  const body = `
<header class="hub__head">
  <h1>Učení na přijímačky</h1>
  <p class="lead">Krátký výklad, příklady a procvičování ke všemu, co se zkouší u jednotné přijímací zkoušky CERMAT na čtyřleté obory. Pro žáky 9. tříd.</p>
</header>
<ul class="tiles">${tiles}</ul>
<section class="block how">
  <h2>Jak se učit</h2>
  <ol class="steps">
    <li><b>Projdi téma.</b> Výklad je krátký, příklady ukazují, na co si dát pozor.</li>
    <li><b>Procvič si úlohy.</b> Hned uvidíš, jestli máš pravdu, a proč.</li>
    <li><b>Ulož si zápis do Vimmi.</b> Tlačítko „Ukázat zápis do Vimmi“ ti dá zápisky, které si vložíš jako poznámku. Z poznámky ti Vimmi udělá kartičky na opakování.</li>
    <li><b>Zkus celý test.</b> Nakonec si pod časovým limitem vyzkoušej oficiální test z minulých let.</li>
  </ol>
</section>
<section class="block exam">
  <h2>Jak vypadá přijímací zkouška</h2>
  <ul>
    <li><b>Čeština:</b> 30 úloh, 50 bodů, 60 minut. Pomůcky jen psací potřeby.</li>
    <li><b>Matematika:</b> 16 úloh, 50 bodů, 70 minut. Psací a rýsovací potřeby, bez kalkulačky a tabulek.</li>
    <li>Úlohy jsou otevřené (napíšeš odpověď nebo postup) i uzavřené (vybereš A–E, ANO/NE, přiřazuješ).</li>
    <li>Termíny pro čtyřleté obory v roce 2027: 12. a 13. dubna, náhradní 29. a 30. dubna.</li>
  </ul>
  <p class="muted">Zdroj: <a href="https://prijimacky.cermat.cz/menu/jednotna-prijimaci-zkouska.html">prijimacky.cermat.cz</a> a testy 2025 a 2026. Termíny si vždy ověř na webu CERMAT.</p>
</section>`;
  return page({
    title: "Učení na CERMAT testy pro žáky | Vimmi",
    description: "Výklad, příklady a procvičování na jednotné přijímací zkoušky z češtiny a matematiky pro žáky 9. tříd.",
    crumbs: [{ label: "Škola" }],
    canonical: "/skola/",
    body,
  });
}

// ---------- run ----------

const subjects = readSubjects();
for (const s of subjects) for (const k of ["title", "description", "tests"]) if (!s[k]) fail(`${s.slug}/_predmet.md`, `chybí ${k}`);
if (errors.length) {
  console.error(`Obsah má ${errors.length} chyb:\n- ${errors.join("\n- ")}`);
  process.exit(1);
}
const count = subjects.reduce((n, s) => n + s.topics.length, 0);
if (CHECK_ONLY) {
  console.log(`Obsah v pořádku: ${subjects.length} předměty, ${count} témat.`);
  process.exit(0);
}

const write = (rel, html) => {
  const file = path.join(OUT, rel, "index.html");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, html);
};
// Remove pages of topics that no longer exist.
for (const s of fs.readdirSync(OUT)) {
  const dir = path.join(OUT, s);
  if (s.startsWith("_") || !fs.statSync(dir).isDirectory()) continue;
  const subject = subjects.find((x) => x.slug === s);
  if (!subject) {
    fs.rmSync(dir, { recursive: true });
    continue;
  }
  for (const t of fs.readdirSync(dir)) {
    if (fs.statSync(path.join(dir, t)).isDirectory() && !subject.topics.some((x) => x.slug === t)) fs.rmSync(path.join(dir, t), { recursive: true });
  }
}
write("", hubPage(subjects));
for (const s of subjects) {
  write(s.slug, subjectPage(s));
  s.topics.forEach((t, i) => write(path.join(s.slug, t.slug), topicPage(s, t, i)));
}
console.log(`Hotovo: ${subjects.length} předměty, ${count} témat → skola/`);
