const MAX = 2000; // 100% never means more, because even Flipkart gives out only about 1,900 for a product with lakhs of reviews
// One reader per shop. A shop has:
//   here()        is this a page about one product
//   first()       the first reviews, plus how many there are (total) and how many buyers gave 1 to 5 stars (ratings)
//   rest(first)   every further page as { name, list, load }, in the order to read them; none for a shop read from the page itself
async function get(url, options) {
  const answer = await fetch(url, { ...options, signal: AbortSignal.timeout(20000) });
  if (answer.ok) return answer;
  // A shop that says no means it, one that is busy may answer in a moment
  throw Object.assign(new Error(`${location.hostname} answered ${answer.status}`), { final: answer.status < 500 && ![408, 429].includes(answer.status) });
}
async function patiently(task) {
  for (const wait of [500, 2000, 4000]) {
    try { return await task(); } catch (e) { if (e.final) throw e; }
    await new Promise(r => setTimeout(r, wait));
  }
  return task();
}

// Every Flipkart review page carries its reviews as data, so they can be read without opening or scrolling anything
async function flipkartData(kind, query) {
  const url = new URL(location.pathname.replace(/\/(p|product-reviews)\/itm/, `/${kind}/itm`), location.origin);
  const pid = new URLSearchParams(location.search).get('pid');
  if (pid) url.searchParams.set('pid', pid);
  for (const key in query) url.searchParams.set(key, query[key]);
  const script = (await (await get(url)).text()).match(/<script[^>]*id="is_script"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (!script) throw new Error('Flipkart changed its review page');
  return JSON.parse(script.slice(script.indexOf('{'), script.lastIndexOf('}') + 1));
}
// Flipkart's own stars for "Sound Quality" and so on, which count far more buyers than the reviews that can be read
async function topicStars() {
  const pr = (await flipkartData('p')).multiWidgetState?.pageDataResponse?.pageContext?.fdpEventTracking?.events?.psi?.pr;
  return (pr?.parameterRating ?? []).filter(t => Number(t.rating) > 0).map(t => `${t.parameter} ${t.rating}★`);
}
async function flipkartPage(page, query) {
  const data = await flipkartData('product-reviews', { ...query, page });
  const reviews = [], topics = [];
  let ratings, total; // how many buyers gave 1, 2, 3, 4 and 5 stars, and how many wrote a review
  (function walk(value) {
    if (!value || typeof value !== 'object') return;
    if (value.type === 'UgcRatingValue' && value.histogram?.length === 5) { ratings ??= value.histogram; total ??= value.reviewCount; }
    if (value.type === 'UgcAspectTabValue' && value.id !== 'overall') topics.push(value.id);
    if (value.type === 'ProductReviewValue' || value.type === 'UgcAspectReviewValue') reviews.push({ id: value.id, stars: value.rating, text: value.text ?? '' });
    else Object.values(value).forEach(walk);
  })(data);
  return { reviews, ratings, total: total || Infinity, topics };
}
const flipkart = {
  name: 'Flipkart', perPage: 10,
  here: () => /\/(p|product-reviews)\/itm/.test(location.pathname),
  first: () => flipkartPage(1),
  rest({ topics }) {
    // No list goes past 200 reviews, so larger amounts read more lists. Lists of one kind take turns, so no topic is read more than the others.
    const pages = (name, ...lists) => Array.from({ length: 20 }, (_, i) => lists.map(list => ({ name, list, load: async () => (await flipkartPage(i + 1, list)).reviews }))).flat();
    const byTopic = more => topics.map(aid => ({ aid, ...more })), extremes = ['NEGATIVE_FIRST', 'POSITIVE_FIRST'].map(sortOrder => ({ sortOrder }));
    return [...pages('most helpful', {}).slice(1), ...pages('latest', { sortOrder: 'MOST_RECENT' }),
      ...pages('by topic', ...byTopic()), ...pages('by topic', ...byTopic({ sortOrder: 'MOST_RECENT' })),
      ...pages(EXTREMES, ...extremes), ...pages(EXTREMES, ...extremes.flatMap(byTopic))];
  },
  topicStars,
};
const EXTREMES = 'most negative and most positive';

// Shops put their data in the page as "window.NAME = {...}"
async function pageData(name) {
  const page = new DOMParser().parseFromString(await (await get(location.pathname + location.search)).text(), 'text/html');
  const script = [...page.scripts].map(s => s.textContent).find(s => s.includes(name + ' =') || s.includes(name + '='));
  if (!script) throw new Error(`${location.hostname} changed its product page`);
  const start = script.indexOf('{', script.indexOf(name));
  return JSON.parse(script.slice(start, script.lastIndexOf('}') + 1));
}
const oneToFive = countOf => [1, 2, 3, 4, 5].map(n => Number(countOf(n) ?? 0));
// The average of all buyers, which shops list for search engines
function averageInMarkup() {
  let found;
  const walk = v => {
    if (!v || typeof v !== 'object' || found) return;
    const a = v.aggregateRating, stars = Number(a?.ratingValue), count = Number(a?.ratingCount ?? a?.reviewCount);
    if (stars >= 1 && stars <= 5 && count && Number(a.bestRating ?? 5) === 5) found = { stars, count };
    else Object.values(v).forEach(walk);
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) try { walk(JSON.parse(s.textContent)); } catch { /* some shops write it wrong */ }
  return found;
}
// Page 2, 3, 4 ... of one list
const following = (total, perPage, load, name = 'most helpful') => Array.from({ length: Math.min(Math.ceil(total / perPage), MAX / perPage) }, (_, i) => ({ name, list: load, load: () => load(i + 2) }));

// Some shops list every 5 star review before the first 1 star one, so the start of the list would make any product look good.
// This reads each star's own list instead, in the same proportion as all buyers gave those stars.
function fairly({ total, ratings }, goal, perPage, load) {
  if (!ratings || goal >= total) return following(total, perPage, page => load(page, 0));
  const all = ratings.reduce((a, b) => a + b, 0);
  return ratings.flatMap((count, i) => {
    const need = Math.ceil(goal * count / all), pages = Math.ceil(need / perPage);
    return Array.from({ length: pages }, (_, p) => ({ name: 'a fair share of each star', list: i, turn: (p + .5) / pages,
      load: async () => (await load(p + 1, i + 1)).slice(0, need - p * perPage) }));
  }).sort((a, b) => a.turn - b.turn);
}

const myntraId = () => location.pathname.match(/\/(\d{5,})(?:\/buy)?\/?$/)?.[1];
const myntraPage = async (page, star = 0) => (await (await get(`/gateway/v1/reviews/product/${myntraId()}?size=12&sort=0&rating=${star}&page=${page}&includeMetaData=true`)).json())
  .reviews.map(r => ({ id: r.id, stars: r.userRating, text: r.review ?? '' }));
const myntra = {
  name: 'Myntra', byStars: true, perPage: 12,
  here: () => !!myntraId(),
  async first() {
    const [reviews, data] = await Promise.all([myntraPage(1), pageData('window.__myx')]);
    const all = data.pdpData?.ratings;
    return { reviews, total: Number(all?.reviewInfo?.reviewsCount), ratings: all?.ratingInfo && oneToFive(n => all.ratingInfo.find(r => r.rating === n)?.count) };
  },
  rest: (first, goal) => fairly(first, goal, 12, myntraPage),
};

const nykaaId = () => location.pathname.match(/\/(?:p|reviews)\/(\d+)/)?.[1];
const nykaaPage = async (page, star) => ((await (await get(`/gateway-api/products/${nykaaId()}/reviews?pageNo=${page}&sortBy=MOST_HELPFUL&filters=${star ? `STAR_${star}` : 'DEFAULT'}&domain=nykaa&size=50`)).json())
  .response?.reviewData ?? []).map(r => ({ id: r.id, stars: r.rating, text: r.description ?? '' }));
const nykaa = {
  name: 'Nykaa', byStars: true, perPage: 50,
  here: () => !!nykaaId(),
  async first() {
    const [reviews, data] = await Promise.all([nykaaPage(1), pageData('window.__PRELOADED_STATE__')]);
    const product = data.productPage?.product;
    return { reviews, total: Number(product?.reviewCount), ratings: product?.reviewSplitUp && oneToFive(n => product.reviewSplitUp.find(r => r.id === n)?.count) };
  },
  rest: (first, goal) => fairly(first, goal, 50, nykaaPage),
};

const meeshoId = () => location.pathname.match(/\/p\/(\w+)/)?.[1];
const meeshoPage = async cursor => (await (await get('/api/v1/products/review_summary', { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ product_id: meeshoId(), limit: 100, type: 'all', cursor }) })).json()).payload;
const meeshoReviews = ({ data }) => (data.reviews ?? []).map(r => ({ id: r.review_id, stars: r.rating, text: r.comments ?? '' }));
const meesho = {
  name: 'Meesho', perPage: 100, together: 1, // each answer tells where the next one starts
  whole: true, // it lists happy reviews first and cannot list one star alone, so everything it gives is read and the share is taken evenly from it
  note: 'Meesho gives out very few unhappy reviews, so trust the star share more than the lists',
  here: () => !!meeshoId(),
  async first() {
    const page = await meeshoPage('');
    return { reviews: meeshoReviews(page), total: page.data.review_count, ratings: page.data.rating_count_map && oneToFive(n => page.data.rating_count_map[n]), cursor: page.cursor };
  },
  rest({ total, cursor }) {
    const load = async () => {
      if (!cursor) return [];
      const page = await meeshoPage(cursor);
      cursor = page.cursor;
      return meeshoReviews(page);
    };
    return following(total, 100, load);
  },
};

