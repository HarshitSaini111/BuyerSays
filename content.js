const PERCENTS = [10, 25, 50, 75, 100];
const VERSION = chrome.runtime.getManifest().version; // asked for now, because Chrome refuses it on open pages once the extension is updated
let shop; // the reader for this page, if it is about one product

// Tells how many reviews there are before you choose, and is used again when you do
let first = {};
function firstPage() {
  if (first.path !== location.pathname) {
    const mine = first = { path: location.pathname, page: patiently(shop.first).then(f => ({ ...f, total: f.total > 0 ? f.total : Infinity })) };
    mine.page.catch(() => { if (first === mine) first = {}; });
  }
  return first.page;
}
function readPage(all, note) {
  const reviews = evenly(all, howMany(percent(all.length), all.length));
  return { reviews, ...(shop.everyone?.() ?? { average: averageInMarkup() }), ownSummary: shop.ownSummary?.(), total: all.length,
    source: `${reviews.length < all.length ? `${reviews.length} of ` : ''}the ${all.length} reviews on this page${note ? `. ${note}` : ''}` };
}
async function readShop() {
  if (shop.onPage) return readPage(shop.onPage(), shop.note);
  let start;
  try { start = await firstPage(); } catch (e) {
    const shown = anyShop.onPage();
    if (!shown.length) throw e;
    console.warn('BuyerSays: reads only what the page shows,', e);
    return readPage(shown, `${shop.name} did not give the rest, so press the button again later for more`);
  }
  const { reviews, ratings, average, total, notes } = start, share = howMany(percent(total), total), goal = shop.whole ? howMany(100, total) : share;
  const stars = reviews.length && shop.topicStars ? shop.topicStars().catch(e => { console.warn('BuyerSays: no stars by topic,', e); return []; }) : [];
  const apart = shop.byStars && ratings && goal < total; // each star is read on its own, so the first page would count twice
  const found = new Map(apart ? [] : reviews.map(r => [r.id, r])), used = new Set(apart ? [] : [shop.firstList ?? 'most helpful']);
  let queue = reviews.length ? shop.rest(start, goal) : [], failed;
  // At most ten pages at a time, to stay easy on the shop
  while (queue.length && !failed && found.size < goal) {
    const ended = new Set();
    await Promise.all(queue.splice(0, Math.min(shop.together ?? 10, Math.ceil((goal - found.size) / shop.perPage))).map(async ({ name, list, load }) => {
      try {
        const page = await patiently(load);
        for (const r of page) if (!found.has(r.id)) { found.set(r.id, r); used.add(name); }
        if (!page.length) ended.add(list);
      } catch (e) { failed = e; }
    }));
    queue = queue.filter(q => !ended.has(q.list));
  }
  if (failed) console.warn('BuyerSays: stopped early,', failed);
  const read = shop.whole ? evenly([...found.values()], share) : [...found.values()].slice(0, goal);
  const source = read.length >= total ? `all ${read.length} reviews`
    : `${read.length.toLocaleString('en-IN')}${total === Infinity ? '' : ` of ${total.toLocaleString('en-IN')}`} reviews: ${[...used].join(', ')}`
      + (used.has(EXTREMES) ? '. Complaints are counted more than usual here' : '')
      + (shop.note ? `. ${shop.note}` : '')
      + (!failed && read.length < share ? (apart ? '. Buyers wrote fewer reviews for some of the stars' : `. ${shop.name} shows no more than these`) : '');
  return { reviews: read, ratings, average, total, failed, source, notes, stars: await stars };
}

