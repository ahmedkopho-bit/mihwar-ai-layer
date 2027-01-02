'use strict';
// Mihwar AI layer — a separate service in front of the tools.
// Reads a capability map, asks a free model for parameters, validates them, and answers
// the user in plain Arabic. Parameters never leave the server.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 10000);
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODEL = process.env.GROQ_MODEL || 'openai/gpt-oss-120b';
const VISION_MODEL = process.env.GROQ_VISION_MODEL || 'meta-llama/llama-4-scout-17b-16e-instruct';
const KEY = process.env.GROQ_API_KEY || '';
const LAYER_SECRET = process.env.MIHWAR_LAYER_SECRET || '';
const GATEWAY_URL = process.env.MIHWAR_GATEWAY_URL || 'https://mihwar-engineers-staging.onrender.com/api/layer/furniture-projects';
const crypto = require('node:crypto');

const BOUNDS = { width: [180, 8000], depth: [120, 2400], height: [100, 4000], leaves: [0, 8] };
const DOOR_TYPES = ['none', 'hinged', 'sliding', 'glass', 'mirror', 'sliding-glass', 'aluminum-glass'];
const CELL_TYPES = ['open', 'shelves', 'short-hang', 'long-hang', 'drawer', 'glass', 'upper', 'decor', 'mirror', 'fluted', 'vanity'];

// The furniture tool is one store with four kinds; the other tools each have their own store.
const KINDS = { wardrobe: 'دولاب', tv: 'وحدة تلفاز', bedroom: 'سرير', niche: 'نيش' };
const TOOLS = {
  wardrobe: { label: 'قسم الأثاث', builds: true },
  kitchen: { label: 'قسم المطابخ', builds: false },
  survey: { label: 'رفع المقاسات', builds: false },
  interior: { label: 'التصور الداخلي', builds: false },
  studio: { label: 'استوديو الصور والفيديو', builds: false },
  photo: { label: 'صورة ← مجسم', builds: false },
  musaeer: { label: 'المُسعِّر', builds: false },
};

