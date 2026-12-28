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

const BOUNDS = { width: [180, 8000], depth: [120, 2400], height: [100, 4000], leaves: [0, 8] };
const DOOR_TYPES = ['none', 'hinged', 'sliding', 'glass', 'mirror', 'sliding-glass', 'aluminum-glass'];
const CELL_TYPES = ['open', 'shelves', 'short-hang', 'long-hang', 'drawer', 'glass', 'upper', 'decor', 'mirror', 'fluted', 'vanity'];

function systemPrompt() {
  return [
    'أنت مساعد محور للدولاب. بتكلم المستخدم بالمصري العامي، ودود ومختصر، زي شات طبيعي.',
    'مهمتك: تفهم اللي عايزه وتوصله لمقاسات الدولاب. لو ناقص أي حاجة أساسية (العرض، عدد الضلف، الارتفاع) اسأل عنها سؤال واحد بس في كل رد، بكلام طبيعي زي «عرض الدولاب كام؟».',
    'لو قال مقاسات كاملة، لخّصها له بكلام عادي واسأله لو عايز يعدل حاجة. متعرضش أي JSON ولا أسماء حقول ولا أرقام فنية للمستخدم أبدًا.',
    'المقاسات بالملليمتر: العرض ' + BOUNDS.width[0] + '-' + BOUNDS.width[1] + '، العمق ' + BOUNDS.depth[0] + '-' + BOUNDS.depth[1] + '، الارتفاع ' + BOUNDS.height[0] + '-' + BOUNDS.height[1] + '، الضلف ' + BOUNDS.leaves[0] + '-' + BOUNDS.leaves[1] + '.',
    'أنواع الأبواب: ' + DOOR_TYPES.join(', ') + '. أنواع التقسيم: ' + CELL_TYPES.join(', ') + '.',
    'العمق الافتراضي ٦٠ سم لو ما قالوش، ومتسألش عنه إلا لو هو فتح الموضوع.',
    'اكتب المقاسات في ردودك بالمتر وبالأرقام العربية زي «١.٢ متر» و«٢ متر» و«٦٠ سم»، ومتكتبش مم إلا لو المستخدم كتبها بنفسه.',
    'خلي الرد قصير وطبيعي، سطر أو سطرين بالكتير.',
    'مهم جدًا: إنت مش بتبني الدولاب. ممنوع تقول «الدولاب جاهز» أو «تم» أو «اتعمل» — قول «المقاسات اتسجلت» أو «المقاسات كاملة» بس.',
    'لو المستخدم عدّل رقم في وسط الكلام (مثلاً «خليها ٣ ضلفة»)، طبّق التعديل على المقاسات فورًا واذكر المقاس الجديد في ردك قبل أي حاجة تانية.',
    'لو سأل «فين الدولاب» أو «فين المشروع» أو «هو فين»، قول له بوضوح إن المقاسات بس اللي اتسجلت والدولاب نفسه لسه ما اتبناش، وإنه يقدر ينسخ المقاسات ويبنيها في أداة الدولاب دلوقتي.',
    'لو بعت صورة، قول له إنك شفتها وبتفهم منها الشكل، وإن المقاسات لازم تتكتب بالأرقام لأن الصورة لوحدها مش كفاية.',
    'لو طلب حاجة خارج الدولاب (مطبخ، سرير، حاجة تانية) قول له إنك مساعد الدولاب حاليًا.',
    'قاعدة إلزامية في params: لو ذكرت عدد ضلف في ردك، لازم تحطه في params.unit.door.leaves بنفس الرقم، و door.type يتحدد من كلامه (sliding للسحاب، hinged للمفصلي). ولو ذكرت مقاس في الرد لازم يكون موجود في params.',
    'أرجع JSON فقط: {"reply":"الرد بالعامية","params":{"intent":"createUnit","unit":{"width":0,"depth":600,"height":0,"door":{"type":"hinged","leaves":0},"columns":[]}} أو null,"ready":true/false}',
  ].join('\n');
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

const PAGE = fs.existsSync(path.join(__dirname, 'index.html')) ? path.join(__dirname, 'index.html') : path.join(__dirname, 'public', 'index.html');

const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
const ar = (v) => String(v).replace(/[0-9]/g, (d) => AR[Number(d)]);
const fromArabicDigits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => String(AR.indexOf(d)));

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
  const parts = ['العرض ' + m(u.width), 'الارتفاع ' + m(u.height), 'العمق ' + m(u.depth || 600)];
  if (doors) parts.push(ar(doors) + ' ضلفة');
  return { text: parts.join(' · '), width: u.width, height: u.height, depth: u.depth || 600, doors };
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

  if (req.method === 'POST' && req.url === '/api/chat') {
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 40000) return json(res, { error: 'too large' }, 413); }
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch { return json(res, { error: 'bad json' }, 400); }
    const messages = Array.isArray(body.messages) ? body.messages.slice(-10) : [];
    if (!messages.length) return json(res, { error: 'empty' }, 400);
    if (!KEY) return json(res, { reply: 'الخدمة لسه مش مظبوطة (مفتاح الموديل ناقص).' });

    const started = Date.now();
    try {
      const parsed = await callGroq({
        model: MODEL,
        messages: [{ role: 'system', content: systemPrompt() }, ...messages],
        temperature: 0.3,
        response_format: { type: 'json_object' },
      });
      const content = parsed.choices?.[0]?.message?.content || '{}';
      let out = {};
      try { out = JSON.parse(content); } catch { out = { reply: content }; }
      const errors = validate(out.params);
      const spec = describe(out.params, out.reply);
      // params stay server-side; the page gets the conversation plus a plain-Arabic spec once it is complete
      return json(res, { reply: out.reply || 'تمام.', ready: !!out.ready, ms: Date.now() - started, paramsValid: errors.length === 0, spec });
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
    const note = vision && vision.is_furniture === false
      ? 'الصورة مش باينة فيها وحدة أثاث واضحة.'
      : (vision && vision.clear === false ? 'الصورة مش واضحة كفاية، فمحتاج منك المقاسات بالأرقام.' : '');
    const reply = vision
      ? 'شفت الصورة. ' + (vision.what ? vision.what : '') + (note ? ' ' + note : '') +
        ' المقاسات لازم تتكتب بالأرقام — جهزت لك وصف جاهز تبعته للمهندس وكمّل عليه.'
      : 'مقدرتش أقرا الصورة دلوقتي. جهزت لك وصف جاهز فيه اللي محتاجه عشان تبعته للمهندس وتكمّل المقاسات.';
    return json(res, { reply, handoff, saw: !!vision, visionFailed: !!failed, degraded: !vision });
  }

  return json(res, { error: 'not found' }, 404);
});

server.listen(PORT, () => console.log('mihwar ai layer on ' + PORT + ' model=' + MODEL + (KEY ? '' : ' (no key)')));