const host = document.createElement('div');
const root = host.attachShadow({ mode: 'open' });
const sheet = new CSSStyleSheet();
sheet.replaceSync(`
  /* !important, because a shop's own rules for every div would win otherwise */
  :host { all: initial !important; position: fixed !important; right: 20px !important; bottom: 20px !important; z-index: 2147483647 !important; font: 15px/1.5 system-ui, sans-serif !important; color: #17211b !important; }
  * { box-sizing: border-box; }
  button { font: 600 15px/1 system-ui, sans-serif; border: 0; border-radius: 6px; padding: 13px 16px; cursor: pointer; background: #17211b; color: #fff; }
  button:disabled { cursor: default; }
  :focus-visible { outline: 3px solid #2f6fed; outline-offset: 2px; }
  .start { display: flex; background: #17211b; border-radius: 8px; box-shadow: 0 6px 20px rgb(0 0 0 / .28); }
  .start select { border-right: 1px solid #4c5751; border-radius: 8px 0 0 8px; }
  .open:disabled::before { content: ''; display: inline-block; width: 12px; height: 12px; margin-right: 10px; vertical-align: -1px; border: 2px solid #ffffff55; border-top-color: #fff; border-radius: 50%; animation: turn .8s linear infinite; }
  @keyframes turn { to { transform: rotate(1turn); } }
  @media (prefers-reduced-motion: reduce) { .open:disabled::before { animation-duration: 4s; } }
  select { font: 600 15px/1 system-ui, sans-serif; padding: 0 12px; border: 0; border-radius: 6px; background: #17211b; color: #fff; cursor: pointer; }
  .card { width: min(560px, calc(100vw - 40px)); max-height: min(900px, calc(100vh - 40px)); display: flex; flex-direction: column; background: #fff; border-radius: 10px; box-shadow: 0 14px 44px rgb(0 0 0 / .3); overflow: hidden; }
  header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; padding: 12px 20px 0; }
  .brand { margin: 0; font-size: 13px; font-weight: 600; color: #55605a; }
  h2 { flex-basis: 100%; font-size: 21px; line-height: 1.25; margin: 4px 0 0; font-weight: 700; text-wrap: balance; }
  .close { background: none; color: inherit; padding: 8px; margin-right: -8px; font-size: 14px; }
  .scroll { overflow-y: scroll; padding: 0 12px 18px 20px; }
  /* macOS hides scroll bars, and then nothing shows that there is more below */
  .scroll::-webkit-scrollbar { width: 8px; }
  .scroll::-webkit-scrollbar-thumb { background: #a9b3ad; border-radius: 4px; }
  p { margin: 8px 0 0; }
  h3 { font-size: 16px; margin: 20px 0 2px; }
  h3.bad, .bad { color: #b3261e; } h3.good, .good { color: #14693a; } .none { color: #6c7771; }
  ul { margin: 0; padding: 0; list-style: none; }
  /* The topic in its own column, so the quotes line up and are quick to scan */
  li { display: grid; grid-template-columns: 100px 1fr; gap: 12px; align-items: baseline; padding: 7px 0; border-top: 1px solid #e4e9e6; overflow-wrap: anywhere; }
  .topic li { grid-template-columns: 32px 1fr; }
  @media (max-width: 480px) { li { grid-template-columns: 1fr; gap: 0; } }
  li:first-child { border-top: 0; }
  li span { color: #55605a; font-size: 13px; }
  .note { font-size: 13px; color: #55605a; }
  .all { margin-top: 18px; border-top: 1px solid #dfe4e1; }
  .all > summary { cursor: pointer; padding: 12px 0; font-weight: 600; }
  .topic { border-top: 1px solid #e4e9e6; }
  .topic > summary { cursor: pointer; padding: 9px 0; list-style: none; display: grid; grid-template-columns: 1fr auto auto; gap: 14px; font-variant-numeric: tabular-nums; }
  .topic > summary::-webkit-details-marker { display: none; }
  .topic > summary b::before { content: '▸'; display: inline-block; width: 18px; }
  .topic[open] > summary b::before { content: '▾'; }
  .topic > summary:hover { background: #f3f6f4; }
  .topic ul { padding: 0 0 8px 14px; }
  footer { display: flex; gap: 8px; padding: 14px 20px; border-top: 1px solid #dfe4e1; }
  footer button { flex: 1; padding: 13px 8px; }
  footer select { background: #e6ebe8; color: inherit; }
`);
root.adoptedStyleSheets = [sheet];

const el = (tag, className = '', text = '') => Object.assign(document.createElement(tag), { className, textContent: text });
const button = (text, className, onclick) => Object.assign(el('button', className, text), { onclick });

// The share of the reviews to read, remembered for next time
const howMany = (percent, total) => Math.ceil(Math.min(total, MAX) * percent / 100);
// What you pick holds for this product. Before that, a share that comes to fewer than 50 reviews is raised, because so few say too little.
let chosen = {};
function percent(total) {
  if (chosen.path === location.pathname) return chosen.percent;
  if (shop.onPage) return 100; // these are in the page already, so reading them all costs nothing
  const saved = Number(localStorage.getItem('buyersays-percent')) || 25;
  return PERCENTS.find(p => p >= saved && howMany(p, total) >= 50) ?? 100;
}
function percentPicker(total, onchange) {
  const select = el('select');
  select.setAttribute('aria-label', 'Share of the reviews to read');
  select.title = `Share of the reviews to read. At most ${MAX.toLocaleString('en-IN')} are read, because shops give out no more.`;
  select.append(...PERCENTS.map(p => new Option(`${p}%`, p)));
  select.value = percent(total);
  select.onchange = () => {
    chosen = { path: location.pathname, percent: Number(select.value) };
    localStorage.setItem('buyersays-percent', select.value);
    onchange?.();
  };
  return select;
}
// Every so many of a list, for a list that puts the happy reviews first
const evenly = (list, n) => n >= list.length ? list : Array.from({ length: n }, (_, i) => list[Math.floor((i + .5) * list.length / n)]);
function status(text) { const b = root.querySelector('.open'); if (b) b.textContent = text; }
function quotes(list) {
  const ul = el('ul');
  for (const q of list) {
    const li = el('li');
    li.append(el('span', '', `${q.topic ? q.topic + ', ' : ''}${q.stars}★`), q.quote);
    ul.append(li);
  }
  return ul;
}

// What opens near the bottom edge would be out of sight, so bring it up
function folding(className) {
  const d = el('details', className);
  d.ontoggle = () => { if (d.open) d.scrollIntoView({ block: 'start' }); };
  return d;
}