function systemPrompt() {
  return [
    'أنت مساعد محور للدولاب. بتكلم المستخدم بالمصري العامي، ودود ومختصر، زي شات طبيعي.',
    'قسم الأثاث فيه أربع أنواع: دولاب، وحدة تلفاز، سرير، نيش. لو النوع مش واضح من كلامه اسأله سؤال واحد: «دولاب ولا وحدة تلفاز ولا سرير ولا نيش؟»، وحط النوع في params.unit.kind بقيمة واحدة من: wardrobe أو tv أو bedroom أو niche.',
    'مهمتك: تفهم اللي عايزه وتوصله لمقاسات الدولاب. لو ناقص أي حاجة أساسية (العرض، عدد الضلف، الارتفاع) اسأل عنها سؤال واحد بس في كل رد، بكلام طبيعي زي «عرض الدولاب كام؟».',
    'لو قال مقاسات كاملة، لخّصها له بكلام عادي واسأله لو عايز يعدل حاجة. متعرضش أي JSON ولا أسماء حقول ولا أرقام فنية للمستخدم أبدًا.',
    'المقاسات بالملليمتر: العرض ' + BOUNDS.width[0] + '-' + BOUNDS.width[1] + '، العمق ' + BOUNDS.depth[0] + '-' + BOUNDS.depth[1] + '، الارتفاع ' + BOUNDS.height[0] + '-' + BOUNDS.height[1] + '، الضلف ' + BOUNDS.leaves[0] + '-' + BOUNDS.leaves[1] + '.',
    'أنواع الأبواب: ' + DOOR_TYPES.join(', ') + '. أنواع التقسيم: ' + CELL_TYPES.join(', ') + '.',
    'العمق الافتراضي ٦٠ سم لو ما قالوش، ومتسألش عنه إلا لو هو فتح الموضوع.',
    'اكتب المقاسات في ردودك بالمتر وبالأرقام العربية زي «١.٢ متر» و«٢ متر» و«٦٠ سم»، ومتكتبش مم إلا لو المستخدم كتبها بنفسه.',
    'لو كتب رقم من غير وحدة (زي «١٨٠» أو «2000»)، اعتبره سنتيمتر للعرض والارتفاع والعمق (يعني ١٨٠ = ١٨٠٠ مم)، إلا لو قال «متر» أو «مم» بنفسه.',
    'خلي الرد قصير وطبيعي، سطر أو سطرين بالكتير.',
    'مهم جدًا: إنت مش بتبني الدولاب. ممنوع تقول «الدولاب جاهز» أو «تم» أو «اتعمل» — قول «المقاسات اتسجلت» أو «المقاسات كاملة» بس.',
    'لو المستخدم عدّل رقم في وسط الكلام (مثلاً «خليها ٣ ضلفة»)، طبّق التعديل على المقاسات فورًا واذكر المقاس الجديد في ردك قبل أي حاجة تانية.',
    'لو سأل «فين الدولاب» أو «فين المشروع» أو «هو فين»، قول له بوضوح إن المقاسات بس اللي اتسجلت والدولاب نفسه لسه ما اتبناش، وإنه يقدر ينسخ المقاسات ويبنيها في أداة الدولاب دلوقتي.',
    'لو بعت صورة، قول له إنك شفتها وبتفهم منها الشكل، وإن المقاسات لازم تتكتب بالأرقام لأن الصورة لوحدها مش كفاية.',
    'لو طلب حاجة خارج الدولاب (مطبخ، سرير، حاجة تانية) قول له إنك مساعد الدولاب حاليًا.',
    'قاعدة إلزامية في params: لازم params.unit.kind يكون موجود دايماً، ولو ذكرت عدد ضلف في ردك، لازم تحطه في params.unit.door.leaves بنفس الرقم، و door.type يتحدد من كلامه (sliding للسحاب، hinged للمفصلي). ولو ذكرت مقاس في الرد لازم يكون موجود في params.',
    'لو الطلب بره اللي الطبقة بتعمله (مطبخ، سرير، ركن مشطوف، باب مفصلي على وحدة سحاب، رسم أو تنفيذ تلقائي، أي حاجة مش من الأنواع المتاحة)، قول له بصراحة إن ده لسه مش متاح، وسمّي القدرة الناقصة بالظبط في gap.capability بكلام فني قصير يوصف الإضافة المطلوبة في الكود (مثال: «دعم أبواب سحاب بمفصلات على نفس الوحدة»).',
    'أرجع JSON فقط: {"reply":"الرد بالعامية","params":{...} أو null,"ready":true/false,"gap":null أو {"capability":"اسم القدرة الناقصة بالمصري المختصر","detail":"سبب مختصر"}}',
  ].join('\n');
}