const ajioId = () => location.pathname.match(/\/p\/(\w+)/)?.[1];
const ajioPage = async page => (await (await get('/api/ratings/allReviews', { method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ rating: [], reviewWithPhotos: false, verifiedPurchase: false, sortBy: 'createdOn', skuId: ajioId(), pageNumber: page }) })).json()).reviewData ?? {};
const ajioReviews = data => (data.productReviews ?? []).map(r => ({ id: r.reviewId, stars: r.rating, text: r.reviewText ?? '' }));
// Ajio has written reviews but does not show them on its page
const ajio = {
  name: 'Ajio', firstList: 'latest', perPage: 20,
  here: () => !!ajioId(),
  async first() {
    const [page, data] = await Promise.all([ajioPage(1), pageData('window.__PRELOADED_STATE__')]);
    const all = data.product?.productDetails?.ratingsResponse, given = all?.aggregateRating;
    // What buyers ticked about the fit and the quality
    const notes = (all?.subRatings ?? []).map(({ productAttribute, attributeRatings }) => `${productAttribute} ${attributeRatings.map(a => `${a.text} ${a.percentageRating.replace(' ', '')}`).join(', ')}`);
    return { reviews: ajioReviews(page), total: page.totalReviews, notes, ratings: given && oneToFive(n => given[`numUser${n}StarRatings`]) };
  },
  rest: ({ total }) => following(total, 20, async page => ajioReviews(await ajioPage(page)), 'latest'),
};

