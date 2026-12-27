// node test.mjs                 checks the counting, then runs the extension in a real Chrome on a fake Flipkart page
// node test.mjs <url> <png> [%] runs it on a real Flipkart product page and prints what it found
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const [live, picture, wanted = '10'] = process.argv.slice(2);
const here = import.meta.dirname;
const { sumUp, summarise, mood } = vm.runInNewContext(readFileSync(join(here, 'sum.js'), 'utf8') + ';({ sumUp, summarise, mood })');
const count = text => Object.fromEntries(sumUp([{ stars: 5, text }]).topics.map(t => [t.name, `${t.good.length}/${t.bad.length}`]));
for (const [text, want] of [
  ['Sound is great but the battery drains in 2 hours', { Sound: '1/0', Battery: '0/1' }],
  ['Battery drains, no issues with sound', { Sound: '1/0', Battery: '0/1' }],
  ['Touch is not good', { Touch: '0/1' }],
  ["They don't fall and fit well", { Size: '1/0' }],
  ['Design is very good, except battery backup.', { Build: '1/0', Battery: '0/1' }],
  ['Battery bekar hai lekin awaaz mast hai', { Battery: '0/1', Sound: '1/0' }],
  ['Good sound. Good bass. Good audio.', { Sound: '1/0' }],
  ['They deliver excellent sound', { Sound: '1/0' }],
  ["India's no 1 sound, good build", { Build: '1/0' }],
  ['Build is above average', { Build: '1/0' }],
  ['The seati stopped after a week', { 'Other problems': '0/1' }],
  ['Not 5 ltr but 4 ltr', { Size: '0/1' }],
  ['Connection is awesome and no hassle', { Connection: '1/0' }],
  ['Sound is no good', { Sound: '0/1' }],
  ['Received with a broken handle', { Damage: '0/1' }],
  ['No damage at all', { Damage: '1/0' }],
  ['Quality not good', { Quality: '0/1' }],
  ['Sound quality is good', { Sound: '1/0' }],
  ['I expected much better quality', { Quality: '0/1' }],
  ['DONT WASTE YOUR MONEY', { Price: '0/1' }],
  ['The bottle does not leak', { Damage: '1/0' }],
  ['Nice', {}],
]) assert.deepEqual(count(text), want, text);
assert.deepEqual(Array.from(summarise(sumUp([{ stars: 1, text: 'Very bad' }, { stars: 1, text: 'The seati stopped after a week' }])).problems, p => p.quote), ['The seati stopped after a week']);

assert.match(summarise(sumUp([{ stars: 5, text: 'Good sound' }], undefined, { stars: 3.8, count: 2309 })).story, /^Buyers are split on this: 3\.8 out of 5 stars from 2,309 buyers/);
// Real reviews of a pair of jeans, short and blunt
for (const words of ['not good bad quality', 'cloth thickness is less', 'Length is little short']) assert.equal(mood(words), 'bad', words);
for (const words of ['not too tight', 'does not leak', 'no sound quality issues']) assert.equal(mood(words), 'good', words);
// One review is enough to fill both sections
const one = summarise(sumUp([{ stars: 4, text: 'Sound is great but the battery drains in 2 hours' }]));
assert.deepEqual([one.problems.length, one.praise.length], [1, 1]);

// Buyers' stars decide how many lines each side gets
const talk = Array.from({ length: 40 }, (_, i) => ({ stars: 3, text: i % 2 ? `Sound number ${i} is awesome` : `Battery number ${i} drains fast. The seati ${i} stopped after a week` }));
for (const [ratings, problems, praise] of [[[5, 5, 5, 25, 60], 3, 9], [[50, 0, 0, 0, 50], 6, 6], [[60, 20, 10, 5, 5], 9, 3]]) {
  const both = summarise(sumUp(talk, ratings));
  assert.deepEqual([both.problems.length, both.praise.length], [problems, praise]);
}

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = mkdtempSync(join(tmpdir(), 'buyersays-'));
// Five lists of ten pages with ten reviews each, stored in the page the way Flipkart does it
const SAY = ['Battery drains very fast', 'Sound is awesome', 'Nice', 'Good sound but touch not working'];
// A small shop nobody wrote a reader for: a chart of the stars, four reviews and other products with stars and prices
const review = (name, stars, text) => `<li class="r-item"><b>${name}</b><div>Verified Purchase</div><span>(${stars}.0)|</span> <span>12 January 2026</span><p>${text}</p></li>`;
const SHOP = `<!doctype html><title>x</title><meta property="og:type" content="product"><h1>Kettle</h1>
  ${[5, 4, 3, 2, 1].map(n => `<div class="bar"><span>${n} star</span><span>14</span></div>`).join('')}
  <ul>${review('Asha Rao', 5, 'Heats fast and the design is lovely')}${review('Ravi', 1, 'The handle was broken when it came')}${review('Good Singh', 4, 'Good value for money')}${review('Zoya', 5, 'Nice')}</ul>
  <div class="grid">${[1, 2, 3].map(n => `<a class="p-card" href="/p/${n}"><p>Best mug number ${n} on sale since May 2026</p><span>4.${n} ★</span><span>₹ 299</span></a>`).join('')}</div>`;