function showSummary({ reviews, ratings, average, total, failed, source, stars = [], notes = [], ownSummary }) {
  const result = sumUp(reviews, ratings, average);
  const { title, story, later, problems, praise } = summarise(result);
  const card = el('section', 'card');
  card.setAttribute('aria-label', 'Summary of the reviews');
  const header = el('header');
  header.append(el('p', 'brand', 'BuyerSays'), button('Close', 'close', () => { place(); root.querySelector('.open')?.focus(); }), el('h2', '', title));

  const scroll = el('div', 'scroll');
  scroll.append(el('p', '', story));
  if (ownSummary) scroll.append(el('p', 'note', `${shop.name}'s own summary of all its reviews: ${ownSummary}`));
  for (const n of notes) scroll.append(el('p', 'note', n));
  if (stars.length) scroll.append(el('p', 'note', `Flipkart's rating by topic: ${stars.join(', ')}`));
  scroll.append(el('h3', 'bad', 'Problems buyers had'), problems.length ? quotes(problems) : el('p', 'none', 'No one describes a problem in these reviews.'),
    el('h3', 'good', 'What they liked'), praise.length ? quotes(praise) : el('p', 'none', 'No one says what exactly they liked.'));
  if (later.length) scroll.append(el('h3', '', 'After using it for a while'), quotes(later));
  if (result.topics.length) {
    const all = folding('all');
    all.append(el('summary', '', 'All counts and quotes'));
    for (const t of result.topics) {
      const d = folding('topic'), s = el('summary');
      s.append(el('b', '', t.name), el('span', t.good.length ? 'good' : 'none', `${t.good.length} happy`),
        el('span', t.bad.length ? 'bad' : 'none', `${t.bad.length} unhappy`));
      d.append(s, quotes([...t.bad, ...t.good]));
      all.append(d);
    }
    scroll.append(all);
  }
  scroll.append(el('p', 'note', `From ${source}. Made by matching words, so it can misread some.${failed ? ` ${shop.name} stopped answering before the rest could be read.` : ''} BuyerSays ${VERSION}`));

  const footer = el('footer');
  footer.append(percentPicker(total, () => { place(); root.querySelector('.open').click(); }));
  footer.append(button('Copy for an AI', '', async e => {
    const b = e.currentTarget;
    const prompt = 'Summarise these product reviews for someone deciding whether to buy. List what buyers like, what they complain about, and who should avoid it. Use only what the reviews say.\n\n'
      + reviews.filter(r => r.text.trim()).map(r => `${r.stars}/5: ${r.text.replace(/\s+/g, ' ')}`).join('\n');
    try { await navigator.clipboard.writeText(prompt); b.textContent = 'Copied, now paste it'; } catch { b.textContent = 'Could not copy'; }
  }));
  card.append(header, scroll, footer);
  root.replaceChildren(card);
  root.querySelector('.close').focus();
}

// A shop may know the stars although nobody wrote anything
function noWords({ ratings }) {
  const all = ratings?.reduce((a, b) => a + b, 0);
  return all ? `No written reviews, but ${Math.round((ratings[3] + ratings[4]) / all * 100)}% of ${all.toLocaleString('en-IN')} buyers gave 4 or 5 stars` : 'No written reviews for this product yet';
}
async function start(e) {
  const b = e.currentTarget, page = location.pathname;
  b.disabled = true;
  root.querySelector('.start select')?.remove();
  status('Loading');
  try {
    if (shop.onPage) shop = shopHere() ?? shop; // the reviews may have come from another place by now
    const read = await readShop();
    if (page !== location.pathname) return; // you moved to another product meanwhile
    // Stars without a word would make a summary that says nothing
    if (read.reviews.some(r => r.text.trim())) return showSummary(read);
    if (shop.onPage && read.reviews.length) throw new Error(`found ${read.reviews.length} reviews but not their text`);
    status(shop.onPage ? 'No reviews on this page. Open them, then try again' : noWords(read));
  } catch (error) {
    console.warn('BuyerSays:', error);
    status(shop.onPage ? 'Could not read these reviews, try again' : `${shop.name} is not answering, try again`);
  }
  b.disabled = false;
}

// The button shows only on pages about one product
function place() {
  shop = shopHere();
  root.replaceChildren();
  if (!shop) return host.remove();
  document.documentElement.append(host);
  const box = el('div', 'start');
  const picker = percentPicker(MAX);
  box.append(picker);
  // The number of reviews, which decides the share picked for you, is known only after the shop has answered
  if (!shop.onPage) firstPage().then(({ total }) => { picker.value = percent(total); }, () => {});
  box.append(button('Sum up the reviews', 'open', start));
  root.append(box);
}
let path, looks;
function look() {
  if (path !== location.pathname) { path = location.pathname; looks = 0; place(); }
  // Shops draw their pages late, but this runs on every site, so it stops looking after 15 seconds
  else if (!shop && ++looks < 15) place();
}
look();
setInterval(look, 1000);
