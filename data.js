/* ==========================================================================
   CineFaisla Phase 1 — Real Catalog Loader & Procedural Fallback Poster Art
   Zero fictional ratings or votes. Real titles loaded from catalog.json.
   ========================================================================== */

const TODAY_ISO = new Date().toISOString().slice(0, 10);

let films = [];
let coming = [];
const catalogMeta = {};
const cfiSeed = {};
const cfCommentsSeed = {};

// Voting & criteria options (locked scoring values: 100, 80, 60, 30, 0)
const reactions = [
  { v: 100, s: 'Exceptional · absolutely loved it' },
  { v: 80,  s: 'Very good · worth watching' },
  { v: 60,  s: 'Average · one-time watch' },
  { v: 30,  s: 'Disappointing · not worth it' },
  { v: 0,   s: 'Terrible · totally regretted it' }
].map(o => {
  const label = crVerdict(o.v);
  const e = o.v === 100 ? '🤯🔥' : label.split(' ')[0];
  return { ...o, e, t: label.slice(e.length).trim() };
});

const recommendations = [
  { v: 0, e: '🎟️', t: 'Theatre',      s: 'Big screen pe banti hai!' },
  { v: 1, e: '🛋️', t: 'Wait for OTT', s: 'Sofa + snacks are enough' },
  { v: 2, e: '⏭️', t: 'Skip',         s: 'Save your time and money' }
];

const expectations = [
  { v: 100, e: '🚀', t: 'Hype is real!',  s: 'First day, first show' },
  { v: 80,  e: '🔥', t: 'Pretty excited', s: 'Looks promising' },
  { v: 60,  e: '👀', t: 'Dekhte hain',    s: 'Could go either way' },
  { v: 30,  e: '🤔', t: 'Not convinced',  s: 'Keeping expectations low' },
  { v: 0,   e: '😴', t: 'Zero hype',      s: 'No expectations' }
];

const funCriteria = [
  { key: 'story',  title: '📖 Story ka scene?',        choices: ['🤯 Mind blown', '🙂 Decent plot', '🌀 Kuch bhi!'] },
  { key: 'pace',   title: '🍿 Entertainment level?',   choices: ['🔥 Nazar nahi hati', '😐 Kabhi hit, kabhi miss', '🥱 Interval kab hai?'] },
  { key: 'acting', title: '🎭 Acting ka kya scene?',   choices: ['👏 Kya acting thi!', '🙂 Kaam chal gaya', '😬 Overacting alert'] },
  { key: 'climax', title: '🎬 Climax reaction?',       choices: ['🤩 Goosebumps!', '😌 Theek tha', '🤦 Yeh kya tha?'] },
  { key: 'music',  title: '🎵 Music & BGM?',           choices: ['🎧 On repeat', '🎶 Decent vibes', '🔇 Forgettable'] }
];

const detailKeys = ['fan', 'language', 'regret', 'family', ...funCriteria.map(x => x.key)];
const groups = ['All', 'Bollywood', 'Hollywood', 'South Indian', 'Regional', 'Anime', 'Korean', 'Web Series'];
const formats = ['All', 'Theatre', 'OTT'];

const polls = [
  { en: 'What makes a movie paisa vasool?', hi: 'फ़िल्म को पैसा वसूल क्या बनाता है?', options: [['Story & screenplay', 'कहानी'], ['Acting', 'अभिनय'], ['Music & BGM', 'संगीत'], ['Big-screen action', 'एक्शन']], seed: [0, 0, 0, 0] },
  { en: 'Where do you prefer watching movies?', hi: 'आप फ़िल्म कहाँ देखना पसंद करते हैं?', options: [['Theatre', 'सिनेमाघर'], ['OTT at home', 'घर पर OTT'], ['Depends on the film', 'फ़िल्म पर निर्भर'], ['With friends', 'दोस्तों के साथ']], seed: [0, 0, 0, 0] },
  { en: 'What matters most before buying a ticket?', hi: 'टिकट खरीदने से पहले क्या ज़रूरी है?', options: [['Public reviews', 'जनता की राय'], ['Trailer', 'ट्रेलर'], ['Ticket price', 'टिकट की कीमत'], ['Cast', 'कलाकार']], seed: [0, 0, 0, 0] }
];