// Its "helpful" order is all the 5 stars first and the 1 stars last, so the latest are fairer
async function snapdealPage(page) {
  const html = new DOMParser().parseFromString(await (await get(`${location.pathname.match(/^\/product\/[^/]+\/\d+/)[0]}/reviews?page=${page}&sortBy=RECENCY`)).text(), 'text/html');
  const reviews = [...html.querySelectorAll('.commentlist[id$="_reviewDiv"]')].map(card => ({
    id: card.id, stars: card.querySelectorAll('.rating .active').length, text: card.querySelector('.user-review p')?.textContent.trim() ?? '' }));
  return { reviews, total: Number(html.body.textContent.match(/(\d+)\s+Reviews/)?.[1]) };
}
const snapdeal = {
  name: 'Snapdeal', firstList: 'latest', perPage: 10,
  here: () => /^\/product\/[^/]+\/\d+/.test(location.pathname),
  first: async () => ({ ...await snapdealPage(1), average: averageInMarkup() }),
  rest: ({ total }) => following(total, 10, async page => (await snapdealPage(page)).reviews, 'latest'),
};

// Judge.me shows the reviews on a great many brands' own shops
const judgeWidget = () => document.querySelector('.jdgm-widget[data-id]:not(.jdgm-preview-badge)');
async function judgePage(page) {
  const shop = document.documentElement.innerHTML.match(/[\w-]+\.myshopify\.com/)?.[0];
  const data = await (await get(`https://judge.me/reviews/reviews_for_widget?${new URLSearchParams({ url: shop, shop_domain: shop, platform: 'shopify', page, per_page: 30, product_id: judgeWidget().dataset.id })}`)).json();
  const reviews = [...new DOMParser().parseFromString(data.html, 'text/html').querySelectorAll('.jdgm-rev')].map(r => ({
    id: r.dataset.reviewId, stars: Number(r.querySelector('[data-score]')?.dataset.score), text: r.querySelector('.jdgm-rev__body')?.textContent.trim() ?? '' }));
  return { reviews, total: data.total_count };
}
const judgeme = {
  name: 'This shop', perPage: 30,
  here: () => !!judgeWidget(),
  async first() {
    const rows = [...document.querySelectorAll('.jdgm-histogram__row[data-rating]')];
    const ratings = oneToFive(n => rows.find(r => r.dataset.rating === String(n))?.dataset.frequency);
    return { ...await judgePage(1), ratings: ratings.some(Boolean) ? ratings : undefined, average: ratings.some(Boolean) ? undefined : averageInMarkup() };
  },
  rest: ({ total }) => following(total, 30, async page => (await judgePage(page)).reviews),
};