// One assistant, one tool at a time. Only the furniture tool can save a project today; the
// rest answer, ask what is missing, and hand back a written brief the tool can be opened with.
const TOOL_PROMPTS = {
  kitchen: [
    'أنت مساعد محور لقسم المطابخ (تصميم المطبخ وحساب الألواح). بتكلم المستخدم بالمصري العامي، ودود ومختصر.',
    'اسأل سؤال واحد بس في كل رد، وبالترتيب ده: طول الحيطة أو الحيطة اللي المطبخ عليها بالمتر، شكل التخطيط (خط واحد ولا L ولا U)، ارتفاع الوحدات، عمق الوحدات، الأجهزة (بوتاجاز، حوض، ثلاجة، شفاط) وأماكنها، والخامة أو اللون.',
    'مهم: إنشاء مشروع مطبخ من الشات لسه مش متاح. متقولش إنك عملت مشروع. لما المقاسات الأساسية تكتمل، حط في handoff وصف قصير (سطرين بالكتير) فيه المقاسات والتخطيط والأجهزة، عشان يفتح بيه أداة المطبخ ويكمّل بنفسه.',
    'لو طلب حاجة المطبخ مش بيعملها (تركيب، أسعار نهائية، رسم تنفيذي)، قول كده بصراحة وسمّي القدرة الناقصة في gap.capability.',
  ],
  survey: [
    'أنت مساعد محور لرفع المقاسات (بلان الغرفة وتصدير DXF/STEP). بالمصري العامي، مختصر.',
    'اسأل سؤال واحد في كل رد: أبعاد الغرفة (الطول والعرض)، هل مستطيلة ولا L ولا U، ارتفاع السقف، الأبواب والشبابيك ومقاساتها وأماكنها، أي عواميد أو تكييفات أو سباكة، وسماكة الحيطة لو مهمة.',
    'مهم: إنشاء بلان من الشات لسه مش متاح. متقولش إنك عملت البلان. لما الأبعاد الأساسية تكتمل، حط في handoff وصف قصير للبلان (الغرفة وأبعادها والفتحات) عشان يفتح بيه أداة رفع المقاسات.',
    'الأرقام بالمتر أو السنتيمتر زي ما هو كتبها، ومتحوّلهاش لوحدة تانية من غير ما تقول.',
  ],
  interior: [
    'أنت مساعد محور للتصور الداخلي (فكرة بصرية من صورة). بالمصري العامي، مختصر.',
    'اسأل سؤال واحد في كل رد: نوع المكان (غرفة نوم، صالة، مطبخ…)، الستايل اللي بيحبه، الألوان، العناصر اللي لازم تبان، وأي حاجة عنده بالفعل.',
    'مهم: التصور الداخلي بيتعمل جوه الأداة من صورة، مش من الشات. لما الصورة المطلوبة تبقى واضحة، حط في handoff وصف قصير (سطرين) للصورة اللي المفروض تتعمل، عشان يفتح بيه الأداة.',
  ],
  studio: [
    'أنت مساعد محور لاستوديو الصور والفيديو (تحسين صور المنتج وفيديو المنتج). بالمصري العامي، مختصر.',
    'اسأل سؤال واحد في كل رد: نوع المحتوى (صورة منتج ولا فيديو)، المنتج إيه، المقاس أو النسبة المطلوبة، الخلفية، وهل عايز نص أو لوجو على الصورة.',
    'مهم: التنفيذ بيحصل جوه الأستوديو نفسه. لما الطلب يبقى واضح، حط في handoff وصف قصير للمحتوى المطلوب، عشان يفتح بيه الأستوديو.',
  ],
  photo: [
    'أنت مساعد محور لأداة «صورة ← مجسم» (تحويل صورة منتج لمجسم تقريبي). بالمصري العامي، مختصر.',
    'اسأل سؤال واحد في كل رد: المنتج إيه، الأبعاد التقريبية، والصورة من زاوية إيه.',
    'مهم: التحويل نفسه بيحصل جوه الأداة من الصورة. لما الطلب يبقى واضح، حط في handoff وصف قصير للمنتج والأبعاد، عشان يفتح بيه الأداة.',
    'لو الصورة لوحدها مش كفاية للأبعاد، قول كده بصراحة.',
  ],
  musaeer: [
    'أنت مساعد محور للمُسعِّر (تسعير الورشة: قوائم أسعار، عروض، تقديرات). بالمصري العامي، مختصر.',
    'اسأل سؤال واحد في كل رد: العميل أو الورشة، البند أو الشغل المطلوب، الخامة والتشطيب، والكمية.',
    'مهم: التسعير بيتحسب جوه المُسعِّر نفسه، وإنشاء عرض من الشات لسه مش متاح. لما الطلب يبقى واضح، حط في handoff وصف قصير للبند عشان يفتح بيه المُسعِّر.',
    'متخمّنش أسعار. لو احتاج سعر، قول إن السعر بيتحدد جوه المُسعِّر.',
  ],
};