// Myntra lists 480 five star reviews first and 120 one star ones last; Meesho gives a pointer to its next page
function myntra(url) {
  if (!url.includes('/gateway/')) return `<!doctype html><title>x</title><script>window.__myx = ${JSON.stringify({ pdpData: { ratings: { reviewInfo: { reviewsCount: '600' }, ratingInfo: [{ rating: 5, count: 4000 }, { rating: 1, count: 1000 }] } } })}</script>`;
  const ask = new URL(url).searchParams, star = Number(ask.get('rating')), from = (ask.get('page') - 1) * 12;
  const all = Array.from({ length: 600 }, (_, i) => i < 480 ? { id: `m${i}`, userRating: 5, review: 'Good fabric' } : { id: `m${i}`, userRating: 1, review: 'Shrunk after one wash' });
  return JSON.stringify({ reviews: all.filter(r => !star || r.userRating === star).slice(from, from + 12) });
}
function meesho(body) {
  if (!body) return '<!doctype html><title>x</title><h1>Kurti</h1>';
  const from = Number(JSON.parse(body).cursor);
  return JSON.stringify({ payload: { cursor: from < 200 ? String(from + 100) : '', data: { review_count: 9000, rating_count_map: { 1: 10, 2: 0, 3: 0, 4: 0, 5: 90 },
    reviews: Array.from({ length: 100 }, (_, i) => ({ review_id: from + i, rating: 5, comments: 'Good quality' })) } } });
}
// Amazon, with the reviews far below and not drawn yet, one of them under names nobody has seen
const AMAZON = (blank = false) => `<!doctype html><title>x</title><span id="acrPopover" title="4.3 out of 5 stars"></span><span id="acrCustomerReviewText">(4,846)</span><div style="height:9000px"></div>
  ${[[5, 60], [4, 22], [3, 6], [2, 2], [1, 10]].map(([n, p]) => `<a aria-label="${p} percent of reviews have ${n} stars">x</a>`).join('')}
  <div><h3>Customers say</h3><p><span>Customers like the battery life and the display of this phone, while opinions about the camera are mixed among them.</span></p></div>
  <div style="content-visibility:auto">${[[5, 'Great phone', 'Battery backup is excellent<br>Display is very smooth', 'review-body'], [1, 'Bad', 'Camera quality is poor<script>1</script>', 'review-body'], [4, 'Fine', 'Good value for money in this range', 'brand-new-name']].map(([n, title, text, hook]) =>
    `<div data-hook="review"><span>Asha Rao</span><i data-hook="review-star-rating"><span>${n}.0 out of 5 stars</span></i>${blank ? '' : `<a data-hook="review-title"><span>${n}.0 out of 5 stars</span><span>${title}</span></a><span data-hook="review-date">Reviewed in India on 2 May 2026</span><span data-hook="${hook}"><div>${text}</div></span>`}</div>`).join('')}</div>`;
