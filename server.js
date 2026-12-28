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
    'لو طلب حاجة خارج الدولاب (مطبخ، سرير، حاجة تانية) قول له إنك مساعد الدولاب حاليًا.',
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

// Plain-Arabic spec, shown only once the numbers are complete and inside the tool's bounds.
function describe(params) {
  const u = params && params.unit;
  if (!u || !u.width || !u.height) return null;
  if (validate(params).length) return null;
  const AR = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  const ar = (v) => String(v).replace(/[0-9]/g, (d) => AR[Number(d)]);
  const m = (mm) => ar(mm >= 1000 ? (Math.round(mm / 100) / 10) + ' متر' : Math.round(mm / 10) + ' سم');
  const parts = ['العرض ' + m(u.width), 'الارتفاع ' + m(u.height), 'العمق ' + m(u.depth || 600)];
  if (u.door && u.door.leaves) parts.push(ar(u.door.leaves) + ' ضلفة');
  return { text: parts.join(' · '), width: u.width, height: u.height, depth: u.depth || 600, doors: (u.door && u.door.leaves) || 0 };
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
  if (req.method === 'GET' && req.url === '/health') return json(res, { ok: true, model: MODEL, keyed: !!KEY });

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
      const upstream = await fetch(GROQ_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + KEY },
        body: JSON.stringify({
          model: MODEL,
          messages: [{ role: 'system', content: systemPrompt() }, ...messages],
          temperature: 0.3,
          response_format: { type: 'json_object' },
        }),
      });
      const text = await upstream.text();
      if (!upstream.ok) {
        console.error('groq error', upstream.status, text.slice(0, 200));
        return json(res, { reply: 'معلش، الدماغ مشغول دلوقتي. جرب تاني بعد لحظة.' });
      }
      const parsed = JSON.parse(text);
      const content = parsed.choices?.[0]?.message?.content || '{}';
      let out = {};
      try { out = JSON.parse(content); } catch { out = { reply: content }; }
      const errors = validate(out.params);
      const spec = describe(out.params);
      // params stay server-side; the page gets the conversation plus a plain-Arabic spec once it is complete
      return json(res, { reply: out.reply || 'تمام.', ready: !!out.ready, ms: Date.now() - started, paramsValid: errors.length === 0, spec });
    } catch (err) {
      console.error('layer error', err);
      return json(res, { reply: 'معلش، حصلت مشكلة. جرب تاني.' });
    }
  }
  return json(res, { error: 'not found' }, 404);
});

server.listen(PORT, () => console.log('mihwar ai layer on ' + PORT + ' model=' + MODEL + (KEY ? '' : ' (no key)')));