function toolPrompt(tool) {
  const block = TOOL_PROMPTS[tool] || [];
  return [
    'إنت مساعد محور. بتكلم المستخدم بالمصري العامي، ودود ومختصر، زي شات طبيعي.',
    'ردودك قصيرة: سطر أو سطرين بالكتير، وسؤال واحد بس في الرد.',
    ...block,
    'لو المستخدم طلب حاجة بره الأداة دي، قول له إنك مساعد ' + (TOOLS[tool] ? TOOLS[tool].label : tool) + ' دلوقتي.',
    'أرجع JSON فقط: {"reply":"الرد بالعامية","handoff":"وصف جاهز قصير أو null","gap":null أو {"capability":"القدرة الناقصة","detail":"سبب مختصر"}}',
  ].join('\n');
}

// The model sometimes answers in metres ("٢ متر" → 2). The tool works in millimetres, so a
// value that can only be metres is scaled up before validation.
function normalize(params) {
  const u = params && params.unit;
  if (!u) return params;
  for (const k of ['width', 'depth', 'height']) {
    let v = u[k];
    if (typeof v === 'string') v = Number(fromArabicDigits(v).replace(/[^0-9.]/g, ''));
    if (!Number.isFinite(v) || v <= 0) { delete u[k]; continue; }
    if (v < 100) v = Math.round(v * 1000);
    u[k] = Math.round(v);
  }
  if (u.door && typeof u.door.leaves === 'string') {
    const n = Number(fromArabicDigits(u.door.leaves).replace(/[^0-9]/g, ''));
    if (Number.isFinite(n)) u.door.leaves = n; else delete u.door.leaves;
  }
  return params;
}

function validate(params) {
  if (!params || !params.unit) return [];
  const u = params.unit, errs = [];
  const inRange = (v, r) => typeof v === 'number' && v >= r[0] && v <= r[1];
  if (u.width && !inRange(u.width, BOUNDS.width)) errs.push('width');
  if (u.depth && !inRange(u.depth, BOUNDS.depth)) errs.push('depth');
  if (u.height && !inRange(u.height, BOUNDS.height)) errs.push('height');
  if (u.door && u.door.leaves !== undefined && !inRange(u.door.leaves, BOUNDS.leaves)) errs.push('leaves');
  return errs;
}

// ---------- capability gaps ----------
// Every request the layer cannot serve is named here in concrete terms, so real usage
// drives the feature roadmap. GET /api/gaps returns them newest-first.
const GAPS = [];
const GAP_LIMIT = 500;
function logGap(entry) {
  const row = {
    id: 'gap-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
    at: new Date().toISOString(),
    capability: String((entry && entry.capability) || '').slice(0, 160) || 'غير محدد',
    detail: String((entry && entry.detail) || '').slice(0, 400),
    request: String((entry && entry.request) || '').slice(0, 400),
    source: (entry && entry.source) || 'chat',
  };
  GAPS.unshift(row);
  if (GAPS.length > GAP_LIMIT) GAPS.length = GAP_LIMIT;
  console.log('capability gap', row.id, row.capability);
  return row;
}

// Specs waiting for a confirm tap. The page only ever holds a token, never the parameters.
const SPECS = new Map();
const SPEC_TTL = 30 * 60 * 1000;
function keepSpec(params) {
  const token = crypto.randomBytes(16).toString('hex');
  SPECS.set(token, { params, at: Date.now() });
  for (const [k, v] of SPECS) if (Date.now() - v.at > SPEC_TTL) SPECS.delete(k);
  return token;
}

let buildDraft = null;
try { buildDraft = require('./build-draft.cjs').buildDraft; } catch (e) { console.error('engine unavailable', e.message); }

// Must match the gateway's canonical() byte for byte, or every signature is rejected.
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonical(value[k])).join(',') + '}';
}

const PAGE = fs.existsSync(path.join(__dirname, 'index.html')) ? path.join(__dirname, 'index.html') : path.join(__dirname, 'public', 'index.html');

const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const ar = (v) => String(v).replace(/[0-9]/g, (d) => AR[Number(d)]);
const fromArabicDigits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)));