// What an element says. Chrome gives no innerText for parts of the page not scrolled to yet, so those are read from the markup.
function textOf(e) {
  const seen = e?.innerText?.trim();
  if (seen || !e) return seen ?? '';
  const copy = e.cloneNode(true);
  copy.querySelectorAll('script, style, noscript, template').forEach(x => x.remove());
  copy.querySelectorAll('br, p, div, li, h1, h2, h3, h4, h5, h6, [data-hook]').forEach(x => { x.before('\n'); x.after('\n'); });
  return copy.textContent.split('\n').map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
}

// shortcut: Amazon shows about eight reviews on the product page and keeps the rest behind sign-in, so only those eight are read. Its own star chart covers every buyer
const amazon = {
  name: 'Amazon', note: 'Amazon shows no more than these without signing in',
  here: () => !!document.querySelector('[data-hook="review"]'),
  onPage: () => [...document.querySelectorAll('[data-hook="review"]')].map(card => {
    const get = names => textOf(card.querySelector(names.map(n => `[data-hook="${n}"]`).join()));
    const stars = card.querySelector('[data-hook*="review-star-rating"]')?.textContent ?? '';
    const title = get(['review-title', 'reviewTitle']).replace(/^[\d.]+ out of 5 stars\s*/i, '');
    const body = get(['review-body', 'reviewBody', 'reviewText', 'review-collapsed']).replace(/\s*Read more$/i, '');
    return { stars: parseFloat(stars), text: body ? `${title.includes(' ') ? title : ''}\n${body}` : reviewText(card) }; // a title of one word, like "Bad", tells nothing
  }).filter(r => r.stars),
  everyone() {
    const count = Number(document.querySelector('#acrCustomerReviewText')?.textContent.replace(/\D/g, ''));
    const stars = parseFloat(document.querySelector('#acrPopover')?.title || document.querySelector('[data-hook="rating-out-of-text"]')?.textContent);
    const rows = [...document.querySelectorAll('[aria-label*="percent of reviews have"]')].map(e => e.getAttribute('aria-label').match(/(\d+) percent of reviews have (\d)/) ?? []);
    const shares = oneToFive(n => rows.find(r => Number(r[2]) === n)?.[1]), sum = shares.reduce((a, b) => a + b, 0);
    if (!count) return {};
    return sum > 90 && sum < 110 ? { ratings: shares.map(s => count * s / sum) } : stars ? { average: { stars, count } } : {};
  },
  // The paragraph Amazon's own AI writes from the text of all the reviews
  ownSummary() {
    let box = [...document.querySelectorAll('h2, h3, h4, span')].find(e => /^\s*Customers say\s*$/i.test(e.textContent));
    for (let up = 0; box && up < 4; box = box.parentElement, up++) {
      const said = [...box.querySelectorAll('p, span')].map(textOf).find(t => t.length > 80 && t.length < 1500);
      if (said) return said.replace(/^Customers say\s*/i, '');
    }
  },
};

