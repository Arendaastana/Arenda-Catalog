
(() => {
  const cfg = window.AVALON_CONFIG || {};
  const ready = cfg.SUPABASE_URL?.startsWith("https://") && cfg.SUPABASE_PUBLISHABLE_KEY && !cfg.SUPABASE_URL.includes("ВСТАВЬТЕ");
  const grid = document.getElementById("propertyGrid");
  const empty = document.getElementById("emptyState");
  const modal = document.getElementById("propertyModal");
  const modalContent = document.getElementById("modalContent");
  let properties = [];

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const money = n => n ? new Intl.NumberFormat("ru-RU").format(n) + " ₸/мес." : "Цена по запросу";
  const client = ready ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY) : null;
  const photoUrl = p => (p.photos && p.photos[0]) || "";
  const isVideoUrl = url => /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url || "");
  const placeholder = `<div class="photo-placeholder"><span>КОММЕРЧЕСКАЯ НЕДВИЖИМОСТЬ</span></div>`;

  function card(p) {
    const img = photoUrl(p);
    return `<article class="property-card" data-id="${esc(p.id)}">
      <button class="card-open" data-open="${esc(p.id)}" aria-label="Подробнее: ${esc(p.title)}">
        <div class="card-photo">${img ? `<img src="${esc(img)}" alt="${esc(p.title)}" loading="lazy">` : placeholder}
          <span class="status ${p.status === "Занято" ? "occupied" : ""}">${esc(p.status || "Свободно")}</span>
          ${p.photos?.length > 1 ? `<span class="photo-count">▧ ${p.photos.length}</span>` : ""}
        </div>
        <div class="card-body"><p class="card-location">${esc(p.address || "Астана")}</p><h3>${esc(p.title)}</h3>
          <div class="card-meta"><span>${p.area ? esc(p.area) + " м²" : "Площадь уточняйте"}</span><b>${esc(money(p.price))}</b></div>
        </div>
      </button></article>`;
  }

  function showModal(p) {
    const media = p.photos || [];

    const gallery = media.length
      ? media.map((url, i) => {
          if (isVideoUrl(url)) {
            return `
              <video
                class="detail-video"
                controls
                playsinline
                preload="metadata"
                aria-label="Видео объекта ${i + 1}"
              >
                <source src="${esc(url)}" type="video/mp4">
                Ваш браузер не поддерживает видео.
              </video>
            `;
          }

          return `
            <img
              src="${esc(url)}"
              alt="${esc(p.title)} ${i + 1}"
              loading="lazy"
            >
          `;
        }).join("")
      : placeholder;

    modalContent.innerHTML = `
      <div class="detail-layout">
        <div class="detail-photos">
          ${gallery}
        </div>

        <div class="detail-info">
          <span class="status ${p.status === "Занято" ? "occupied" : ""}">
            ${esc(p.status || "Свободно")}
          </span>

          <p class="card-location">${esc(p.address || "Астана")}</p>

          <h2>${esc(p.title)}</h2>

          <div class="detail-price">${esc(money(p.price))}</div>

          <p class="detail-area">
            ${p.area ? esc(p.area) + " м²" : ""}
          </p>

          <p class="detail-description">
            ${esc(p.description || "Подробности можно уточнить по телефону.")}
          </p>

          <a class="button button-dark"
             href="${contactUrl(p)}"
             target="_blank"
             rel="noopener">
            Узнать подробнее ↗
          </a>
        </div>
      </div>
    `;

    modal.classList.remove("hidden");
  }

  function contactUrl(p) {
    const number = (cfg.WHATSAPP_NUMBER || "").replace(/\D/g,"");
    const msg = encodeURIComponent(`Здравствуйте! Интересует помещение: ${p?.title || "из каталога коммерческих помещений"}`);
    return number ? `https://wa.me/${number}?text=${msg}` : `https://wa.me/?text=${msg}`;
  }

  function render() {
    let list = [...properties];
    const q = document.getElementById("searchInput").value.toLowerCase().trim();
    const status = document.getElementById("statusFilter").value;
    const sort = document.getElementById("sortFilter").value;

    if (q) list = list.filter(p => `${p.title} ${p.address} ${p.description}`.toLowerCase().includes(q));
    if (status) list = list.filter(p => p.status === status);
    if (sort === "area") list.sort((a,b)=>(b.area||0)-(a.area||0));
    if (sort === "price") list.sort((a,b)=>(a.price||0)-(b.price||0));
    if (sort === "new") list.sort((a,b)=>new Date(b.created_at||0)-new Date(a.created_at||0));

    grid.innerHTML = list.map(card).join("");
    empty.classList.toggle("hidden", list.length !== 0);

    if (!ready) grid.innerHTML = `<div class="notice">Чтобы подключить каталог, откройте файл <b>config.js</b> и вставьте Project URL и Publishable key из Supabase.</div>`;
  }

  async function load() {
    if (!ready) return render();

    const {data,error} = await client.from("properties").select("*").order("created_at",{ascending:false});

    if (error) {
      grid.innerHTML = `<div class="notice">Не удалось загрузить объекты: ${esc(error.message)}. Проверьте настройки Supabase.</div>`;
      return;
    }

    properties = data || [];
    render();
  }

  // Общий обработчик нажатий
  document.addEventListener("click", e => {
    // Увеличение фотографии в галерее объявления
    const photo = e.target.closest(".detail-photos img");

    if (photo) {
      const viewer = document.createElement("div");
      viewer.className = "image-lightbox";

      viewer.innerHTML = `
        <button class="image-lightbox-close" type="button">×</button>
        <img src="${esc(photo.currentSrc || photo.src)}" alt="${esc(photo.alt)}">
      `;

      document.body.appendChild(viewer);

      const closeViewer = () => viewer.remove();

viewer.querySelector(".image-lightbox-close").addEventListener("click", closeViewer);

// Нажатие на саму фотографию или на фон закрывает просмотр
viewer.querySelector("img").addEventListener("click", closeViewer);
viewer.addEventListener("click", closeViewer);
      });

      return;
    }

    // Открытие объявления
    const open = e.target.closest("[data-open]");

    if (open) {
      const p = properties.find(x => x.id === open.dataset.open);
      if (p) showModal(p);
    }

    // Закрытие окна объявления
    if (e.target.matches("[data-close]")) {
      modal.classList.add("hidden");
    }
  });

  // Клавиша Escape: сначала закрывает увеличенное фото, затем объявление
  document.addEventListener("keydown", e => {
    if (e.key === "Escape") {
      const viewer = document.querySelector(".image-lightbox");

      if (viewer) {
        viewer.remove();
      } else {
        modal.classList.add("hidden");
      }
    }
  });

  ["searchInput","statusFilter","sortFilter"].forEach(id =>
    document.getElementById(id).addEventListener("input",render)
  );

  document.getElementById("contactButton").href = contactUrl(null);
  document.getElementById("headerContact").href = contactUrl(null);
  document.getElementById("year").textContent = new Date().getFullYear();

  load();
})();
