// Turns reviews [{ stars, text }] into counts per topic, each with the buyers' own words.
// shortcut: word lists for English and common Hinglish, no Hindi script or sarcasm; use an AI model when that is not enough
const TOPICS = Object.entries({
  'Battery': 'battery|batteries|backup|charg(?:e|es|ed|er|ing)(?! cable)|discharg\\w*',
  'Sound': 'sound|audio|bass|music|vocals?|speakers?|volume|awaa?z',
  'Calls': 'calls?|calling|mic|mike|microphone|voice',
  'Connection': 'connect\\w*|disconnect\\w*|bluetooth|pairing|wi-?fi|network|signal',
  'Screen': 'display|screen|brightness',
  'Camera': 'camera|photos?|selfie|video',
  'Speed': 'performance|speed|lag\\w*|hang(?:s|ing)?|heat(?:s|ed|ing)?|processor',
  'Touch': 'sensors?|touch|buttons?|controls?',
  'Size': 'fit(?:s|ting)?|sizes?|tight|loose|length|capacity|litres?|liters?|ltr',
  'Comfort': 'comfort\\w*|uncomfortable',
  'Build': 'design|build|looks?|looking|colou?rs?|finish|plastic|body',
  'Damage': 'broken?|br[eo]ak\\w*|damag\\w*|leak\\w*|crack\\w*|defect\\w*|torn',
  // "Sound quality" and the like already count under their own topic
  'Quality': '(?<!\\b(?:sound|audio|bass|build|built|call|calling|voice|mic|music|camera|picture|video|display|fabric|cloth|material)\\s+)quality',
  'Material': 'fabric|cloth|material|thickness|stitch\\w*|leather',
  'Taste': 'taste|flavou?r|smell\\w*|fragrance',
  'Price': 'price|value|worth|money|budget|affordable|paisa|paise|mehe?nga|sasta',
  'Delivery': 'delivery|packing|packag\\w*|courier',
  'Shade': 'shades?|pigment\\w*',
  'Skin': 'skin|pimples?|acne',
  'Washing': 'wash(?:es|ed|ing)?|shrink\\w*|shrunk',
  'Service': 'service|warranty|replace\\w*|refund|return(?:s|ed)?',
}).map(([name, words]) => [name, new RegExp(`\\b(?:${words})\\b`, 'i')]);

