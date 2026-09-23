/* Catalog Enrichment Engine — demo panel.
   Everything runs client-side. Attribute values are mocked, but derived
   deterministically from image content so the same image always tags the same way
   (mirrors the reproducibility requirement in FEATURES.md §4). */

const TAXONOMY_VERSION = 'apparel-v1.4.2';
const MODEL_VERSION    = 'heads-2026.09-r3';

/* ---------- taxonomy (FEATURES.md §2.1 / §2.2) ---------- */
// cardinality: 'single' | 'multi'; multi carries a cap, per §2.2 cardinality rules.
const TAXONOMY = {
  silhouette:  {label:'Silhouette / fit', card:'single', values:[
    ['slim','Slim'],['regular','Regular'],['relaxed','Relaxed'],['oversized','Oversized'],
    ['bodycon','Bodycon'],['a_line','A-Line']]},
  neckline:    {label:'Neckline', card:'single', values:[
    ['crew','Crew'],['v_neck','V-Neck'],['scoop','Scoop'],['boat','Boat'],['halter','Halter'],
    ['turtleneck','Turtleneck'],['square','Square'],['collared','Collared']]},
  sleeve_length:{label:'Sleeve length', card:'single', values:[
    ['sleeveless','Sleeveless'],['cap','Cap'],['short','Short'],['elbow','Elbow'],
    ['three_quarter','Three-Quarter'],['long','Long']]},
  sleeve_style:{label:'Sleeve style', card:'single', values:[
    ['set_in','Set-In'],['puff','Puff'],['bishop','Bishop'],['raglan','Raglan'],
    ['bell','Bell'],['dolman','Dolman']]},
  length:      {label:'Length', card:'single', values:[
    ['cropped','Cropped'],['hip','Hip'],['tunic','Tunic'],['mini','Mini'],['midi','Midi'],['maxi','Maxi']]},
  pattern:     {label:'Pattern', card:'single', values:[
    ['solid','Solid'],['stripe','Stripe'],['check','Check'],['floral','Floral'],
    ['polka_dot','Polka Dot'],['animal','Animal'],['geometric','Geometric'],
    ['tie_dye','Tie-Dye'],['colorblock','Colorblock']]},
  material:    {label:'Material appearance', card:'single', values:[
    ['denim','Denim'],['knit','Knit'],['leather_look','Leather-Look'],['satin','Satin'],
    ['lace','Lace'],['corduroy','Corduroy'],['fleece','Fleece'],['mesh','Mesh'],['woven','Woven']]},
  closure:     {label:'Closure', card:'single', values:[
    ['pullover','Pullover'],['button','Button'],['zip','Zip'],['wrap','Wrap'],['tie','Tie'],['snap','Snap']]},
  occasion:    {label:'Occasion', card:'single', values:[
    ['casual','Casual'],['workwear','Workwear'],['formal','Formal'],['athleisure','Athleisure'],
    ['loungewear','Loungewear'],['party','Party'],['outerwear','Outerwear']]},
  detailing:   {label:'Detailing', card:'multi', cap:3, values:[
    ['pockets','Pockets'],['ruffles','Ruffles'],['pleats','Pleats'],['embroidery','Embroidery'],
    ['sequins','Sequins'],['distressing','Distressing'],['cutouts','Cutouts']]},
};

// Grouping purely for display.
const GROUPS = [
  ['Form',      ['silhouette','neckline','sleeve_length','sleeve_style','length']],
  ['Surface',   ['pattern','color','material']],
  ['Construction & use', ['closure','occasion','detailing']],
];

/* Color families, binned in Lab space per §2.2. */
const COLOR_FAMILIES = [
  ['black','Black',[16,0,0]],      ['white','White',[96,0,0]],
  ['grey','Grey',[60,0,0]],        ['beige','Beige',[82,3,14]],
  ['brown','Brown',[40,14,22]],    ['red','Red',[52,68,52]],
  ['pink','Pink',[74,32,6]],       ['orange','Orange',[64,38,58]],
  ['yellow','Yellow',[88,-5,80]],  ['green','Green',[52,-46,38]],
  ['teal','Teal',[58,-30,-6]],     ['blue','Blue',[42,12,-48]],
  ['navy','Navy',[24,10,-32]],     ['purple','Purple',[42,42,-38]],
];