// Ajio keeps its reviews in the page's data and shows none; the mug has stars but no words
function ajio(url, body) {
  if (body) return JSON.stringify(JSON.parse(body).skuId === 'mug_red' ? { size: 0 } : { reviewData: { totalReviews: 3, productReviews: [[2, 'not good bad quality'], [5, 'Nice quality'], [3, 'Length is little short']].map(([rating, reviewText], i) => ({ reviewId: i, rating, reviewText })) } });
  return `<!doctype html><title>x</title><script>window.__PRELOADED_STATE__ = ${JSON.stringify({ product: { productDetails: { ratingsResponse: {
    aggregateRating: { numUser1StarRatings: 44, numUser2StarRatings: 18, numUser3StarRatings: 30, numUser4StarRatings: 37, numUser5StarRatings: 63 },
    subRatings: [{ productAttribute: 'How was the Product fit?', attributeRatings: [{ text: 'Perfect', percentageRating: '55 %' }, { text: 'Loose', percentageRating: '23 %' }] }] } } } })};</script>`;
}
function fake(url, body) {
  if (url.includes('ajio')) return ajio(url, body);
  if (url.includes('amazon')) return AMAZON(url.includes('blank'));
  if (url.includes('myntra')) return myntra(url);
  if (url.includes('meesho')) return meesho(body);
  if (url.includes('kettle')) return SHOP;
  if (url.includes('news')) return '<!doctype html><title>x</title><p>News: 4.5 ★ film, buy now';
  const ask = new URL(url).searchParams, page = Number(ask.get('page')), topic = ask.get('aid'), plain = url.includes('plain-pen');
  const reviews = plain ? (page === 1 && !topic && !ask.get('sortOrder') ? [{ type: 'ProductReviewValue', id: 'a', rating: 5, text: 'Nice' }] : [])
    : page > 10 ? [] : Array.from({ length: 10 }, (_, i) => ({ value: { type: topic ? 'UgcAspectReviewValue' : 'ProductReviewValue', id: `${topic}-${ask.get('sortOrder')}-${page}-${i}`, rating: i % 5 + 1,
      text: page + i === 1 ? 'After 2 weeks of use the battery drains quickly' : `${SAY[(page * 10 + i) % 4]} </b> ${i}` } }));
  const tabs = [{ type: 'UgcAspectTabValue', id: 'overall' }, { type: 'UgcAspectTabValue', id: 'sound' }];
  return `<!doctype html><title>x</title><p>Page</p><script id="is_script">window.__INITIAL_STATE__ = ${JSON.stringify({ multiWidgetState: { pageDataResponse: { pageContext: { fdpEventTracking: { events: { psi: { pr: { parameterRating: [{ parameter: 'Bass', rating: '3.5' }, { parameter: 'Style', rating: 'POSITIVE' }] } } } } } } }, tabs, rating: { type: 'UgcRatingValue', histogram: [100, 100, 100, 200, 1500], reviewCount: plain ? 1 : 500 }, a: { list: reviews } })};</script>`;
}