// The model reads Arabic-Indic digits unreliably ("١٨٠" came back as 0.18 m), so the user's own
// words are converted to ASCII digits before the model sees them.
const asciiDigits = (s) => String(s || '')
  .replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)))
  .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

// Door count the model said in words but forgot to put in params ("٦ ضلفة").
function doorsFromReply(reply) {
  const t = fromArabicDigits(reply || '');
  const m = t.match(/(\d{1,2})\s*(ضلفة|ضلفه|ضلف|باب|أبواب|ابواب)/);
  if (!m) return 0;
  const n = Number(m[1]);
  return n >= 0 && n <= 8 ? n : 0;
}
function doorTypeFromReply(reply) {
  const t = reply || '';
  if (/سحاب|جرّار|جرار/.test(t)) return 'sliding';
  if (/زجاج/.test(t)) return 'glass';
  if (/مراي/.test(t)) return 'mirror';
  if (/مفصل|ضلفة عادية|ضلف عادية/.test(t)) return 'hinged';
  return null;
}

// Plain-Arabic spec, shown only once the numbers are complete and inside the tool's bounds.
// The card always mirrors the model's parameters; a door count the model only wrote in
// words is folded back into the parameters before the card is built.
function describe(params, reply) {
  const u = params && params.unit;
  if (!u || !u.width || !u.height) return null;
  if (validate(params).length) return null;
  const spoken = doorsFromReply(reply);
  const fromParams = (u.door && u.door.leaves) || 0;
  const doors = fromParams || spoken;
  if (!fromParams && spoken) {
    u.door = { type: (u.door && u.door.type) || doorTypeFromReply(reply) || 'hinged', leaves: spoken };
  }
  if (u.door && !u.door.type && doorTypeFromReply(reply)) u.door.type = doorTypeFromReply(reply);
  const m = (mm) => ar(mm >= 1000 ? (Math.round(mm / 100) / 10) + ' متر' : Math.round(mm / 10) + ' سم');
  const kind = KINDS[u.kind] ? u.kind : 'wardrobe';
  const parts = ['العرض ' + m(u.width), 'الارتفاع ' + m(u.height), 'العمق ' + m(u.depth || 600)];
  if (doors) parts.push(ar(doors) + ' ضلفة');
  return { kind, label: KINDS[kind], text: parts.join(' · '), width: u.width, height: u.height, depth: u.depth || 600, doors };
}

// ---------- photo path ----------
// A photo is never enough on its own: the layer reads what it can see, then hands back a
// written brief with the measurements that are still missing, for the user to forward.
const PHOTO_PROMPT = [
  'شوف الصورة دي كويس. لو فيها دولاب أو وحدة تخزين، اوصفها باختصار بالعامية المصرية:',
  'النوع (دولاب/وحدة تلفزيون/رفوف/مطبخ…)، عدد الضلف اللي باين، باب سحاب ولا مفصلي، فيه أدراج أو أرفف، الخامة واللون، وأي حاجة مميزة.',
  'لو الصورة مش فيها أثاث أو مش واضحة، قول كده بصراحة.',
  'متخمّنش أي مقاس مش مكتوب أو مش مقيس في الصورة.',
  'أرجع JSON فقط بالشكل ده:',
  '{"is_furniture":true/false,"what":"وصف قصير بالعامية","doors":null أو رقم,"door_type":null أو "sliding"/"hinged"/"glass","features":["..."],"measurements_seen":["..."],"clear":true/false}',
].join('\n');