// ---- Any other shop: find what looks like reviews on the page ----

// The stars an element shows: "4 out of 5", data-rating="4", "4.0", "4 ★", "★★★★☆", 4 of 5 icons lit, or a bar 80% wide
function starsIn(e) {
  for (const { name, value } of e.attributes) {
    if (/^(aria-label|title|alt)$/.test(name)) { const m = value.match(/\b([0-5](?:\.\d+)?)\s*(?:out of|of|\/)\s*5\b|\brat(?:ed|ing)\D{0,4}([0-5](?:\.\d+)?)|^\s*([0-5](?:\.\d+)?)\s*stars?\b/i); if (m) return Number(m[1] ?? m[2] ?? m[3]); }
    if (/^data-.*(rating|score|stars?)$/.test(name) && /^[0-5](\.\d+)?$/.test(value)) return Number(value);
  }
  if (!e.childElementCount) {
    const text = e.textContent.trim();
    if (/^[★☆✩⭐]{5}$/u.test(text)) return [...text].filter(c => c === '★' || c === '⭐').length;
    const m = text.match(/^\(?([1-5](?:\.\d)?)\)?\s*(★|⭐|\/\s*5|stars?)?\s*\|?$/i);
    if (m && (m[2] || /\.|\(/.test(text))) return Number(m[1]);
    if (/star|rating/i.test(e.getAttribute('class')) && /%$/.test(e.style?.width)) return Math.round(parseFloat(e.style.width) / 20);
  } else if (e.childElementCount === 5 && new Set([...e.children].map(c => c.tagName)).size === 1) {
    const kinds = [...e.children].map(c => c.outerHTML);
    const lit = kinds.filter(k => /class="[^"]*\b[\w-]*(active|fill|full|checked|selected|yellow|gold)/i.test(k) && !/class="[^"]*\b[\w-]*(inactive|unfill|empty|unchecked|outline|gr[ae]y)/i.test(k)).length;
    if (lit && /star|rating/i.test(e.outerHTML)) return lit;
  }
}
const PRICE = /[₹$€£]\s?\d|\bRs\.?\s?\d/;
const DATE = /\b\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}\b|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s+'?\d{1,4}|\b(?:a|an|\d+)\s+(?:day|week|month|year)s?\s+ago\b|\b\d{4}-\d{2}-\d{2}/i;
const REVIEWISH = /\b(?:verified|certified|helpful|reviewed|posted on)\b/i;
function reviewText(card) {
  return textOf(card).split('\n').map(l => l.trim()).filter(l => {
    const words = l.split(/\s+/).length;
    if (!/\p{L}/u.test(l) || (words < 9 && (DATE.test(l) || REVIEWISH.test(l) || /^(?:read|show|view) (?:more|less)|^(?:report|share|reply|like)\b|out of 5/i.test(l)))) return false;
    return words > 3 || mood(l); // a line of one to three words with no opinion is the buyer's name
  }).join('\n');
}
function reviewsOnPage() {
  const cards = new Map(), marks = [...document.body.querySelectorAll('*')].filter(e => starsIn(e) !== undefined);
  for (const mark of marks) {
    // The review is the smallest box around the stars that has a box of the same kind beside it, also with stars in it
    for (let box = mark, up = 0; box.parentElement && box !== document.body && up < 10; box = box.parentElement, up++) {
      const kind = e => e.tagName + e.classList[0];
      if (![...box.parentElement.children].some(e => e !== box && kind(e) === kind(box) && marks.some(m => e.contains(m)))) continue;
      const text = textOf(box);
      if (PRICE.test(text) || !(DATE.test(text) || REVIEWISH.test(text)) || text.length > 5000) continue;
      if (!cards.has(box) && starsIn(mark) >= 1) cards.set(box, { stars: starsIn(mark), text: reviewText(box) });
      break;
    }
  }
  return [...cards.values()];
}
// Many shops list some reviews in the page for search engines
function reviewsInMarkup() {
  const found = [];
  const walk = v => {
    if (!v || typeof v !== 'object') return;
    if (/^Review$/.test(v['@type'])) found.push({ stars: Number(v.reviewRating?.ratingValue), text: String(v.reviewBody ?? v.description ?? '') });
    else Object.values(v).forEach(walk);
  };
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) try { walk(JSON.parse(s.textContent)); } catch { /* some shops write it wrong */ }
  for (const r of document.querySelectorAll('[itemprop="review"], [itemprop="reviews"]')) {
    const rating = r.querySelector('[itemprop="ratingValue"]');
    found.push({ stars: Number(rating?.getAttribute('content') ?? rating?.textContent), text: r.querySelector('[itemprop="reviewBody"], [itemprop="description"]')?.textContent.trim() ?? '' });
  }
  return found.filter(r => r.stars >= 1 && r.stars <= 5);
}
// shortcut: other shops give only the reviews already drawn on the page; add a reader of its own for a shop where that is too little
const anyShop = {
  name: 'This shop',
  here() {
    if (document.querySelector('meta[property="og:type"][content*="product"], [itemtype*="schema.org/Product"]')) return true;
    if ([...document.querySelectorAll('script[type="application/ld+json"]')].some(s => /"@type"\s*:\s*\[?\s*"Product(?:Group)?"/.test(s.textContent) && /"offers"/.test(s.textContent) && !/"ItemList"/.test(s.textContent))) return true;
    return /\/(?:products?|p|dp|pd|item|itm|buy)\/[^/]/.test(location.pathname)
      && [...document.querySelectorAll('button, [role="button"], input[type="submit"], a')].some(b => /^\s*(?:add to (?:cart|bag|basket)|buy (?:it )?now)\s*$/i.test(b.value || b.textContent));
  },
  onPage() {
    const drawn = reviewsOnPage(), listed = reviewsInMarkup();
    return drawn.length >= listed.length ? drawn : listed;
  },
};

const BIG = { 'flipkart.com': flipkart, 'myntra.com': myntra, 'nykaa.com': nykaa, 'meesho.com': meesho, 'snapdeal.com': snapdeal, 'ajio.com': ajio, 'amazon.in': amazon, 'amazon.com': amazon };
const big = Object.entries(BIG).find(([domain]) => location.hostname === domain || location.hostname.endsWith('.' + domain))?.[1];
const shopHere = () => (big ? [big] : [judgeme, anyShop]).find(shop => shop.here());