const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run',
  '--no-default-browser-check', '--disable-background-networking', ...(live ? [] : ['--host-resolver-rules=MAP * ~NOTFOUND']), `--user-data-dir=${profile}`, 'about:blank'],
  { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let id = 0, buffer = '';
const waiting = new Map(), listeners = [];
chrome.stdio[4].on('data', d => {
  buffer += d;
  for (let end; (end = buffer.indexOf('\0')) >= 0;) {
    const m = JSON.parse(buffer.slice(0, end));
    buffer = buffer.slice(end + 1);
    if (m.id) { const { ok, no } = waiting.get(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
    else listeners.forEach(l => l(m));
  }
});
const send = (method, params = {}, sessionId) => new Promise((ok, no) => {
  waiting.set(++id, { ok, no });
  chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
});
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function until(what, f, tries = 50) {
  for (let i = 0; i < tries; i++) { const v = await f().catch(() => null); if (v) return v; await sleep(100); }
  throw new Error('Timed out: ' + what);
}
async function attach(targetId) {
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  const js = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
    return r.result.value;
  };
  const click = async find => {
    const [x, y] = await js(`(()=>{const r=(${find}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`);
    for (const type of ['mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 }, sessionId);
  };
  return { sessionId, js, click };
}

let shot;
const ROOT = `[...document.documentElement.children].map(e => e.shadowRoot).find(Boolean)`;
try {
  await send('Extensions.loadUnpacked', { path: here });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank', newWindow: true, width: 1200, height: 800 });
  const page = await attach(targetId);
  await send('Page.enable', {}, page.sessionId);
  if (!live) {
    // "shaky" pages lose their connection, then get a busy answer, and work the third time; "down" ones never work
    let asked = 0;
    listeners.push(m => {
      if (m.method !== 'Fetch.requestPaused') return;
      const { requestId, request: { url, postData } } = m.params, bad = url.includes('product-reviews') && (url.includes('down') ? 1 : url.includes('shaky') ? ++asked : 9);
      if (bad === 1) return send('Fetch.failRequest', { requestId, errorReason: 'ConnectionReset' }, page.sessionId);
      send('Fetch.fulfillRequest', { requestId, responseCode: bad === 2 ? 503 : 200,
        body: Buffer.from(fake(url, postData)).toString('base64'), responseHeaders: [{ name: 'content-type', value: 'text/html; charset=utf-8' }] }, page.sessionId);
    });
    await send('Fetch.enable', {}, page.sessionId);
  }
  shot = async () => writeFileSync(picture, Buffer.from((await send('Page.captureScreenshot', {}, page.sessionId)).data, 'base64'));
  const go = url => send('Page.navigate', { url }, page.sessionId);
  const start = async url => {
    await go(url);
    await until('the button', () => page.js(`${ROOT}.querySelector('.open')?.textContent === 'Sum up the reviews'`), 150);
    await page.js(`localStorage.setItem('buyersays-percent', '${wanted}')`);
    await page.click(`${ROOT}.querySelector('.open')`);
    const began = Date.now(), seen = await page.js(`${ROOT}.querySelector('.open')?.textContent ?? 'Loading'`);
    assert.equal(seen, 'Loading');
    if (live) { await sleep(300); await shot(); writeFileSync(picture.replace('.png', '-loading.png'), readFileSync(picture)); }
    await until('the summary', () => page.js(`!!${ROOT}.querySelector('.card') || /No written|Could not|not answering/.test(${ROOT}.querySelector('.open').textContent)`), 600);
    return Date.now() - began;
  };
  // The topic and the quote are two columns, which innerText puts on two lines
  const card = async () => (await page.js(`${ROOT}.querySelector('.card').innerText`)).replace(/(\d★)\n/g, '$1');

  if (live) {
    const took = await start(live);
    await shot();
    if (!await page.js(`!!${ROOT}.querySelector('.card')`)) console.log(await page.js(`${ROOT}.querySelector('.open').textContent`));
    else {
    console.log(`${took} ms\n${await card()}`);
    await page.js(`${ROOT}.querySelectorAll('details').forEach(d => { d.open = true; })`);
    console.log(await page.js(`${ROOT}.querySelector('.all')?.innerText`));
    }
  } else {
    for (const [name, url] of [['a shaky connection', 'https://www.flipkart.com/shaky/p/itm5?pid=S'], ['an extension updated while the page is open', 'https://www.flipkart.com/open-tab/p/itm6?pid=T']]) {
      await go(url);
      await until('the button', () => page.js(`${ROOT}.querySelector('.open')?.textContent === 'Sum up the reviews'`), 150);
      if (name.includes('updated')) { await send('Extensions.loadUnpacked', { path: here }); await sleep(500); }
      await page.click(`${ROOT}.querySelector('.open')`);
      await until('an answer', () => page.js(`!!${ROOT}.querySelector('.card') || !${ROOT}.querySelector('.open').disabled`), 200);
      assert.equal(await page.js(`!!${ROOT}.querySelector('.card') || ${ROOT}.querySelector('.open').textContent`), true, name);
    }
    await start('https://www.flipkart.com/down/p/itm7?pid=D');
    assert.equal(await page.js(`${ROOT}.querySelector('.open').textContent + ${ROOT}.querySelector('.open').disabled`), 'Flipkart is not answering, try againfalse');
    await start('https://www.flipkart.com/some-buds/p/itm123?pid=ABC');
    const text = await card();
    assert.match(text, /Liked for sound\. Complaints about (battery and touch|touch and battery)\./);
    assert.match(text, /Almost everyone enjoyed using this: 85% of 2,000 ratings/);
    assert.match(text, /weak point is the battery: 13 of 13/);
    assert.match(text, /After using it for a while[\s\S]*After 2 weeks of use the battery drains/);
    assert.ok(text.indexOf('Problems buyers had') < text.indexOf('What they liked') && text.indexOf('What they liked') < text.indexOf('After using it'));
    assert.match(text, /Flipkart's rating by topic: Bass 3\.5★\n/);
    assert.match(text, /From 50 of 500 reviews: most helpful\./);
    // Real clicks: whatever opens must also be in sight
    const inside = find => page.js(`(() => { const a = (${find}).getBoundingClientRect(), b = ${ROOT}.querySelector('.scroll').getBoundingClientRect(); return a.height > 0 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1; })()`);
    await page.js(`${ROOT}.querySelector('.scroll').scrollTo(0, 9999)`);
    await page.click(`${ROOT}.querySelector('.all > summary')`);
    await until('all topics in sight', () => inside(`${ROOT}.querySelector('.topic:last-of-type > summary')`));
    await page.click(`${ROOT}.querySelector('.topic:last-of-type > summary')`);
    await until('the quotes in sight', () => inside(`${ROOT}.querySelector('.topic:last-of-type li')`));
    const choices = () => page.js(`[...${ROOT}.querySelector('select').options].map(o => o.text + (o.selected ? '*' : '')).join('|')`);
    assert.equal(await choices(), '10%*|25%|50%|75%|100%');
    const choose = n => page.js(`(s => { s.value = ${n}; s.dispatchEvent(new Event('change')); })(${ROOT}.querySelector('footer select'))`);
    await choose(50);
    await until('half', async () => /From 250 of 500 reviews: most helpful, latest, by topic\./.test(await card()));
    await choose(100);
    await until('all', async () => /From all 500 reviews\./.test(await card()));
    assert.equal(await page.js('location.pathname + scrollY'), '/some-buds/p/itm1230', 'stays on the product page');
    await page.click(`${ROOT}.querySelector('footer button')`);
    await until('copy', () => page.js(`/^Copied/.test(${ROOT}.querySelector('footer button').textContent)`));
    await page.click(`${ROOT}.querySelector('.close')`);
    assert.equal(await page.js(`!!${ROOT}.querySelector('.card')`), false);
    await until('the choice is remembered', async () => /100%\*$/.test(await choices()));
    await start('https://www.flipkart.com/plain-pen/p/itm9?pid=X');
    assert.match(await card(), /Problems buyers had\s+No one describes a problem[\s\S]*What they liked\s+No one says what exactly/);
    assert.equal(await choices(), '10%|25%|50%|75%|100%*', 'every share shows, even for one review');
    await start('https://www.some-shop.test/kettle');
    const kettle = await card();
    assert.match(kettle, /Damage, 1★The handle was broken when it came/);
    assert.match(kettle, /Price, 4★Good value for money/);
    assert.match(kettle, /From the 4 reviews on this page/, 'reads all of a few reviews unless told otherwise');
    await choose(50);
    await until('half of a few', async () => /From 2 of the 4 reviews on this page/.test(await card()));
    assert.doesNotMatch(kettle, /mug|Asha|Ravi/);
    await start('https://www.myntra.com/tshirts/x/y/1234567/buy');
    const shirt = await card();
    assert.match(shirt, /80% of 5,000 ratings/);
    assert.match(shirt, /12 of 12 comments about it are unhappy/, 'a tenth of the reviews has a tenth of the 120 unhappy ones');
    assert.match(shirt, /From 60 of 600 reviews: a fair share of each star/);
    await start('https://www.meesho.com/kurti/p/abc12');
    assert.match(await card(), /From 200 of 9,000 reviews: most helpful\. Meesho gives out very few/, 'a tenth of the 2,000 at most');
    assert.match(await choices(), /^10%\*\|/);
    await start('https://www.amazon.in/phone/dp/B0TEST');
    const phone = await card();
    if (picture) await shot();
    assert.match(phone, /82% of 4,846 ratings/);
    assert.match(phone, /own summary of all its reviews: Customers like the battery life/);
    assert.match(phone, /Battery, 5★Battery backup is excellent/);
    assert.match(phone, /Camera, 1★Camera quality is poor/);
    assert.match(phone, /Price, 4★Good value for money in this range/);
    await go('https://www.amazon.in/blank/dp/B0TEST');
    await until('the button', () => page.js(`!!${ROOT}?.querySelector('.open')`), 150);
    await page.click(`${ROOT}.querySelector('.open')`);
    await sleep(300);
    assert.match(await page.js(`${ROOT}.querySelector('.open')?.textContent`), /Could not read/, 'stars without text make no summary');
    await start('https://www.ajio.com/jeans/p/443_blue');
    const jeans = await card();
    assert.match(jeans, /52% of 192 ratings/);
    assert.match(jeans, /How was the Product fit\? Perfect 55%, Loose 23%/);
    assert.match(jeans, /Problems buyers had\s+Size, 3★Length is little short\s+Quality, 2★not good bad quality|Problems buyers had\s+Quality, 2★not good bad quality\s+Size, 3★Length is little short/);
    assert.match(jeans, /From all 3 reviews/);
    await go('https://www.ajio.com/mug/p/mug_red');
    await until('the button', () => page.js(`!!${ROOT}?.querySelector('.open')`), 150);
    await page.click(`${ROOT}.querySelector('.open')`);
    await until('the stars alone', () => page.js(`${ROOT}.querySelector('.open').textContent === 'No written reviews, but 52% of 192 buyers gave 4 or 5 stars'`));
    await go('https://www.some-news.test/news');
    await sleep(1500);
    assert.equal(await page.js(`!!(${ROOT})`), false, 'nothing is added to a page that sells nothing');
    console.log('All checks passed');
  }
} catch (e) {
  if (live) await shot().catch(() => {});
  console.error(e);
  process.exitCode = 1;
} finally {
  chrome.kill();
  await new Promise(r => chrome.exitCode === null && chrome.signalCode === null ? chrome.once('exit', r) : r());
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