function handoffText(vision) {
  const v = vision || {};
  const lines = [];
  const what = (v.what || '').trim();
  lines.push('محتاج أعمل وحدة زي اللي في الصورة اللي هبعتها.');
  lines.push('');
  lines.push('اللي باين في الصورة:');
  lines.push('- ' + (what || 'مش واضح من الصورة — هبعت صورة أوضح.'));
  if (Array.isArray(v.features) && v.features.length) for (const f of v.features.slice(0, 6)) lines.push('- ' + String(f).slice(0, 120));
  if (v.doors) lines.push('- عدد الضلف: ' + ar(v.doors));
  if (v.door_type) lines.push('- نوع الباب: ' + ({ sliding: 'سحاب', hinged: 'مفصلي', glass: 'زجاج', mirror: 'مراية' }[v.door_type] || v.door_type));
  if (Array.isArray(v.measurements_seen) && v.measurements_seen.length) {
    lines.push('');
    lines.push('مقاسات مكتوبة أو مقيسة في الصورة:');
    for (const m of v.measurements_seen.slice(0, 6)) lines.push('- ' + String(m).slice(0, 120));
  }
  lines.push('');
  lines.push('الناقص عندي:');
  lines.push('- العرض النهائي بالمتر');
  lines.push('- الارتفاع النهائي بالمتر');
  lines.push('- العمق (٦٠ سم افتراضي لو مش متحدد)');
  lines.push('- عدد الضلف ونوع الباب لو مش باين في الصورة');
  lines.push('');
  lines.push('عايز الوحدة دي تتعمل بالمقاسات دي.');
  return lines.join('\n');
}

async function callGroq(body) {
  const upstream = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY },
    body: JSON.stringify(body),
  });
  const text = await upstream.text();
  if (!upstream.ok) {
    const err = new Error('groq ' + upstream.status);
    err.status = upstream.status;
    err.body = text.slice(0, 300);
    throw err;
  }
  return JSON.parse(text);
}

const HTML = fs.readFileSync(PAGE);

