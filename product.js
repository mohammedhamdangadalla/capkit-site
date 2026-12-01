// ═══ Product Detail Page ═══

let currentProduct = null;
let currentSeller = null;
let currentImages = [];
let activeImageIndex = 0;
let isGuest = true;

// ═══ استخراج معرف المنتج ═══
// الصفحات المولّدة تعيش على /product/{slug}/ بلا ?id=، والروابط القديمة
// ما زالت تعمل بـ?id=. الترتيب: بيانات الصفحة ← الاستعلام ← المسار.
window.getCurrentProductId = function () {
  const pre = window.__PRERENDER__;
  if (pre && pre.type === 'product' && pre.data && pre.data.id) return pre.data.id;

  const fromQuery = new URLSearchParams(window.location.search).get('id');
  if (fromQuery) return fromQuery;

  const match = window.location.pathname.match(/\/product\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
};

// ═══ Init ═══
async function initProduct() {
  if (!window.supabaseClient) {
    showNotFound();
    return;
  }

  // التحقق من تسجيل الدخول
  const { data: { session } } = await window.supabaseClient.auth.getSession();
  isGuest = !session;

  const pre = window.__PRERENDER__;
  const params = new URLSearchParams(window.location.search);
  let productId = params.get('id');

  try {
    let product;

    if (pre && pre.type === 'product' && pre.data) {
      // ✅ صفحة مولّدة مسبقاً: البيانات مضمّنة في الصفحة — لا طلب شبكة ولا انتظار
      product = pre.data;
      currentSeller = pre.seller || null;
    } else {
      if (!productId) {
        showNotFound();
        return;
      }

      const { data, error } = await window.supabaseClient
        .from('products')
        .select('*')
        .eq('id', productId)
        .single();

      if (error || !data) {
        console.error('Product fetch error:', error);
        showNotFound();
        return;
      }
      product = data;
    }

    productId = product.id;
    currentProduct = product;
    currentImages = product.images || [];

    // ✅ تسجيل المشاهدة
    logProductView(product);

    if (!currentSeller) await loadSeller(product);
    else if (!currentSeller.whatsapp && !isGuest) await loadSeller(product);
    renderProduct();
    showContent();

    // تشغيل فحص زر الأدمن
    await initAdminSuspendButton(productId);

  } catch (err) {
    console.error(err);
    showNotFound();
  }
}

// ✅ دالة تسجيل المشاهدات
async function logProductView(product) {
  try {
    await window.supabaseClient
      .from('profile_views')
      .insert([{ profile_id: product.seller_id }]);
  } catch (err) {
    console.warn('Profile view log failed:', err);
  }

  try {
    await window.supabaseClient
      .from('products')
      .update({ views_count: (product.views_count || 0) + 1 })
      .eq('id', product.id);
  } catch (err) {}
}

// ═══ Admin Suspend Button Logic ═══
async function initAdminSuspendButton(productId) {
    const { data: { session } } = await window.supabaseClient.auth.getSession();
    if (!session?.user) return;

    const { data: profile } = await window.supabaseClient
        .from('profiles')
        .select('role')
        .eq('id', session.user.id)
        .single();

    if (profile?.role === 'admin') {
        const container = document.getElementById('adminSuspendContainer');
        if (container) {
            container.style.display = 'block';
            
            const btn = document.getElementById('btnSuspendProduct');
            btn.addEventListener('click', async () => {
                const reason = prompt('اكتب سبب التعليق (سيظهر للبائع):');
                if (!reason) return;
                const rec = prompt('اكتب توصية للتحسين (اختياري):');

                btn.disabled = true;
                btn.textContent = 'جاري التعليق...';

                const { error } = await window.supabaseClient.rpc('suspend_content', {
                    p_content_type: 'product',
                    p_content_id: productId,
                    p_reason: reason,
                    p_recommendation: rec || null
                });

                if (error) {
                    alert('❌ خطأ: ' + error.message);
                    btn.disabled = false;
                    btn.textContent = '⛔ تعليق هذا المنتج (للمشرفين)';
                } else {
                    alert('✅ تم تعليق المنتج بنجاح. سيختفي من الموقع الآن.');
                    window.location.href = '/'; 
                }
            });
        }
    }
}

// ═══ Load Seller ═══
async function loadSeller(product) {
  try {
    if (product.seller_id) {
      // الزائر يقرأ من العرض العام (بلا email/phone)، والمتسجل من الجدول كالسابق
      const table = isGuest ? 'public_profiles' : 'profiles';
      const columns = isGuest
        ? 'full_name, role, whatsapp, city, avatar_url'
        : 'full_name, role, whatsapp, phone, city, avatar_url';

      const { data: profile } = await window.supabaseClient
        .from(table)
        .select(columns)
        .eq('id', product.seller_id)
        .single();

      if (profile) {
        currentSeller = {
          name: profile.full_name || 'بائع',
          type: 'individual',
          role: profile.role,
          id: product.seller_id,
          whatsapp: profile.whatsapp || profile.phone,
          city: profile.city,
          avatar_url: profile.avatar_url
        };
        return;
      }
    }

    if (product.workshop_id) {
      const { data: workshop } = await window.supabaseClient
        .from('workshops')
        .select('*')
        .eq('id', product.workshop_id)
        .single();

      if (workshop) {
        currentSeller = {
          name: workshop.name || 'ورشة',
          type: 'workshop',
          id: workshop.id, // ✅ هنا نستخدم id الورشة
          whatsapp: workshop.whatsapp,
          avatar_url: workshop.logo_url
        };
        return;
      }
    }
    currentSeller = { name: 'بائع', type: 'individual', id: product.seller_id };

  } catch (err) {
    console.warn('Seller fetch error:', err);
    currentSeller = { name: 'بائع', type: 'individual' };
  }
}

// ═══ Render Product ═══
function renderProduct() {
  const p = currentProduct;

  document.getElementById('productTitle').textContent = p.title || 'بدون اسم';

  const priceEl = document.getElementById('productPrice');

  // المنتج الرقمي فقط هو «مجاني». سعر 0 في منتج عادي يعني «السعر عند الطلب».
  const isDigital = Boolean(
    (p.specs && (p.specs.access === 'free' || p.specs.url)) || p.slug === 'interactive-book'
  );
  const hasPrice = Number(p.price) > 0;

  priceEl.innerHTML = isDigital
    ? '<span>مجاني</span>'
    : hasPrice
      ? `<span>${p.price}</span><small>${p.currency || 'EGP'}</small>`
      : '<span style="font-size:1.1rem;">السعر عند الطلب</span>';

  document.getElementById('productDescription').textContent = p.description || 'لا يوجد وصف';

  renderBadges();
  renderGallery();
  renderSeller();
  renderWhatsApp();
  applyDigitalCta();
  
  document.title = `${p.title || 'المنتج'} — Capkitco`;
  
  renderProductLike(p.id);
  
  setTimeout(() => {
    const shareBtn = document.getElementById('shareBtn');
    if (shareBtn) {
      shareBtn.onclick = () => shareItem('product', p.id, p.title, p.images?.[0], itemUrlAbsolute('product', p));
    }
  }, 100);

  updateOpenGraph({
    title: p.title || 'منتج',
    description: p.description?.substring(0, 160) || 'منتج من Capkitco',
    image: p.images?.[0] || 'https://capkitco.com/icon-512.png',
    url: window.__PRERENDER__?.url || `https://capkitco.com/product.html?id=${p.id}`
  });
    
  initComments('product', p.id);
  initRating('product', p.id);
}

// ═══ المنتج الرقمي المجاني ═══
function normalizeDigitalUrl(u) {
  if (!u) return null;
  try {
    const url = new URL(u, window.location.origin);
    // أضف .html تلقائياً لمسار بلا امتداد (مثال: /workshop → /workshop.html)
    if (url.pathname !== '/' && !url.pathname.endsWith('/') && !/\.[a-z0-9]{2,5}$/i.test(url.pathname)) {
      url.pathname += '.html';
    }
    return url.pathname + url.search + url.hash;
  } catch (e) {
    return u;
  }
}

function applyDigitalCta() {
  const p = currentProduct;
  const isDigital = Boolean(
    (p.specs && (p.specs.access === 'free' || p.specs.url)) || p.slug === 'interactive-book'
  );
  if (!isDigital) return;

  const orderBtn = document.getElementById('orderProductBtn');
  if (orderBtn) orderBtn.style.display = 'none';

  // رابط المحتوى: من بيانات المنتج أولاً، ثم الكتاب القديم كاحتياط
  const raw = (p.specs && p.specs.url) || (p.slug === 'interactive-book' ? '/book.html' : '');
  const target = normalizeDigitalUrl(raw);

  const wa = document.getElementById('whatsappBtn');
  if (!wa) return;

  if (!target) {
    wa.style.display = 'none';
    return;
  }

  wa.href = target;
  wa.removeAttribute('target');
  wa.textContent = '📘 افتح المحتوى مجاناً';
  wa.style.background = 'var(--gold)';
  wa.style.color = 'var(--obsidian)';
}

// ═══ Badges ═══
function renderBadges() {
  const p = currentProduct;
  const container = document.getElementById('productBadges');
  container.innerHTML = '';

  if (p.is_capkit_original) {
    const b = document.createElement('span');
    b.className = 'badge-tag original';
    b.textContent = '✨ أصلي';
    container.appendChild(b);
  }

  if (p.seller_type === 'workshop') {
    const b = document.createElement('span');
    b.className = 'badge-tag workshop';
    b.textContent = '🏭 ورشة';
    container.appendChild(b);
  } else {
    const b = document.createElement('span');
    b.className = 'badge-tag individual';
    b.textContent = '👤 بائع حر';
    container.appendChild(b);
  }

  if (p.status === 'published') {
    const b = document.createElement('span');
    b.className = 'badge-tag status';
    b.textContent = '✅ متاح';
    container.appendChild(b);
  }

  if (p.serial_number) {
    const b = document.createElement('span');
    b.className = 'badge-tag original';
    b.textContent = `N° ${p.serial_number}`;
    container.appendChild(b);
  }
}

// ═══ Gallery ═══
function renderGallery() {
  const main = document.getElementById('galleryMain');
  const thumbs = document.getElementById('galleryThumbs');

  if (currentImages.length > 0) {
    main.innerHTML = `<img src="${optimizeImage(currentImages[0], 1000)}" alt="${currentProduct?.title || 'صورة المنتج'}" loading="eager" decoding="async" fetchpriority="high" width="800" height="800" onerror="this.parentElement.innerHTML='<span class=\\'placeholder-icon\\'>📦</span>'">`;
  }

  thumbs.innerHTML = '';
  currentImages.forEach((url, index) => {
    const t = document.createElement('div');
    t.className = 'gallery-thumb' + (index === 0 ? ' active' : '');
    t.innerHTML = `<img src="${optimizeImage(url, 160)}" alt="صورة ${index + 1}" loading="lazy" decoding="async" width="70" height="70" onerror="this.parentElement.innerHTML='<span>📦</span>'">`;
    t.addEventListener('click', () => switchImage(index));
    thumbs.appendChild(t);
  });

  if (currentImages.length <= 1) {
    thumbs.style.display = 'none';
  }
}

function switchImage(index) {
  activeImageIndex = index;
  const main = document.getElementById('galleryMain');
  main.innerHTML = `<img src="${optimizeImage(currentImages[index], 1000)}" alt="صورة المنتج" loading="eager" decoding="async" width="800" height="800">`;

  document.querySelectorAll('.gallery-thumb').forEach((t, i) => {
    t.classList.toggle('active', i === index);
  });
}

// ═══ Seller ═══
function renderSeller() {
  if (!currentSeller) return;

  const box = document.getElementById('sellerBox');
  const icon = currentSeller.type === 'workshop' ? '🏭' : '👤';
  const roleText = currentSeller.type === 'workshop' ? 'ورشة / شركة' : 'بائع حر';

  // ✅ التوجيه الذكي: إذا كان ورشة نفتح صفحة الورشة، وإذا كان بائعاً حراً نفتح صفحة المستخدم
  let sellerLink = '#';
  if (currentSeller.id) {
    sellerLink = currentSeller.type === 'workshop' 
      ? `/workshop.html?id=${currentSeller.id}` 
      : `/user.html?id=${currentSeller.id}`;
  }

  // ✅ التحقق من وجود صورة للبائع أو شعار للورشة
  let avatarHTML = '';
  if (currentSeller.avatar_url) {
    avatarHTML = `<a href="${sellerLink}" class="seller-avatar" style="text-decoration:none; background-image: url('${optimizeImage(currentSeller.avatar_url, 200)}'); background-size: cover; background-position: center; color: transparent;"></a>`;
  } else {
    avatarHTML = `<a href="${sellerLink}" class="seller-avatar" style="text-decoration:none;">${icon}</a>`;
  }

  box.innerHTML = `
    ${avatarHTML}
    <div class="seller-info">
      <h4>
        <a href="${sellerLink}" style="color: inherit; text-decoration: none;">
          ${escapeHtml(currentSeller.name)}
        </a>
      </h4>
      <p>${roleText} · موثّق · <span style="color: var(--gold);">شوف الملف ←</span></p>
    </div>
  `;
}

// ═══ WhatsApp (Guests) ═══
function renderWhatsApp() {
  const btn = document.getElementById('whatsappBtn');
  const p = currentProduct;

  if (isGuest) {
    btn.href = 'javascript:void(0)';
    btn.innerHTML = '<span>🔒</span><span>سجل دخول لرؤية رقم التواصل</span>';
    btn.style.background = 'var(--obsidian-3)';
    btn.style.color = 'var(--gold)';
    btn.style.border = '1px solid var(--gold)';
    btn.onclick = () => window.location.href = '/auth.html';
    return;
  }

  const rawPhone = currentSeller?.whatsapp || currentSeller?.phone || '';
  const phone = typeof window.normalizeWhatsApp === 'function'
    ? window.normalizeWhatsApp(rawPhone)
    : String(rawPhone).replace(/\D/g, '');

  const productUrl = itemUrlAbsolute('product', p);
  const message = `مرحباً، أنا مهتم بالمنتج:\n\n${p.title}\n${p.price} ${p.currency}\n\n${productUrl}`;
  const encodedMsg = encodeURIComponent(message);

  if (!phone) {
    // لا نفتح واتساب فارغاً: رسالة واضحة بدل شاشة اختيار جهة اتصال
    btn.href = 'javascript:void(0)';
    btn.innerHTML = '<span>⚠️</span><span>رقم البائع غير متاح</span>';
    btn.onclick = (e) => {
      e.preventDefault();
      alert('رقم البائع غير متاح حالياً.\nحدّث الصفحة، أو تواصل عبر المنصة من لوحة التحكم.');
    };
    return;
  }

  btn.href = `https://wa.me/${phone}?text=${encodedMsg}`;
}

// ═══ Helpers ═══
function showNotFound() {
  document.getElementById('loadingState').style.display = 'none';
  document.getElementById('productContent').style.display = 'none';
  document.getElementById('notFoundState').style.display = 'block';
}

function showContent() {
  document.getElementById('loadingState').style.display = 'none';
  document.getElementById('notFoundState').style.display = 'none';
  document.getElementById('productContent').style.display = 'block';
}

function escapeHtml(text) {
  if (!text) return '';
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// ═══ Start ═══
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initProduct);
} else {
  initProduct();
}

async function renderProductLike(productId) {
  const container = document.getElementById('likeContainer');
  if (!container) return;
  container.innerHTML = renderLikeButton('product', productId);
  await refreshLikeButton('product', productId);
}

function updateOpenGraph({ title, description, image, url }) {
  const fullTitle = `${title} — CapKit Co.`;
  const ogTitle = document.getElementById('ogTitle');
  const ogDesc = document.getElementById('ogDescription');
  const ogImage = document.getElementById('ogImage');
  const ogUrl = document.getElementById('ogUrl');
  if (ogTitle) ogTitle.setAttribute('content', fullTitle);
  if (ogDesc) ogDesc.setAttribute('content', description);
  if (ogImage) ogImage.setAttribute('content', image);
  if (ogUrl) ogUrl.setAttribute('content', url);
  const tTitle = document.getElementById('twitterTitle');
  const tDesc = document.getElementById('twitterDescription');
  const tImage = document.getElementById('twitterImage');
  if (tTitle) tTitle.setAttribute('content', fullTitle);
  if (tDesc) tDesc.setAttribute('content', description);
  if (tImage) tImage.setAttribute('content', image);
}