const BAD_WORD = '(?:bad|worst|worse|poor|waste|wasted|slow|slowly|stop(?:s|ped)?|br[eo]ak\\w*|broken?|damaged?|defect\\w*|leak\\w*|crack\\w*|not working|shrink\\w*|shrunk|rash(?:es)?|itch\\w*|sticky|expected (?:\\w+ )?(?:better|more)|fake|duplicate|problems?|issues?|complaints?|disappoint\\w*|useless|weak|lag\\w*|hang(?:s|ing)?|heat(?:s|ed|ing)?|disconnect\\w*|discharg\\w*|drain\\w*|uncomfortable|pain\\w*|loose|falls?|torn|fad(?:e|es|ed|ing)|missing|late|delay\\w*|refund|overpriced|expensive|cheap quality|average|bakwaa?s|bekaa?r|kharaa?b|ghatiya|mehe?nga|(?:little|bit|too|very) short|too (?:thin|small|big|large|long|tight)|(?:thickness|cloth|fabric|material|battery|backup|volume|sound|quality)(?: \\w+)? is (?:very |too |little )?(?:less|low))';
const BAD = new RegExp(`\\b${BAD_WORD}\\b`, 'i');
const NOT_BAD = new RegExp(`\\b(?:no|not|never|without|zero|above|\\w+n'?t)\\s+(?:(?!good\\b|great\\b|nice\\b)\\w+\\s+){0,2}${BAD_WORD}\\b`, 'i');
const NOT = /\b(?:no(?! ?\.? ?1\b)|not|never|nah|nahi+n?|nhi|cannot|\w+n't|dont|doesnt|didnt|isnt|wont|cant)\b/i;
const GOOD = /\b(?:good|gud|great|nice|best|awesome|excellent|amazing|superb?|perfect\w*|love[ds]?|lovely|clear|clean|crisp|fast|quick\w*|easy|easily|smooth\w*|comfortable|comfortably|strong|solid|premium|beautiful|pretty|elegant|cute|impress\w*|fantastic|fabulous|worth|affordable|friendly|better|happy|satisf\w*|decent|fine|works? well|10\/10|achh?[aei]|accha|badhiya|mast|zabardast|sahi|sasta)\b/i;

// "Don't waste your money" warns, unlike "does not leak"
const WARNING = /\b(?:do not|don'?t|never|not)\s+(?:ever\s+)?(?:waste|buy|purchase|order)\b/i;

function mood(part) {
  if (WARNING.test(part)) return 'bad';
  if (NOT_BAD.test(part)) return 'good';
  if (BAD.test(part)) return 'bad';
  // "Awesome, no hassle" is praise, "not good" and "no good" are not
  if (GOOD.test(part) && /\bno\b/i.test(part) && !/\bno\b.*/i.exec(part)[0].match(GOOD) && !NOT.test(part.replace(/\bno\b/gi, ''))) return 'good';
  if (NOT.test(part)) return 'bad';
  if (GOOD.test(part)) return 'good';
  return /^except\b/i.test(part) ? 'bad' : '';
}

const OTHER = 'Other problems';

// "After using it for 2 weeks ..." tells more about living with a product than a first impression does
const SPAN = '(?:the )?(?:last |past )?(?:\\d+|one|two|three|four|five|six|a|few|some|couple of)\\+? ?(?:days?|weeks?|months?|years?)';
const AFTER_USE = new RegExp(`\\bafter (?:about |almost )?${SPAN}\\b|\\bus(?:e|ed|ing|age)\\b.{0,40}\\b(?:for|since|from|of|past|last) ${SPAN}\\b`, 'i');
function afterUse(reviews) {
  const found = { good: [], bad: [] };
  for (const { stars, text } of reviews) {
    const quote = text.replace(/[’`]/g, "'").split(/[.!?\n]+(?=\D|$)/).map(p => p.trim()).find(p => AFTER_USE.test(p) && p.length > 25 && p.length < 170);
    if (quote && mood(quote)) found[mood(quote)].push({ stars, quote });
  }
  return [...found.bad.slice(0, 1), ...found.good.slice(0, 1)];
}

// ratings, if known, is how many of all buyers gave 1 to 5 stars. It is fairer than the few reviews that were read.
// Some shops tell only the average, as { stars, count }.
function sumUp(reviews, ratings, average) {
  const topics = TOPICS.map(([name]) => ({ name, good: [], bad: [] }));
  const other = { name: OTHER, good: [], bad: [] }; // complaints that fit no topic, so none of them get lost
  let useful = 0;
  for (const { stars, text } of reviews) {
    const said = new Set();
    // One review can praise the sound and complain about the battery, so each part is judged alone
    const parts = text.replace(/[’`]/g, "'").split(/[.!?,;\n]+(?=\D|$)|\b(?:but|however|although|though|otherwise|lekin|magar)\b|(?=\bexcept\b)/i);
    for (const part of parts.map(p => p.trim()).filter(Boolean)) {
      const m = mood(part);
      if (!m) continue;
      let known = false;
      TOPICS.forEach(([, words], i) => {
        if (!words.test(part)) return;
        known = true;
        if (said.has(i + m)) return;
        said.add(i + m);
        topics[i][m].push({ stars, quote: part });
      });
      // A happy buyer's plain "not" is rarely a complaint, a clearly bad word is
      if (!known && m === 'bad' && !said.has(OTHER) && (stars <= 3 || BAD.test(part))) { said.add(OTHER); other.bad.push({ stars, quote: part }); }
    }
    if (said.size) useful++;
  }
  const size = t => t.good.length + t.bad.length;
  return { read: reviews.length, useful, average, stars: ratings ?? [1, 2, 3, 4, 5].map(n => reviews.filter(r => Math.round(r.stars) === n).length), later: afterUse(reviews), topics: [...topics.filter(size).sort((a, b) => size(b) - size(a)), ...(other.bad.length ? [other] : [])] };
}

const list = words => words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;

// A short written summary of what sumUp counted, with one quote per point
function summarise({ read, useful, average, stars, later, topics }) {
  const complaints = topics.filter(t => t.name !== OTHER && t.bad.length > 1 && t.bad.length * 3 > t.good.length)
    .sort((a, b) => b.bad.length - a.bad.length).slice(0, 3);
  const liked = topics.filter(t => t.good.length > 2 && !complaints.includes(t)).slice(0, 3);
  const other = topics.find(t => t.name === OTHER);
  const names = group => list(group.slice(0, 2).map(t => t.name.toLowerCase()));
  const the = t => `the ${t.name.toLowerCase()}`;

  const title = [liked.length && `Liked for ${names(liked)}.`, complaints.length && `Complaints about ${names(complaints)}.`].filter(Boolean).join(' ')
    || (topics.some(t => t.bad.length) ? 'No clear pattern, but some buyers had problems.' : 'These reviews say very little about the product itself.');
  const rated = Math.round(stars.reduce((a, b) => a + b, 0));
  // From an average alone: on real products 2.9 stars went with 42% happy buyers, 4.1 with 78% and 4.4 with 86%
  const share = average ? Math.min(1, Math.max(0, .42 + (average.stars - 2.9) * .3)) : (stars[3] + stars[4]) / rated;
  const feeling = share >= .85 ? 'Almost everyone enjoyed using this' : share >= .7 ? 'Most buyers were happy using this'
    : share >= .5 ? 'Buyers are split on this' : 'Many buyers were unhappy with this';
  const [worst, ...rest] = complaints;
  const isDamage = t => t?.name === 'Damage';
  const story = [
    [`${feeling}: ${average ? `${average.stars} out of 5 stars from ${average.count.toLocaleString('en-IN')} buyers` : `${Math.round(share * 100)}% of ${rated.toLocaleString('en-IN')} ratings are 4 or 5 stars`}.`,
      liked.length && `They enjoy ${list(liked.map(the))} most.`],
    [worst && (isDamage(worst) ? `The main worry is damage: ${worst.bad.length} buyers write about a broken, leaking or faulty piece.`
      : `The main weak point is ${the(worst)}: ${worst.bad.length} of ${worst.good.length + worst.bad.length} comments about it are unhappy.`),
      rest.length && `Some also complain about ${list(rest.map(t => isDamage(t) ? 'damage' : the(t)))}.`,
      !worst && 'No single problem comes up again and again.'],
    [liked.length && `Good choice if you care most about ${the(liked[0])}.`,
      worst && (isDamage(worst) ? 'Check the parcel as soon as it arrives.' : `Think twice if ${the(worst)} is important to you.`)],
    [useful < 10 && `${useful ? `Only ${useful}` : 'None'} of the ${read} reviews say${useful === 1 || !useful ? 's' : ''} anything specific, so treat this as a hint.`],
  ].flat().filter(Boolean).join(' ');

  // Very short quotes say nothing and long ones are hard to skim, so take those nearest to 60 letters
  const used = new Set();
  // A complaint from an unhappy buyer and praise from a happy one are read right more often, so they go first
  const doubt = (q, mood) => (mood === 'bad' ? q.stars > 3 : q.stars < 4) ? 1000 : 0;
  const rank = (q, mood) => doubt(q, mood) + Math.abs(q.quote.length - 60);
  const pick = (t, mood, most) => [...t[mood]].sort((a, b) => rank(a, mood) - rank(b, mood))
    .filter(q => most > 0 && !(mood === 'good' && q.stars < 3) && !used.has(q.quote) && used.add(q.quote) && most--).map(q => ({ ...q, topic: t.name }));
  // One from each topic in turn, then shown topic by topic
  const choose = (groups, mood, most) => {
    const rows = groups.map(() => []);
    for (let round = 0; round < most; round++) groups.forEach((t, i) => { if (rows.flat().length < most) rows[i].push(...pick(t, mood, 1)); });
    return rows.flat();
  };
  // Twelve lines, shared the way buyers rated it: a good product shows more praise, a bad one more problems. Neither side drops below three.
  const LINES = 12, forPraise = Math.min(LINES - 3, Math.max(3, Math.round(share * LINES)));
  // "very bad" with no topic says nothing, so it is left out
  const clear = other ? [{ ...other, bad: other.bad.filter(q => q.quote.split(/\s+/).length > 3) }] : [];
  const problems = choose([...complaints, ...clear], 'bad', LINES - forPraise);
  // With few reviews nothing is said often, so the single remarks of unhappy buyers are shown too
  const single = topics.filter(t => t !== other).map(t => ({ ...t, bad: t.bad.filter(q => q.stars <= 3) }));
  problems.push(...choose(single, 'bad', LINES - forPraise - problems.length));
  if (!problems.length) problems.push(...choose(topics, 'bad', LINES - forPraise));
  const praise = choose(topics.filter(t => t.good.length > 2 && !complaints.includes(t)).slice(0, 5), 'good', forPraise);
  praise.push(...choose(topics, 'good', forPraise - praise.length));
  return { title, story, later, problems, praise };
}