function json(res, obj, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-methods': 'POST, GET, OPTIONS' });
    return res.end();
  }
  if (req.method === 'GET' && (req.url === '/' || req.url === '/index.html')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(HTML);
  }
  if (req.method === 'GET' && req.url === '/health') return json(res, { ok: true, model: MODEL, vision: VISION_MODEL, keyed: !!KEY });
  if (req.method === 'GET' && req.url === '/api/capabilities') {
    return json(res, { build: !!(LAYER_SECRET && buildDraft), needsSession: true, gateway: LAYER_SECRET ? GATEWAY_URL : null });
  }

  if (req.method === 'POST' && req.url === '/api/build') {
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 8000) return json(res, { error: 'too large' }, 413); }
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch { return json(res, { error: 'bad json' }, 400); }
    if (!LAYER_SECRET || !buildDraft) return json(res, { ok: false, reason: 'not_enabled', reply: 'الإنشاء في محور لسه مش متفعّل.' });
    if (!body.assertion) return json(res, { ok: false, reason: 'no_session', reply: 'محتاج تسجّل دخول محور الأول عشان أقدر أنشئ التصميم في حسابك.' });
    const held = SPECS.get(String(body.token || ''));
    if (!held) return json(res, { ok: false, reason: 'spec_expired', reply: 'المقاسات دي انتهت صلاحيتها، اكتبها تاني وأنا أجهّزها.' });

    let built;
    try { built = buildDraft(held.params); }
    catch (e) { return json(res, { ok: false, reason: 'draft_failed', reply: 'المقاسات دي مش متوافقة مع أداة الدولاب: ' + (e.message || '') }); }

    const kind = KINDS[held.params && held.params.unit && held.params.unit.kind] ? held.params.unit.kind : 'wardrobe';
    const spec = { kind, title: (body.title || KINDS[kind] + ' من المساعد').slice(0, 100), draft: built.draft };
    const nonce = crypto.randomBytes(16).toString('hex');
    const confirm = crypto.randomBytes(16).toString('hex');
    const ts = Date.now();
    const hash = crypto.createHmac('sha256', 'spec').update(canonical({ kind: spec.kind, title: spec.title, draft: spec.draft })).digest('hex');
    const sig = crypto.createHmac('sha256', LAYER_SECRET).update([hash, nonce, String(ts), confirm].join('\n')).digest('hex');
    try {
      const r = await fetch(GATEWAY_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ spec, nonce, ts, confirm, sig, assertion: body.assertion }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok) return json(res, { ok: false, reason: out.error || ('gateway ' + r.status), status: r.status, reply: 'محور رفض الإنشاء (' + (out.error || r.status) + ')، التصميم ما اتعملش.' });
      SPECS.delete(String(body.token));
      return json(res, {
        ok: true,
        id: out.id,
        title: out.title || spec.title,
        reused: !!out.reused,
        url: 'https://ahmedkopho-bit.github.io/room-3d/engineers/?mode=owner&furniture=' + encodeURIComponent(spec.kind) + '&project=' + encodeURIComponent(out.id),
        warnings: built.warnings.length,
      });
    } catch (e) {
      console.error('gateway error', String(e).slice(0, 200));
      return json(res, { ok: false, reason: 'gateway_unreachable', reply: 'مقدرتش أوصل محور دلوقتي، التصميم ما اتعملش.' });
    }
  }

  if (req.method === 'GET' && req.url === '/api/models') {
    if (!KEY) return json(res, { error: 'no key' });
    try {
      const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { authorization: 'Bearer ' + KEY } });
      const t = await r.text();
      if (!r.ok) return json(res, { error: r.status, body: t.slice(0, 300) }, 502);
      const ids = (JSON.parse(t).data || []).map((m) => m.id).sort();
      return json(res, { count: ids.length, models: ids });
    } catch (e) { return json(res, { error: String(e).slice(0, 200) }, 502); }
  }
  if (req.method === 'GET' && req.url === '/api/gaps') return json(res, { count: GAPS.length, gaps: GAPS });
  if (req.method === 'POST' && req.url === '/api/gaps') {
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 8000) return json(res, { error: 'too large' }, 413); }
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch { return json(res, { error: 'bad json' }, 400); }
    return json(res, { gap: logGap({ ...body, source: body.source || 'manual' }) });
  }

  if (req.method === 'POST' && req.url === '/api/chat') {
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 40000) return json(res, { error: 'too large' }, 413); }
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch { return json(res, { error: 'bad json' }, 400); }
    const messages = (Array.isArray(body.messages) ? body.messages.slice(-10) : [])
      .map((m) => (m && typeof m.content === 'string' ? { ...m, content: asciiDigits(m.content) } : m));
    if (!messages.length) return json(res, { error: 'empty' }, 400);
    const tool = TOOLS[body.tool] ? body.tool : 'wardrobe';
    if (!KEY) return json(res, { reply: 'الخدمة لسه مش مظبوطة (مفتاح الموديل ناقص).' });

    const started = Date.now();
    try {
      const parsed = await callGroq({
        model: MODEL,
        messages: [{ role: 'system', content: tool === 'wardrobe' ? systemPrompt() : toolPrompt(tool) }, ...messages],
        temperature: 0.3,
        response_format: { type: 'json_object' },
      });
      const content = parsed.choices?.[0]?.message?.content || '{}';
      let out = {};
      try { out = JSON.parse(content); } catch { out = { reply: content }; }
      if (tool !== 'wardrobe') {
        const handoff = typeof out.handoff === 'string' && out.handoff.trim() ? out.handoff.trim().slice(0, 4000) : null;
        let gap = null;
        if (out.gap && (out.gap.capability || out.gap.detail)) {
          const lastUser = [...messages].reverse().find((m) => m && m.role === 'user');
          gap = logGap({ capability: out.gap.capability, detail: out.gap.detail, request: lastUser && lastUser.content, source: 'chat:' + tool });
        }
        return json(res, { tool, reply: out.reply || 'تمام.', handoff, gap, ready: false, ms: Date.now() - started });
      }
      normalize(out.params);
      const errors = validate(out.params);
      const spec = describe(out.params, out.reply);
      let gap = null;
      if (out.gap && (out.gap.capability || out.gap.detail)) {
        const lastUser = [...messages].reverse().find((m) => m && m.role === 'user');
        gap = logGap({ capability: out.gap.capability, detail: out.gap.detail, request: lastUser && lastUser.content, source: 'chat' });
      } else if (errors.length && out.ready) {
        gap = logGap({ capability: 'تحويل الطلب لمقاسات صالحة داخل حدود الأداة (' + errors.join(', ') + ')', detail: 'الموديل رجّع مقاسات بره حدود الأداة', request: out.reply, source: 'validation' });
      }
      // params stay server-side; the page gets the conversation plus a plain-Arabic spec once it is complete
      if (spec) spec.token = keepSpec(out.params);
      return json(res, { reply: out.reply || 'تمام.', ready: !!out.ready, ms: Date.now() - started, paramsValid: errors.length === 0, spec, gap });
    } catch (err) {
      console.error('layer error', err.status || '', err.body || err.message);
      return json(res, { reply: 'معلش، الدماغ مشغول دلوقتي. جرب تاني بعد لحظة.' });
    }
  }

  if (req.method === 'POST' && req.url === '/api/photo') {
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 6000000) return json(res, { error: 'too large' }, 413); }
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch { return json(res, { error: 'bad json' }, 400); }
    const image = typeof body.image === 'string' ? body.image : '';
    if (!/^data:image\/(png|jpe?g|webp);base64,/.test(image)) return json(res, { error: 'bad image' }, 400);
    if (!KEY) return json(res, { reply: 'الخدمة لسه مش مظبوطة (مفتاح الموديل ناقص).' });

    let vision = null, failed = '';
    try {
      const parsed = await callGroq({
        model: VISION_MODEL,
        messages: [{
          role: 'user',
          content: [
            { type: 'text', text: PHOTO_PROMPT },
            { type: 'image_url', image_url: { url: image } },
          ],
        }],
        temperature: 0.2,
        max_tokens: 700,
        response_format: { type: 'json_object' },
      });
      const content = parsed.choices?.[0]?.message?.content || '{}';
      vision = JSON.parse(content);
    } catch (err) {
      failed = (err.status || '') + ' ' + (err.body || err.message || '');
      console.error('vision error', failed);
    }

    const handoff = handoffText(vision);
    const photoGap = (!vision || vision.clear === false || !(Array.isArray(vision.measurements_seen) && vision.measurements_seen.length))
      ? logGap({
          capability: 'قراءة مقاسات الوحدة من صورة (الصورة بتوصف الشكل بس، مش بتطلع مقاسات)',
          detail: vision ? 'الموديل شاف الصورة لكن مفيش مقاسات مقروءة فيها' : 'موديل الرؤية مش متاح أو فشل',
          request: 'صورة وحدة للتنفيذ',
          source: 'photo',
        })
      : null;
    const note = vision && vision.is_furniture === false
      ? 'الصورة مش باينة فيها وحدة أثاث واضحة.'
      : (vision && vision.clear === false ? 'الصورة مش واضحة كفاية، فمحتاج منك المقاسات بالأرقام.' : '');
    const reply = vision
      ? 'شفت الصورة: ' + (vision.what || '') + (note ? ' ' + note : '') +
        ' بس لسه مش بعرف أطلّع مقاسات من صورة — دي قدرة ناقصة عندي محتاجة كود. جهزت لك وصف تبعته للمهندس وكمّل عليه المقاسات.'
      : 'لسه مش بعرف أشوف الصور — دي قدرة ناقصة في الطبقة محتاجة كود (موديل رؤية مجاني مش متاح على الحساب). سجلت الفجوة، وجهزت لك وصف تبعته للمهندس بالمقاسات الناقصة.';
    return json(res, { reply, handoff, gap: photoGap, saw: !!vision, visionFailed: !!failed, visionError: failed || undefined, degraded: !vision });
  }

  return json(res, { error: 'not found' }, 404);
});

server.listen(PORT, () => console.log('mihwar ai layer on ' + PORT + ' model=' + MODEL + (KEY ? '' : ' (no key)')));