// Per-attribute auto-accept / abstain thresholds (§2.5, customer-configurable).
const THRESHOLDS = {
  _default:      {auto:0.88, abstain:0.55},
  color:         {auto:0.85, abstain:0.50},
  pattern:       {auto:0.86, abstain:0.55},
  sleeve_length: {auto:0.86, abstain:0.55},
  silhouette:    {auto:0.92, abstain:0.62}, // judgment attribute — stricter
  occasion:      {auto:0.92, abstain:0.62},
  detailing:     {auto:0.90, abstain:0.60},
};
const thresh = a => THRESHOLDS[a] || THRESHOLDS._default;

const IMAGE_ROLES = ['primary','alternate','back','detail','on_model','flat_lay'];

/* ---------- deterministic pseudo-randomness ---------- */
// FNV-1a over image bytes -> stable per-image seed.
function hashBytes(bytes){
  let h = 0x811c9dc5;
  const step = Math.max(1, Math.floor(bytes.length / 4096)); // sample large files
  for(let i=0;i<bytes.length;i+=step){
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h = Math.imul(h ^ bytes.length, 0x01000193) >>> 0;
  return h >>> 0;
}
// mulberry32 — small, stable PRNG.
function rng(seed){
  let t = seed >>> 0;
  return function(){
    t = (t + 0x6D2B79F5) >>> 0;
    let x = Math.imul(t ^ (t >>> 15), 1 | t);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
const round2 = n => Math.round(n * 100) / 100;

/* ---------- color: real extraction from pixels ---------- */
function srgbToLab([r,g,b]){
  const f = v => { v/=255; return v<=0.04045 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); };
  const R=f(r), G=f(g), B=f(b);
  let X = (R*0.4124+G*0.3576+B*0.1805)/0.95047;
  let Y =  R*0.2126+G*0.7152+B*0.0722;
  let Z = (R*0.0193+G*0.1192+B*0.9505)/1.08883;
  const g2 = v => v>0.008856 ? Math.cbrt(v) : (7.787*v)+16/116;
  X=g2(X); Y=g2(Y); Z=g2(Z);
  return [116*Y-16, 500*(X-Y), 200*(Y-Z)];
}
function binToFamily(rgb){
  const lab = srgbToLab(rgb);
  let best=null, bestD=Infinity, second=null, secondD=Infinity;
  for(const [id,label,ref] of COLOR_FAMILIES){
    const d = Math.hypot(lab[0]-ref[0], lab[1]-ref[1], lab[2]-ref[2]);
    if(d<bestD){ secondD=bestD; second=best; bestD=d; best={id,label}; }
    else if(d<secondD){ secondD=d; second={id,label}; }
  }
  // Confidence from separation between the winning family and the runner-up.
  const margin = Math.min(1, (secondD-bestD)/18);
  return {family:best, runnerUp:second, confidence: 0.70 + margin*0.29};
}
const hex = ([r,g,b]) => '#'+[r,g,b].map(v=>Math.round(v).toString(16).padStart(2,'0')).join('');

/* Sample the garment region (center crop, background-ish edges dropped) and
   return the two most common quantized colors. */
function extractColors(img){
  const W=64, H=Math.max(1, Math.round(64*img.naturalHeight/img.naturalWidth)) || 64;
  const c = document.createElement('canvas');
  c.width=W; c.height=H;
  const ctx = c.getContext('2d', {willReadFrequently:true});
  ctx.drawImage(img, 0, 0, W, H);
  let data;
  try { data = ctx.getImageData(0,0,W,H).data; }
  catch(e){ return null; } // tainted canvas — shouldn't happen for local files
  const x0=Math.floor(W*0.22), x1=Math.ceil(W*0.78);
  const y0=Math.floor(H*0.15), y1=Math.ceil(H*0.85);
  const buckets = new Map();
  for(let y=y0;y<y1;y++){
    for(let x=x0;x<x1;x++){
      const i=(y*W+x)*4;
      if(data[i+3]<128) continue;
      const r=data[i], g=data[i+1], b=data[i+2];
      const key = (r>>4)+','+(g>>4)+','+(b>>4);
      let e = buckets.get(key);
      if(!e){ e={n:0,r:0,g:0,b:0}; buckets.set(key,e); }
      e.n++; e.r+=r; e.g+=g; e.b+=b;
    }
  }
  if(!buckets.size) return null;
  const sorted=[...buckets.values()].sort((a,b)=>b.n-a.n);
  const total = sorted.reduce((s,e)=>s+e.n,0);
  const avg = e => [e.r/e.n, e.g/e.n, e.b/e.n];
  const dom = {rgb:avg(sorted[0]), share:sorted[0].n/total};
  const sec = sorted[1] && sorted[1].n/total > 0.12
    ? {rgb:avg(sorted[1]), share:sorted[1].n/total} : null;
  return {dominant:dom, secondary:sec};
}

/* ---------- quality gating (§2.4) ---------- */
const GATE_FLAGS = [
  {id:'size_chart',       label:'Size chart / infographic'},
  {id:'packaging',        label:'Packaging shot'},
  {id:'swatch_only',      label:'Swatch-only crop'},
  {id:'multi_product',    label:'Multi-product scene'},
  {id:'low_resolution',   label:'Below resolution threshold'},
  {id:'near_duplicate',   label:'Near-duplicate of earlier image'},
];
function gateImage(img, r, seenHashes, hash){
  const flags = [];
  const w = img.naturalWidth, h = img.naturalHeight;
  const ratio = w / h;
  // Order matters: shape-based verdicts win, so a wide banner reads as a size
  // chart rather than being mislabelled low-resolution.
  if(ratio > 2.2 || ratio < 0.4) flags.push('size_chart');
  else if(Math.min(w, h) < 256)  flags.push('low_resolution');
  if(seenHashes.has(hash) && !flags.includes('near_duplicate')) flags.push('near_duplicate');
  // Mocked detectors, only consulted when nothing deterministic already fired,
  // so a demo still shows the routing behaviour on an otherwise clean set.
  if(flags.length === 0 && r() > 0.90){
    flags.push(['swatch_only','multi_product','packaging'][Math.floor(r()*3)]);
  }
  return flags;
}
const gateLabel = id => (GATE_FLAGS.find(f=>f.id===id)||{label:id}).label;

/* ---------- per-image extraction (mocked classifier/VLM cascade, §2.8) ---------- */
function extractFromImage(item, index, seenHashes){
  const r = rng(item.hash);
  const flags = gateImage(item.el, r, seenHashes, item.hash);
  seenHashes.add(item.hash);

  const role = index===0 ? 'primary' : pick(r, IMAGE_ROLES.slice(1));
  const out = {
    image_id: item.id, filename: item.file.name, role,
    width: item.el.naturalWidth, height: item.el.naturalHeight,
    quality_flags: flags, attributes: [],
  };
  if(flags.length){                      // gated out — never tag a size chart (§2.4)
    out.routed = 'excluded_from_aggregation';
    return out;
  }
  out.routed = r() > 0.78 ? 'vlm' : 'classifier';   // low-confidence escalates (§2.8 step 4)

  for(const [attr, def] of Object.entries(TAXONOMY)){
    // Not every image supports every attribute — a back view won't evidence closure.
    if(r() < 0.22) continue;
    // Roles that physically can't show an attribute are skipped.
    if(role==='detail' && ['silhouette','length','occasion'].includes(attr)) continue;
    if(role==='back' && attr==='closure' && r()<0.6) continue;

    const conf = round2(0.55 + Math.pow(r(), 0.42) * 0.44);
    if(def.card === 'multi'){
      const n = 1 + Math.floor(r() * def.cap);
      const chosen = [];
      const pool = def.values.slice();
      for(let i=0;i<n && pool.length;i++) chosen.push(pool.splice(Math.floor(r()*pool.length),1)[0]);
      out.attributes.push({
        attribute: attr, values: chosen.map(([v,d])=>({value:v, display:d})),
        confidence: conf, source: out.routed,
      });
    } else {
      const [v,d] = pick(r, def.values);
      out.attributes.push({attribute: attr, value: v, display: d, confidence: conf, source: out.routed});
    }
  }

  // Color from the actual pixels.
  const col = extractColors(item.el);
  if(col){
    const dom = binToFamily(col.dominant.rgb);
    const sec = col.secondary ? binToFamily(col.secondary.rgb) : null;
    out.attributes.push({
      attribute:'color', value: dom.family.id, display: dom.family.label,
      confidence: round2(Math.min(0.98, dom.confidence)),
      source:'classifier',
      hex: hex(col.dominant.rgb),
      secondary: sec ? {value:sec.family.id, display:sec.family.label, hex:hex(col.secondary.rgb)} : null,
    });
  }
  return out;
}

/* ---------- product-level aggregation (§2.3) ---------- */
function aggregate(perImage){
  const usable = perImage.filter(i => !i.quality_flags.length);
  const byAttr = new Map();
  for(const img of usable){
    for(const a of img.attributes){
      if(!byAttr.has(a.attribute)) byAttr.set(a.attribute, []);
      byAttr.get(a.attribute).push({...a, image_id: img.image_id});
    }
  }

  const result = [];
  for(const [attr, cands] of byAttr){
    const def = attr === 'color' ? {card:'single'} : TAXONOMY[attr];

    if(def.card === 'multi'){
      // Union the values; each value's confidence is the max across images.
      const merged = new Map();
      for(const c of cands){
        for(const v of c.values){
          const prev = merged.get(v.value);
          if(!prev || c.confidence > prev.confidence)
            merged.set(v.value, {...v, confidence:c.confidence, image_id:c.image_id, source:c.source});
        }
      }
      const vals = [...merged.values()].sort((a,b)=>b.confidence-a.confidence).slice(0, TAXONOMY[attr].cap);
      const conf = round2(vals.reduce((s,v)=>s+v.confidence,0) / vals.length);
      result.push({attribute:attr, values:vals, confidence:conf,
        source:vals[0].source, evidence_image_id:vals[0].image_id,
        status: classify(attr, conf), conflict:null, candidates:cands.length});
      continue;
    }

    // Single-valued: confidence-weighted vote across images.
    const votes = new Map();
    for(const c of cands){
      const e = votes.get(c.value) || {value:c.value, display:c.display, weight:0, best:null, hex:c.hex, secondary:c.secondary};
      e.weight += c.confidence;
      if(!e.best || c.confidence > e.best.confidence) e.best = c;
      votes.set(c.value, e);
    }
    const ranked = [...votes.values()].sort((a,b)=>b.weight-a.weight);
    const win = ranked[0], up = ranked[1];

    // Near-tie ⇒ flag for review instead of silently picking (§2.3).
    const margin = up ? (win.weight - up.weight) / win.weight : 1;
    const conflict = up && margin < 0.15
      ? {with: up.display, margin: round2(margin), note:'near-tie — flagged for review'} : null;

    let conf = win.best.confidence;
    if(cands.length > 1) conf = Math.min(0.99, conf + Math.min(0.06, 0.02*(cands.length-1))); // agreement bonus
    if(conflict) conf = Math.min(conf, thresh(attr).auto - 0.04);                             // never auto-accept a tie
    conf = round2(conf);

    result.push({
      attribute: attr, value: win.value, display: win.display,
      confidence: conf, source: win.best.source, evidence_image_id: win.best.image_id,
      hex: win.hex, secondary: win.secondary,
      status: classify(attr, conf), conflict, candidates: cands.length,
    });
  }

  const order = GROUPS.flatMap(g=>g[1]);
  result.sort((a,b)=>order.indexOf(a.attribute) - order.indexOf(b.attribute));
  return result;
}
function classify(attr, conf){
  const t = thresh(attr);
  if(conf >= t.auto)    return 'auto_accept';
  if(conf <  t.abstain) return 'abstain';
  return 'needs_review';
}

/* ---------- state + upload ---------- */
const items = [];                       // {id, file, hash, url, el}
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

const drop=$('drop'), fileInput=$('file'), thumbs=$('thumbs'),
      runBtn=$('run'), clearBtn=$('clear'), countEl=$('count');

drop.addEventListener('click', ()=>fileInput.click());
drop.addEventListener('keydown', e=>{ if(e.key==='Enter'||e.key===' '){ e.preventDefault(); fileInput.click(); }});
['dragenter','dragover'].forEach(ev=>drop.addEventListener(ev, e=>{
  e.preventDefault(); drop.classList.add('over');
}));
['dragleave','drop'].forEach(ev=>drop.addEventListener(ev, e=>{
  e.preventDefault(); drop.classList.remove('over');
}));
drop.addEventListener('drop', e => addFiles(e.dataTransfer.files));
fileInput.addEventListener('change', e => { addFiles(e.target.files); fileInput.value=''; });

async function addFiles(fileList){
  const incoming = [...fileList].filter(f => f.type.startsWith('image/'));
  const room = Math.max(0, 8 - items.length);              // §2.3: 3–8 images per product
  if(incoming.length > room && room === 0){
    alert('Demo caps a product at 8 images. Remove one first.');
    return;
  }
  for(const file of incoming.slice(0, room)){
    const buf  = new Uint8Array(await file.arrayBuffer());
    const hash = hashBytes(buf);
    const url  = URL.createObjectURL(file);
    const el   = new Image();
    await new Promise((res, rej) => { el.onload=res; el.onerror=rej; el.src=url; })
      .catch(()=>{});
    if(!el.naturalWidth){ URL.revokeObjectURL(url); continue; }
    items.push({id:'img_'+String(items.length+1).padStart(3,'0'), file, hash, url, el});
  }
  renderThumbs();
}

function renderThumbs(){
  thumbs.innerHTML = items.map((it,i)=>`
    <div class="thumb">
      <span class="role">${i===0?'primary':'alt'}</span>
      <button class="rm" data-i="${i}" title="Remove" aria-label="Remove image">×</button>
      <img src="${it.url}" alt="${esc(it.file.name)}">
      <div class="meta" title="${esc(it.file.name)}">${it.id} · ${it.el.naturalWidth}×${it.el.naturalHeight}</div>
    </div>`).join('');
  thumbs.querySelectorAll('.rm').forEach(b => b.addEventListener('click', ()=>{
    const i = +b.dataset.i;
    URL.revokeObjectURL(items[i].url);
    items.splice(i,1);
    items.forEach((it,n)=> it.id = 'img_'+String(n+1).padStart(3,'0'));
    renderThumbs();
  }));
  const n = items.length;
  countEl.textContent = n ? `${n} image${n>1?'s':''} · 1 product` : 'No images';
  runBtn.disabled = n===0;
  clearBtn.disabled = n===0;
}

clearBtn.addEventListener('click', ()=>{
  items.forEach(it => URL.revokeObjectURL(it.url));
  items.length = 0;
  renderThumbs();
  $('results').style.display='none';
  $('prog').style.display='none';
});

/* ---------- run ---------- */
runBtn.addEventListener('click', async ()=>{
  runBtn.disabled = clearBtn.disabled = true;
  $('results').style.display='none';
  $('prog').style.display='block';

  const started = performance.now();
  const seen = new Set();
  const perImage = [];
  for(let i=0;i<items.length;i++){
    $('plbl').textContent = `Extracting ${items[i].id} (${i+1}/${items.length})…`;
    $('fill').style.width = ((i)/items.length*100)+'%';
    await new Promise(r=>setTimeout(r, 260 + Math.random()*220));   // fake latency
    perImage.push(extractFromImage(items[i], i, seen));
  }
  $('plbl').textContent = 'Aggregating across images…';
  $('fill').style.width = '100%';
  await new Promise(r=>setTimeout(r, 320));

  const attrs = aggregate(perImage);
  const elapsed = Math.round(performance.now() - started);
  render(perImage, attrs, elapsed);

  $('prog').style.display='none';
  $('fill').style.width='0';
  runBtn.disabled = clearBtn.disabled = false;
});

/* ---------- render ---------- */
function confColor(c){ return c>=0.88 ? 'var(--ok)' : c>=0.55 ? 'var(--warn)' : 'var(--mute)'; }
const STATUS_LABEL = {auto_accept:'Auto-accept', needs_review:'Needs review', abstain:'Abstain'};
const STATUS_CLASS = {auto_accept:'auto', needs_review:'review', abstain:'abstain'};

function render(perImage, attrs, elapsed){
  const auto   = attrs.filter(a=>a.status==='auto_accept').length;
  const review = attrs.filter(a=>a.status==='needs_review').length;
  const abst   = attrs.filter(a=>a.status==='abstain').length;
  const gated  = perImage.filter(i=>i.quality_flags.length).length;
  const cov    = attrs.length ? Math.round(auto/attrs.length*100) : 0;

  $('summary').innerHTML = [
    ['Attributes filled', attrs.length, ''],
    ['Auto-accepted', auto, `<small> / ${attrs.length}</small>`],
    ['Needs review', review, ''],
    ['Abstained', abst, ''],
    ['Coverage', cov, '<small>%</small>'],
    ['Images used', perImage.length-gated, `<small> / ${perImage.length}</small>`],
    ['Latency', elapsed, '<small>ms</small>'],
  ].map(([k,v,x])=>`<div class="stat"><div class="k">${k}</div><div class="v">${v}${x}</div></div>`).join('');

  // --- attributes pane ---
  const byId = Object.fromEntries(attrs.map(a=>[a.attribute,a]));
  let html = '';
  for(const [groupName, keys] of GROUPS){
    const rows = keys.filter(k=>byId[k]).map(k=>attrRow(byId[k]));
    if(!rows.length) continue;
    html += `<div class="attr-group"><h3>${groupName}</h3>${rows.join('')}</div>`;
  }
  const missing = Object.keys(TAXONOMY).filter(k=>!byId[k]);
  if(missing.length){
    html += `<div class="attr-group"><h3>Not returned</h3>
      <div class="empty">No usable evidence across the uploaded images for:
      ${missing.map(m=>`<span class="tag">${esc(TAXONOMY[m].label)}</span>`).join(' ')}
      <br>The engine abstains rather than guessing (§2.5).</div></div>`;
  }
  $('p-attrs').innerHTML = html || '<div class="empty">No attributes extracted — every image was gated out.</div>';

  // --- per-image pane ---
  $('p-images').innerHTML = perImage.map((img,i)=>{
    const src = items[i] ? items[i].url : '';
    const gate = img.quality_flags.length
      ? img.quality_flags.map(f=>`<span class="gate flag">${esc(gateLabel(f))}</span>`).join(' ')
      : '<span class="gate pass">Passed quality gate</span>';
    const tags = img.quality_flags.length
      ? '<div class="line">Excluded from aggregation — not tagged.</div>'
      : `<div class="tags">${img.attributes.map(a=>{
          const label = a.values ? a.values.map(v=>v.display).join(', ') : a.display;
          return `<span class="tag">${esc(a.attribute)}: <strong>${esc(label)}</strong> ${a.confidence.toFixed(2)}</span>`;
        }).join('')}</div>`;
    return `<div class="img-block">
      <img src="${src}" alt="">
      <div>
        <h4>${img.image_id} ${gate}</h4>
        <div class="line">${esc(img.filename)} · ${img.width}×${img.height} · role <strong>${img.role}</strong>${
          img.quality_flags.length ? '' : ` · routed to <strong>${img.routed}</strong>`}</div>
        ${tags}
      </div></div>`;
  }).join('');

  // --- json pane ---
  const payload = {
    product_id:'demo_product_001',
    taxonomy_version: TAXONOMY_VERSION,
    model_version: MODEL_VERSION,
    generated_at: new Date().toISOString(),
    summary:{attributes: attrs.length, auto_accept: auto, needs_review: review, abstain: abst,
             coverage_pct: cov, images_submitted: perImage.length, images_gated: gated,
             latency_ms: elapsed},
    attributes: attrs.map(a=>{
      const base = {attribute:a.attribute, confidence:a.confidence, source:a.source,
                    evidence_image_id:a.evidence_image_id, status:a.status};
      if(a.values) return {...base, values:a.values.map(v=>({value:v.value, display:v.display}))};
      const o = {attribute:a.attribute, value:a.value, display:a.display, ...base};
      if(a.hex) o.hex = a.hex;
      if(a.secondary) o.secondary_color = a.secondary;
      if(a.conflict) o.conflict = a.conflict;
      return o;
    }),
    images: perImage.map(i=>({image_id:i.image_id, role:i.role, width:i.width, height:i.height,
                              quality_flags:i.quality_flags, routed:i.routed})),
  };
  $('json').textContent = JSON.stringify(payload, null, 2);
  $('results').style.display='block';
  $('results').scrollIntoView({behavior:'smooth', block:'start'});
}

function attrRow(a){
  const label = a.attribute==='color' ? 'Color' : TAXONOMY[a.attribute].label;
  let valHtml;
  if(a.values){
    valHtml = a.values.map(v=>esc(v.display)).join(', ')
      + ` <span class="multi">(${a.values.length} of max ${TAXONOMY[a.attribute].cap})</span>`;
  } else if(a.attribute==='color'){
    valHtml = `<span class="swatch" style="background:${a.hex||'#888'}"></span>${esc(a.display)}`
      + (a.secondary ? ` <span class="multi">+ <span class="swatch" style="background:${a.secondary.hex}"></span> ${esc(a.secondary.display)} (secondary)</span>` : '');
  } else {
    valHtml = esc(a.display);
  }
  const conflict = a.conflict
    ? ` · <span class="conflict">conflict: ${esc(a.conflict.with)} (margin ${a.conflict.margin})</span>` : '';
  return `<div class="attr">
    <div class="name">${esc(label)}</div>
    <div class="val">${valHtml}</div>
    <div class="conf">
      <div class="barwrap"><div class="bar" style="width:${Math.round(a.confidence*100)}%;background:${confColor(a.confidence)}"></div></div>
      <div class="num">${a.confidence.toFixed(2)}</div>
    </div>
    <span class="pill ${STATUS_CLASS[a.status]}">${STATUS_LABEL[a.status]}</span>
    <div class="prov">source: ${esc(a.source)} · evidence: ${esc(a.evidence_image_id)} · ${a.candidates} image${a.candidates>1?'s':''} voted · taxonomy ${TAXONOMY_VERSION}${conflict}</div>
  </div>`;
}

/* ---------- tabs + theme ---------- */
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', ()=>{
  document.querySelectorAll('.tab').forEach(x=>x.setAttribute('aria-selected','false'));
  document.querySelectorAll('.pane').forEach(p=>p.classList.remove('on'));
  t.setAttribute('aria-selected','true');
  $(t.dataset.pane).classList.add('on');
}));
$('theme').addEventListener('click', ()=>{
  const cur = document.documentElement.getAttribute('data-theme');
  const dark = cur === 'dark' || (!cur && matchMedia('(prefers-color-scheme:dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'light' : 'dark');
});