function hydrateCatalog(raw) {
  films = (raw.released || []).map(item => {
    const langName = (item.genre.split('·').pop() || 'Original').trim();
    catalogMeta[item.id] = {
      group: item.group,
      date: item.date,
      format: item.format,
      platform: item.platform,
      trailerUrl: item.trailerUrl || '',
      source: item.source || 'Open Catalog',
      extRating: item.extRating ?? item.tmdbRating ?? null,
      extVotes: item.extVotes || item.tmdbVotes || 0,
      extSource: item.extSource || (item.tmdbRating ? 'TMDB' : ''),
      extBuzz: item.extBuzz || item.tmdbBuzz || 0
    };
    return {
      ...item,
      n: 0,
      score: 0,
      pn: 0,
      pre: 0,
      post: 0,
      fanN: 0,
      fan: 0,
      non: 0,
      rec: [0, 0, 0],
      reg: [0, 0],
      family: [0, 0],
      langs: [[langName, 0, 0]]
    };
  });

  coming = (raw.upcoming || []).map(item => ({
    ...item,
    hype: 0,
    n: 0,
    wait: 0
  }));
}

function art(f) {
  const uid = f.id || 'x';
  if (f.theme === 'fire') {
    return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="fire-${uid}" x2="0" y2="1"><stop stop-color="#ed975a"/><stop offset="1" stop-color="#3c141b"/></linearGradient></defs><rect width="200" height="250" fill="url(#fire-${uid})"/><circle cx="126" cy="72" r="53" fill="#ffb66e" opacity=".7"/><path d="M0 143 43 95 68 136 105 94 160 132 200 88V250H0Z" fill="#63302c"/><path d="M0 178 35 151 64 168 92 141 123 170 170 132 200 159V250H0Z" fill="#311d25"/><path d="M75 230 82 145 95 123 112 123 126 145 135 230Z" fill="#14151c"/><circle cx="104" cy="108" r="16" fill="#14151c"/><path d="M12 210 27 164 37 205 49 176 59 230M151 220 163 169 173 202 185 159 200 220" fill="#e96d37" opacity=".7"/><g fill="#ffd28b"><circle cx="31" cy="47" r="1.5"/><circle cx="166" cy="112" r="2"/><circle cx="58" cy="164" r="1.8"/></g></svg>`;
  }
  if (f.theme === 'rain') {
    return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="200" height="250" fill="#315b70"/><circle cx="105" cy="65" r="54" fill="#d9bca1" opacity=".65"/><path d="M0 143 26 127 26 152 51 110 51 153 76 134 76 166 133 132 133 157 169 116 169 156 200 130V250H0Z" fill="#203b50"/><path d="M0 193 Q100 172 200 193V250H0" fill="#172b3c"/><path d="M35 126Q100 58 165 126Q146 118 125 126Q100 118 75 126Q56 118 35 126" fill="#d37468"/><path d="M100 125V188" stroke="#e0c6ad" stroke-width="2"/><circle cx="84" cy="145" r="12" fill="#101d2b"/><circle cx="116" cy="148" r="11" fill="#101d2b"/><path d="M65 222 73 159 93 159 104 222ZM99 222 107 161 124 161 137 222Z" fill="#101d2b"/><g stroke="#b3dae6" opacity=".5">${Array.from({ length: 20 }, (_, i) => `<path d="M${i * 13 - 30} ${i % 3 * 24}l-19 53m42 62-19 53"/>`).join('')}</g></svg>`;
  }
  if (f.theme === 'cosmos') {
    return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="cos-${uid}" x2="0" y2="1"><stop stop-color="#0b1428"/><stop offset="1" stop-color="#22193d"/></linearGradient></defs><rect width="200" height="250" fill="url(#cos-${uid})"/><circle cx="122" cy="88" r="64" fill="#3a6ea5" opacity=".45"/><circle cx="122" cy="88" r="46" fill="#6fb4e8" opacity=".35"/><ellipse cx="100" cy="112" rx="88" ry="18" transform="rotate(-18 100 112)" fill="none" stroke="#f8c76c" stroke-width="2" opacity=".6"/><path d="M0 195 Q100 165 200 195 V250 H0 Z" fill="#10121c"/><circle cx="96" cy="168" r="11" fill="#e6edf5"/><path d="M84 235 L90 180 L103 180 L110 235 Z" fill="#1b2336"/><g fill="#fff"><circle cx="28" cy="34" r="1.4"/><circle cx="164" cy="42" r="1.8"/><circle cx="52" cy="82" r="1"/><circle cx="172" cy="138" r="1.5"/><circle cx="38" cy="146" r="1.2"/></g></svg>`;
  }
  if (f.theme === 'sakura') {
    return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="sak-${uid}" x2="0" y2="1"><stop stop-color="#2e1d3b"/><stop offset="1" stop-color="#693451"/></linearGradient></defs><rect width="200" height="250" fill="url(#sak-${uid})"/><circle cx="100" cy="82" r="48" fill="#ffe1cb" opacity=".82"/><path d="M0 168 L58 134 L112 158 L168 122 L200 144 V250 H0 Z" fill="#23162b"/><path d="M18 175 H182 M42 150 H158 M58 150 V220 M142 150 V220" stroke="#140c1a" stroke-width="7"/><g fill="#ffb7cc" opacity=".85"><circle cx="42" cy="48" r="6"/><circle cx="62" cy="36" r="8"/><circle cx="145" cy="52" r="7"/><circle cx="164" cy="70" r="5"/><circle cx="84" cy="114" r="3"/><circle cx="128" cy="130" r="3.5"/></g></svg>`;
  }
  if (f.theme === 'seoul') {
    return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="seo-${uid}" x2="0" y2="1"><stop stop-color="#23314c"/><stop offset="1" stop-color="#4e354f"/></linearGradient></defs><rect width="200" height="250" fill="url(#seo-${uid})"/><circle cx="72" cy="74" r="44" fill="#f3b699" opacity=".65"/><path d="M0 170 H35 V125 H55 V170 H85 V105 H108 V170 H142 V135 H170 V170 H200 V250 H0 Z" fill="#181c2b"/><rect x="93" y="58" width="6" height="55" fill="#181c2b"/><circle cx="96" cy="56" r="4" fill="#f8c76c"/><g fill="#f8c76c" opacity=".55"><rect x="42" y="135" width="5" height="7"/><rect x="92" y="120" width="6" height="8"/><rect x="148" y="144" width="5" height="7"/></g></svg>`;
  }
  if (f.theme === 'neon') {
    return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="neo-${uid}" x2="1" y2="1"><stop stop-color="#111626"/><stop offset="1" stop-color="#35142b"/></linearGradient></defs><rect width="200" height="250" fill="url(#neo-${uid})"/><circle cx="100" cy="96" r="52" fill="none" stroke="#7ee4bf" stroke-width="3" opacity=".65"/><circle cx="100" cy="96" r="36" fill="none" stroke="#f08b8e" stroke-width="2" opacity=".65"/><path d="M20 198 L65 148 L100 170 L142 126 L180 198" fill="none" stroke="#f8c76c" stroke-width="3"/><path d="M0 200 H200 V250 H0 Z" fill="#0d0f17"/><circle cx="100" cy="164" r="12" fill="#141824"/></svg>`;
  }
  if (f.theme === 'noir') {
    return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="200" height="250" fill="#161820"/><polygon points="100,20 190,250 10,250" fill="#f8c76c" opacity=".16"/><circle cx="100" cy="92" r="24" fill="#0c0d12"/><path d="M70 250 L82 126 L118 126 L130 250 Z" fill="#0c0d12"/><rect x="0" y="195" width="200" height="55" fill="#090a0f" opacity=".8"/></svg>`;
  }
  if (f.theme === 'storm') {
    return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="stm-${uid}" x2="0" y2="1"><stop stop-color="#1e2538"/><stop offset="1" stop-color="#3f1e28"/></linearGradient></defs><rect width="200" height="250" fill="url(#stm-${uid})"/><path d="M126 18 L92 98 L122 98 L82 184" fill="none" stroke="#f8c76c" stroke-width="4" stroke-linecap="round"/><path d="M0 180 L45 140 L95 170 L150 132 L200 172 V250 H0 Z" fill="#12141c"/><circle cx="100" cy="148" r="14" fill="#0c0e14"/></svg>`;
  }
  if (f.theme === 'frost') {
    return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="frs-${uid}" x2="0" y2="1"><stop stop-color="#223b52"/><stop offset="1" stop-color="#162030"/></linearGradient></defs><rect width="200" height="250" fill="url(#frs-${uid})"/><circle cx="100" cy="78" r="46" fill="#d8ecff" opacity=".6"/><path d="M0 164 L52 122 L98 156 L154 118 L200 158 V250 H0 Z" fill="#1b2b3d"/><g fill="#eef7ff" opacity=".7"><circle cx="40" cy="50" r="2"/><circle cx="150" cy="40" r="2.2"/><circle cx="74" cy="110" r="1.6"/><circle cx="132" cy="100" r="1.8"/></g></svg>`;
  }
  return `<svg viewBox="0 0 200 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><rect width="200" height="250" fill="#6c6750"/><circle cx="109" cy="72" r="53" fill="#e6c783"/><path d="M0 139 28 100 59 130 92 89 143 130 173 97 200 131V250H0Z" fill="#777151"/><path d="M0 175H20V105H36V94H48V105H64V160H80V123H95V113H108V123H122V160H143V105H157V94H170V105H185V175H200V250H0Z" fill="#3b3a32"/><path d="M0 203 75 181 135 185 200 208V250H0Z" fill="#272923"/><circle cx="103" cy="170" r="10" fill="#171b1c"/><path d="M83 240 91 181 116 181 125 240Z" fill="#171b1c"/><path d="M128 171 130 237" stroke="#181b1c" stroke-width="3"/><path d="M130 171 151 179 130 185" fill="#b76443"/></svg>`;
}
