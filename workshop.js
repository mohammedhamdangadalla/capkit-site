// ═══════════════════════════════════════════════════════════════════════
// كتاب الورش — أدوات التسعير والإدارة
// كل البيانات محلية في المتصفح (localStorage) — لا خادم، لا حساب.
// ═══════════════════════════════════════════════════════════════════════

(function () {
  'use strict';

  const KEY = 'ckws.v1';
  const $ = (id) => document.getElementById(id);

  const defaults = {
    settings: { rate: 60, fixed: 9000, margin: 35, floor: 20, vat: 14, days: 26 },
    cost: { material: 0, waste: 10, hours: 0, consumables: 0, packaging: 0, other: 0, qty: 1 },
    quote: {
      no: '', date: '', customer: '', delivery: '', validity: 14,
      terms: '50% مقدم و50% عند التسليم', notes: '', vat: false, items: [],
    },
    spec: {
      name: '', code: '', material: '', thickness: '', size: '',
      finish: '', load: '', warranty: '', usage: '', contact: '',
    },
    defects: [],
    clients: [],
  };

  let S = load();

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return structuredClone(defaults);
      const parsed = JSON.parse(raw);
      return {
        settings: { ...defaults.settings, ...(parsed.settings || {}) },
        cost: { ...defaults.cost, ...(parsed.cost || {}) },
        quote: { ...defaults.quote, ...(parsed.quote || {}) },
        spec: { ...defaults.spec, ...(parsed.spec || {}) },
        defects: Array.isArray(parsed.defects) ? parsed.defects : [],
        clients: Array.isArray(parsed.clients) ? parsed.clients : [],
      };
    } catch (e) {
      console.warn('[workshop] تعذّر قراءة البيانات', e);
      return structuredClone(defaults);
    }
  }

  let saveTimer = null;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(KEY, JSON.stringify(S)); }
      catch (e) { console.warn('[workshop] تعذّر الحفظ', e); }
    }, 250);
  }

  const num = (v) => {
    const n = parseFloat(v);
    return isFinite(n) ? n : 0;
  };
  const fmt = (n) => num(n).toLocaleString('en-US', { maximumFractionDigits: 2 });
  const money = (n) => fmt(n) + ' ج';

  function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }
  function setPath(obj, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce((o, k) => (o[k] = o[k] || {}), obj);
    target[last] = value;
  }

  // ═══ التبويبات ═══
  function initTabs() {
    const tabs = $('wsTabs');
    if (!tabs) return;
    tabs.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]');
      if (!btn) return;
      document.querySelectorAll('.ws-tabs button').forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.ws-panel').forEach((p) => p.classList.remove('active'));
      const panel = $('tab-' + btn.dataset.tab);
      if (panel) panel.classList.add('active');
      recalcAll();
    });
  }

  // ═══ ربط حقول data-path ═══
  function bindFields() {
    document.querySelectorAll('[data-path]').forEach((el) => {
      const path = el.dataset.path;
      const value = getPath(S, path);

      if (el.type === 'checkbox') el.checked = Boolean(value);
      else el.value = value == null ? '' : value;

      el.addEventListener('input', () => {
        let v;
        if (el.type === 'checkbox') v = el.checked;
        else if (el.type === 'number') v = num(el.value);
        else v = el.value;
        setPath(S, path, v);
        save();
        recalcAll();
      });
      el.addEventListener('change', () => {
        if (el.type === 'checkbox') {
          setPath(S, path, el.checked);
          save();
          recalcAll();
        }
      });
    });
  }

  // ═══ ١. التكلفة ═══
  function calcCost() {
    const c = S.cost;
    const st = S.settings;
    const material = num(c.material) * (1 + num(c.waste) / 100);
    const labor = num(c.hours) * num(st.rate);
    const total = material + labor + num(c.consumables) + num(c.packaging) + num(c.other);
    const margin = Math.min(90, Math.max(0, num(st.margin)));
    const price = margin >= 95 ? total : total / (1 - margin / 100);
    return {
      material, labor, total,
      batch: total * Math.max(1, num(c.qty)),
      price,
      profit: price - total,
      margin,
    };
  }

  function renderCost() {
    const box = $('costResult');
    if (!box) return;
    const r = calcCost();
    box.innerHTML = `
      <div class="row"><span>المادة بعد الهالك</span><b>${money(r.material)}</b></div>
      <div class="row"><span>قيمة الوقت</span><b>${money(r.labor)}</b></div>
      <div class="row total"><span>التكلفة الكاملة للقطعة</span><b>${money(r.total)}</b></div>
      <div class="row"><span>تكلفة الدفعة (${fmt(Math.max(1, num(S.cost.qty)))} قطعة)</span><b>${money(r.batch)}</b></div>
      <div class="row good"><span>سعر مقترح بهامش ${fmt(r.margin)}%</span><b>${money(r.price)}</b></div>
      <div class="row"><span>ربح القطعة عند هذا السعر</span><b>${money(r.profit)}</b></div>`;
  }

  // ═══ ٢. التسعير ═══
  function calcPrice() {
    const cost = num($('pCost')?.value);
    const margin = Math.min(90, Math.max(0, num($('pMargin')?.value)));
    const disc = Math.min(80, Math.max(0, num($('pWholesale')?.value)));
    const vat = Boolean($('pVat')?.checked);
    const vatRate = num(S.settings.vat);
    const floor = num(S.settings.floor);

    const price = cost <= 0 ? 0 : cost / (1 - margin / 100);
    const withVat = vat ? price * (1 + vatRate / 100) : price;
    const wholesale = price * (1 - disc / 100);
    const wMargin = wholesale > 0 ? ((wholesale - cost) / wholesale) * 100 : 0;
    const minPrice = floor >= 95 ? cost : cost / (1 - floor / 100);

    return { cost, margin, price, withVat, wholesale, wMargin, minPrice, floor, vat, vatRate };
  }

  function renderPrice() {
    const box = $('priceResult');
    if (!box) return;
    const r = calcPrice();
    box.innerHTML = `
      <div class="row"><span>تكلفة القطعة</span><b>${money(r.cost)}</b></div>
      <div class="row total"><span>سعر البيع (هامش ${fmt(r.margin)}%)</span><b>${money(r.price)}</b></div>
      ${r.vat ? `<div class="row"><span>مع ض.ق.م ${fmt(r.vatRate)}%</span><b>${money(r.withVat)}</b></div>` : ''}
      <div class="row"><span>سعر الجملة بعد خصم ${fmt(r.price ? (r.price - r.wholesale) / r.price * 100 : 0)}%</span><b>${money(r.wholesale)}</b></div>
      <div class="row ${r.wMargin < r.floor ? 'warn' : 'good'}">
        <span>هامش الجملة ${r.wMargin < r.floor ? '(أقل من الحد!)' : ''}</span><b>${fmt(r.wMargin)}%</b>
      </div>
      <div class="row"><span>أدنى سعر مقبول (هامش ${fmt(r.floor)}%)</span><b>${money(r.minPrice)}</b></div>`;
  }

  // ═══ ٣. التعادل ═══
  function renderBE() {
    const box = $('beResult');
    if (!box) return;
    const fixed = num($('beFixed')?.value);
    const price = num($('bePrice')?.value);
    const variable = num($('beVar')?.value);
    const contribution = price - variable;

    if (contribution <= 0) {
      box.innerHTML = `<div class="row warn"><span>السعر لا يغطي التكلفة المتغيرة — كل قطعة خسارة</span><b>—</b></div>`;
      return;
    }

    const units = Math.ceil(fixed / contribution);
    const days = Math.max(1, num(S.settings.days));
    const perDay = Math.ceil(units / days);
    const revenue = units * price;

    box.innerHTML = `
      <div class="row"><span>مساهمة القطعة في الثابت</span><b>${money(contribution)}</b></div>
      <div class="row total"><span>نقطة التعادل</span><b>${fmt(units)} قطعة/شهر</b></div>
      <div class="row"><span>إيراد التعادل</span><b>${money(revenue)}</b></div>
      <div class="row"><span>الهدف اليومي (${fmt(days)} يوم عمل)</span><b>${fmt(perDay)} قطعة</b></div>
      <div class="row"><span>حرق الثابت يومياً بلا إنتاج</span><b>${money(fixed / days)}</b></div>`;
  }

  // ═══ ٤. الخصومات ═══
  function renderDisc() {
    const box = $('discTable');
    if (!box) return;
    const price = num($('dPrice')?.value);
    const cost = num($('dCost')?.value);
    const floor = num($('dFloor')?.value);

    if (price <= 0) {
      box.innerHTML = `<p class="empty">أدخل السعر والتكلفة لعرض سلم الخصومات.</p>`;
      return;
    }

    const steps = [0, 5, 10, 15, 20, 25];
    const rows = steps.map((d) => {
      const p = price * (1 - d / 100);
      const margin = p > 0 ? ((p - cost) / p) * 100 : 0;
      const profit = p - cost;
      const low = margin < floor;
      return `<tr>
        <td>${d}%</td>
        <td class="num">${money(p)}</td>
        <td class="num ${low ? 'low' : 'safe'}">${fmt(margin)}%</td>
        <td class="num ${low ? 'low' : 'safe'}">${money(profit)}</td>
        <td>${low ? '❌ يخالف الحد' : '✔ مقبول'}</td>
      </tr>`;
    }).join('');

    const maxDisc = price > 0 ? Math.max(0, (1 - cost / (1 - floor / 100) / price) * 100) : 0;

    box.innerHTML = `
      <table class="ws-table disc-table">
        <thead><tr><th>الخصم</th><th>السعر</th><th>الهامش</th><th>الربح</th><th>الحالة</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="ws-result">
        <div class="row total"><span>أقصى خصم مسموح قبل تجاوز الحد</span><b>${fmt(Math.min(80, maxDisc))}%</b></div>
      </div>`;
  }

  // ═══ ٥. عرض السعر ═══
  function renderQuoteItems() {
    const body = document.querySelector('#quoteItems tbody');
    if (!body) return;

    if (!S.quote.items.length) S.quote.items.push({ desc: '', qty: 1, price: 0 });

    body.innerHTML = S.quote.items.map((it, i) => `
      <tr>
        <td><input type="text" data-qi="desc" data-i="${i}" value="${escapeAttr(it.desc)}" placeholder="وصف البند"></td>
        <td style="width:90px"><input type="number" data-qi="qty" data-i="${i}" value="${num(it.qty)}" min="0" step="1"></td>
        <td style="width:120px"><input type="number" data-qi="price" data-i="${i}" value="${num(it.price)}" min="0" step="1"></td>
        <td class="num">${money(num(it.qty) * num(it.price))}</td>
        <td><button class="del" data-qdel="${i}" type="button" title="حذف">✕</button></td>
      </tr>`).join('');

    body.querySelectorAll('[data-qi]').forEach((el) => {
      el.addEventListener('input', () => {
        const i = +el.dataset.i;
        const key = el.dataset.qi;
        S.quote.items[i][key] = key === 'desc' ? el.value : num(el.value);
        save();
        renderQuoteTotals();
      });
    });

    body.querySelectorAll('[data-qdel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        S.quote.items.splice(+btn.dataset.qdel, 1);
        save();
        renderQuoteItems();
        renderQuoteTotals();
      });
    });
  }

  function quoteTotals() {
    const items = S.quote.items || [];
    const subtotal = items.reduce((sum, it) => sum + num(it.qty) * num(it.price), 0);
    const vatRate = num(S.settings.vat);
    const vat = S.quote.vat ? subtotal * (vatRate / 100) : 0;
    return { subtotal, vat, total: subtotal + vat, vatRate };
  }

  function renderQuoteTotals() {
    const box = $('quoteResult');
    if (!box) return;
    const t = quoteTotals();
    box.innerHTML = `
      <div class="row"><span>الإجمالي قبل الضريبة</span><b>${money(t.subtotal)}</b></div>
      ${S.quote.vat ? `<div class="row"><span>ض.ق.م ${fmt(t.vatRate)}%</span><b>${money(t.vat)}</b></div>` : ''}
      <div class="row total"><span>الإجمالي</span><b>${money(t.total)}</b></div>
      <div class="row"><span>عدد البنود</span><b>${fmt(S.quote.items.length)}</b></div>`;
  }

  // ═══ ٦. البطاقة الفنية ═══
  function renderSpecPreview() {
    const box = $('specPreview');
    if (!box) return;
    const s = S.spec;
    box.innerHTML = `<div class="row"><span>${escapeHtml(s.name || '—')}</span><b>${escapeHtml(s.code || '')}</b></div>
      <div class="row"><span>${escapeHtml(s.material || '—')} · ${escapeHtml(s.thickness || '—')}</span><b>${escapeHtml(s.size || '')}</b></div>`;
  }

  // ═══ ٧. دفتر العيوب ═══
  function renderDefects() {
    const list = $('defectsList');
    const sum = $('defectsSummary');
    if (!list) return;

    if (!S.defects.length) {
      list.innerHTML = '<p class="empty">لا عيوب مسجّلة — سجّل أول شكوى لتعرف نمطك.</p>';
      if (sum) sum.innerHTML = '';
      return;
    }

    list.innerHTML = S.defects.map((d, i) => `
      <div class="list-item">
        <div>
          <div class="meta">${escapeHtml(d.date || '')} · ${escapeHtml(d.item || '')}</div>
          <p><strong>${escapeHtml(d.defect || '')}</strong> — ${escapeHtml(d.cause || '')}</p>
          <div class="meta">الإجراء: ${escapeHtml(d.action || '—')} · التكلفة: ${money(d.cost)}</div>
        </div>
        <button class="del" data-ddel="${i}" type="button" title="حذف">✕</button>
      </div>`).join('');

    list.querySelectorAll('[data-ddel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        S.defects.splice(+btn.dataset.ddel, 1);
        save();
        renderDefects();
      });
    });

    const totalCost = S.defects.reduce((a, d) => a + num(d.cost), 0);
    const causes = {};
    S.defects.forEach((d) => {
      const c = (d.cause || 'غير محدد').trim();
      causes[c] = (causes[c] || 0) + 1;
    });
    const top = Object.entries(causes).sort((a, b) => b[1] - a[1])[0];

    if (sum) {
      sum.innerHTML = `
        <div class="row"><span>عدد العيوب</span><b>${fmt(S.defects.length)}</b></div>
        <div class="row total"><span>إجمالي التكلفة</span><b>${money(totalCost)}</b></div>
        <div class="row warn"><span>السبب الأكثر تكراراً</span><b>${escapeHtml(top ? top[0] + ' (' + top[1] + ')' : '—')}</b></div>`;
    }
  }

  // ═══ ٨. العملاء ═══
  function renderClients() {
    const list = $('clientsList');
    const sum = $('clientsSummary');
    if (!list) return;

    if (!S.clients.length) {
      list.innerHTML = '<p class="empty">لا عملاء بعد — أضف أول عميل وتابع خطوته القادمة.</p>';
      if (sum) sum.innerHTML = '';
      return;
    }

    list.innerHTML = S.clients.map((c, i) => {
      const cls = c.status === 'فاز' ? 'win' : c.status === 'خسر' ? 'lose' : '';
      return `<div class="list-item">
        <div>
          <div class="meta">${escapeHtml(c.phone || '')} · ${escapeHtml(c.source || '')}</div>
          <p><strong>${escapeHtml(c.name || '')}</strong> <span class="badge ${cls}">${escapeHtml(c.status || '')}</span></p>
          <div class="meta">آخر تواصل: ${escapeHtml(c.last || '—')} · التالي: ${escapeHtml(c.next || '—')} · القيمة: ${money(c.value)}</div>
        </div>
        <button class="del" data-cdel="${i}" type="button" title="حذف">✕</button>
      </div>`;
    }).join('');

    list.querySelectorAll('[data-cdel]').forEach((btn) => {
      btn.addEventListener('click', () => {
        S.clients.splice(+btn.dataset.cdel, 1);
        save();
        renderClients();
      });
    });

    const pipeline = S.clients.filter((c) => c.status !== 'خسر').reduce((a, c) => a + num(c.value), 0);
    const won = S.clients.filter((c) => c.status === 'فاز').reduce((a, c) => a + num(c.value), 0);
    const open = S.clients.filter((c) => c.status !== 'فاز' && c.status !== 'خسر').length;

    if (sum) {
      sum.innerHTML = `
        <div class="row"><span>عملاء مفتوحون</span><b>${fmt(open)}</b></div>
        <div class="row"><span>قيمة الفرص المفتوحة</span><b>${money(pipeline)}</b></div>
        <div class="row good"><span>فزت بقيمة</span><b>${money(won)}</b></div>`;
    }
  }

  // ═══ إعادة الحساب ═══
  function recalcAll() {
    renderCost();
    renderPrice();
    renderBE();
    renderDisc();
    renderQuoteTotals();
    renderSpecPreview();
  }

  // ═══ أدوات مساعدة ═══
  function escapeHtml(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function escapeAttr(v) { return escapeHtml(v); }

  // ═══ الطباعة ═══
  function printDoc(html) {
    const area = $('printArea');
    if (!area) return;
    area.innerHTML = `<div class="doc">${html}</div>`;
    window.print();
  }

  function printQuote() {
    const t = quoteTotals();
    const q = S.quote;
    const rows = (q.items || []).filter((it) => it.desc || num(it.qty) || num(it.price)).map((it) => `
      <tr>
        <td>${escapeHtml(it.desc)}</td>
        <td>${fmt(it.qty)}</td>
        <td>${money(it.price)}</td>
        <td>${money(num(it.qty) * num(it.price))}</td>
      </tr>`).join('');

    printDoc(`
      <h1>عرض سعر</h1>
      <div class="sub">رقم: ${escapeHtml(q.no || '—')} · التاريخ: ${escapeHtml(q.date || '—')} · صالح ${fmt(q.validity)} يوماً</div>
      <table>
        <tr><th style="width:22%">العميل</th><td>${escapeHtml(q.customer || '—')}</td></tr>
        <tr><th>مدة التسليم</th><td>${escapeHtml(q.delivery || '—')}</td></tr>
      </table>
      <table>
        <thead><tr><th>الوصف</th><th>الكمية</th><th>سعر الوحدة</th><th>الإجمالي</th></tr></thead>
        <tbody>${rows || '<tr><td colspan="4">—</td></tr>'}</tbody>
        <tr class="total"><td colspan="3">الإجمالي قبل الضريبة</td><td>${money(t.subtotal)}</td></tr>
        ${q.vat ? `<tr><td colspan="3">ض.ق.م ${fmt(t.vatRate)}%</td><td>${money(t.vat)}</td></tr>
        <tr class="total"><td colspan="3">الإجمالي</td><td>${money(t.total)}</td></tr>` : ''}
      </table>
      <div class="foot">
        شروط الدفع: ${escapeHtml(q.terms || '—')}<br>
        ${q.notes ? escapeHtml(q.notes) + '<br>' : ''}
        الأسعار سارية لمدة ${fmt(q.validity)} يوماً من تاريخ العرض.
      </div>`);
  }

  function printSpec() {
    const s = S.spec;
    printDoc(`
      <h1>${escapeHtml(s.name || 'بطاقة فنية')}</h1>
      <div class="sub">الكود: ${escapeHtml(s.code || '—')}</div>
      <div class="spec-grid">
        <div><b>المادة</b> ${escapeHtml(s.material || '—')}</div>
        <div><b>السماكة</b> ${escapeHtml(s.thickness || '—')}</div>
        <div><b>الأبعاد</b> ${escapeHtml(s.size || '—')}</div>
        <div><b>التشطيب</b> ${escapeHtml(s.finish || '—')}</div>
        <div><b>التحمل</b> ${escapeHtml(s.load || '—')}</div>
        <div><b>الضمان</b> ${escapeHtml(s.warranty || '—')}</div>
        <div><b>الاستخدام</b> ${escapeHtml(s.usage || '—')}</div>
        <div><b>التواصل</b> ${escapeHtml(s.contact || '—')}</div>
      </div>
      <div class="foot">CapKitco · بطاقة فنية — تُطبع لكل صنف وتُرسل مع العرض.</div>`);
  }

  function printCostSheet() {
    const r = calcCost();
    printDoc(`
      <h1>ورقة التكلفة</h1>
      <div class="sub">${new Date().toLocaleDateString('ar-EG')}</div>
      <table>
        <tr><th>المادة بعد الهالك</th><td>${money(r.material)}</td></tr>
        <tr><th>قيمة الوقت</th><td>${money(r.labor)}</td></tr>
        <tr><th>مستهلكات وتغليف وأخرى</th><td>${money(num(S.cost.consumables) + num(S.cost.packaging) + num(S.cost.other))}</td></tr>
        <tr class="total"><th>التكلفة الكاملة</th><td>${money(r.total)}</td></tr>
        <tr><th>السعر المقترح (هامش ${fmt(r.margin)}%)</th><td>${money(r.price)}</td></tr>
        <tr><th>الربح للقطعة</th><td>${money(r.profit)}</td></tr>
      </table>
      <div class="foot">CapKitco · كتاب الورش</div>`);
  }

  // ═══ تصدير / استيراد / مسح ═══
  function exportData() {
    const blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'capkitco-workshop-' + new Date().toISOString().slice(0, 10) + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function importData(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!parsed || typeof parsed !== 'object') throw new Error('ملف غير صالح');
        S = {
          settings: { ...defaults.settings, ...(parsed.settings || {}) },
          cost: { ...defaults.cost, ...(parsed.cost || {}) },
          quote: { ...defaults.quote, ...(parsed.quote || {}) },
          spec: { ...defaults.spec, ...(parsed.spec || {}) },
          defects: Array.isArray(parsed.defects) ? parsed.defects : [],
          clients: Array.isArray(parsed.clients) ? parsed.clients : [],
        };
        localStorage.setItem(KEY, JSON.stringify(S));
        location.reload();
      } catch (e) {
        alert('تعذّر استيراد الملف: ' + e.message);
      }
    };
    reader.readAsText(file);
  }

  // ═══ التهيئة ═══
  function init() {
    initTabs();
    bindFields();

    // قيم مبدئية لأدوات التسعير من الإعدادات
    if ($('pMargin')) $('pMargin').value = S.settings.margin;
    if ($('pWholesale')) $('pWholesale').value = 10;
    if ($('beFixed')) $('beFixed').value = S.settings.fixed;
    if ($('dFloor')) $('dFloor').value = S.settings.floor;

    ['pCost', 'pMargin', 'pWholesale', 'pVat'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('input', renderPrice);
      if (el) el.addEventListener('change', renderPrice);
    });

    ['beFixed', 'bePrice', 'beVar'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('input', renderBE);
    });

    ['dPrice', 'dCost', 'dFloor'].forEach((id) => {
      const el = $(id);
      if (el) el.addEventListener('input', renderDisc);
    });

    const pull = $('pullCost');
    if (pull) pull.addEventListener('click', () => {
      const r = calcCost();
      if ($('pCost')) $('pCost').value = Math.round(r.total);
      renderPrice();
    });

    // عرض السعر
    renderQuoteItems();
    renderQuoteTotals();
    $('addQuoteRow')?.addEventListener('click', () => {
      S.quote.items.push({ desc: '', qty: 1, price: 0 });
      save();
      renderQuoteItems();
      renderQuoteTotals();
    });

    // العيوب
    renderDefects();
    $('addDefect')?.addEventListener('click', () => {
      const item = {
        date: $('dDate')?.value || '',
        item: $('dItem')?.value || '',
        defect: $('dDefect')?.value || '',
        cause: $('dCause')?.value || '',
        action: $('dAction')?.value || '',
        cost: num($('dCost2')?.value),
      };
      if (!item.defect) return alert('اكتب وصف العيب');
      S.defects.unshift(item);
      save();
      ['dItem', 'dDefect', 'dCause', 'dAction', 'dCost2'].forEach((id) => { if ($(id)) $(id).value = ''; });
      renderDefects();
    });

    // العملاء
    renderClients();
    $('addClient')?.addEventListener('click', () => {
      const c = {
        name: $('cName')?.value || '',
        phone: $('cPhone')?.value || '',
        source: $('cSource')?.value || '',
        status: $('cStatus')?.value || 'جديد',
        last: $('cLast')?.value || '',
        next: $('cNext')?.value || '',
        value: num($('cValue')?.value),
      };
      if (!c.name) return alert('اكتب اسم العميل');
      S.clients.unshift(c);
      save();
      ['cName', 'cPhone', 'cSource', 'cNext', 'cValue'].forEach((id) => { if ($(id)) $(id).value = ''; });
      renderClients();
    });

    // أزرار
    $('printBtn')?.addEventListener('click', () => {
      const active = document.querySelector('.ws-panel.active')?.id;
      if (active === 'tab-quote') return printQuote();
      if (active === 'tab-spec') return printSpec();
      if (active === 'tab-cost') return printCostSheet();
      alert('اختر «عرض سعر» أو «بطاقة فنية» أو «التكلفة» للطباعة.');
    });
    $('printQuote')?.addEventListener('click', printQuote);
    $('printSpec')?.addEventListener('click', printSpec);

    $('exportBtn')?.addEventListener('click', exportData);
    $('importFile')?.addEventListener('change', (e) => {
      const f = e.target.files?.[0];
      if (f) importData(f);
    });
    $('resetBtn')?.addEventListener('click', () => {
      if (!confirm('سيمسح كل بياناتك المحلية (العملاء والعيوب والعروض). هل أخذت نسخة احتياطية؟')) return;
      localStorage.removeItem(KEY);
      location.reload();
    });

    recalcAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
