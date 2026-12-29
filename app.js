
(() => {
  const cfg = window.AVALON_CONFIG || {};
  const ready = cfg.SUPABASE_URL?.startsWith("https://") && cfg.SUPABASE_PUBLISHABLE_KEY && !cfg.SUPABASE_URL.includes("ВСТАВЬТЕ");

  const grid = document.getElementById("propertyGrid");
  const empty = document.getElementById("emptyState");
  const modal = document.getElementById("propertyModal");
  const modalContent = document.getElementById("modalContent");

  let properties = [];
  let currentView = "list";
  let map = null;
  let markers = null;
  let leafletPromise = null;
  let imageViewer = null;
  let viewerImages = [];
  let viewerIndex = 0;
  let previousBodyOverflow = "";

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

  const money = n => n
    ? new Intl.NumberFormat("ru-RU").format(n) + " ₸/мес."
    : "Цена по запросу";

  const client = ready
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY)
    : null;

  const photoUrl = p => (p.photos && p.photos[0]) || "";
  const isVideoUrl = url => /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url || "");

  const placeholder = `<div class="photo-placeholder"><span>КОММЕРЧЕСКАЯ НЕДВИЖИМОСТЬ</span></div>`;

  // Индивидуальная ссылка объекта
  function propertyUrl(p) {
    const url = new URL(window.location.href);
    url.searchParams.set("id", p.id);
    return url.href;
  }

  // Поделиться индивидуальной ссылкой
  async function sharePropertyLink(id, button) {
    const p = properties.find(x => String(x.id) === String(id));
    if (!p) return;

    const link = propertyUrl(p);

    if (navigator.share) {
      try {
        await navigator.share({
          title: p.title,
          text: `Посмотрите объект: ${p.title}`,
          url: link
        });
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(link);
    } catch (error) {
      const input = document.createElement("textarea");
      input.value = link;
      input.style.position = "fixed";
      input.style.opacity = "0";
      document.body.appendChild(input);
      input.select();
      document.execCommand("copy");
      input.remove();
    }

    if (button) {
      const oldText = button.innerHTML;
      button.textContent = "Ссылка скопирована!";
      setTimeout(() => {
        button.innerHTML = oldText;
      }, 2000);
    }
  }

  // Создание переключателей и контейнера карты
  function createMapInterface() {
    const controls = document.createElement("div");
    controls.className = "catalog-view-switch";

    controls.innerHTML = `
      <button type="button" class="button button-dark view-switch active" data-view="list">
        Список объектов
      </button>
      <button type="button" class="button button-outline view-switch" data-view="map">
        Объекты на карте
      </button>
    `;

    grid.parentNode.insertBefore(controls, grid);

    const mapContainer = document.createElement("div");
    mapContainer.id = "publicObjectsMap";
    mapContainer.style.cssText = `
      display:none;
      width:100%;
      height:550px;
      margin:20px 0;
      border-radius:16px;
      overflow:hidden;
      z-index:1;
    `;

    grid.parentNode.insertBefore(mapContainer, grid.nextSibling);

    const style = document.createElement("style");

    style.textContent = `
      .catalog-view-switch {
        display:flex;
        flex-wrap:wrap;
        gap:12px;
        margin:0 0 22px;
      }
      .catalog-view-switch .view-switch {
        cursor:pointer;
      }
      .catalog-view-switch .view-switch.active {
        background:#243f35;
        color:#fff;
        border-color:#243f35;
      }
      #publicObjectsMap {
        background:#e9eee9;
      }
      .map-popup {
        min-width:190px;
        max-width:230px;
      }
      .map-popup img {
        width:100%;
        height:110px;
        object-fit:cover;
        border-radius:8px;
        margin-bottom:8px;
      }
      .map-popup h3 {
        font-size:16px;
        margin:4px 0 7px;
      }
      .map-popup p {
        margin:4px 0;
        font-size:13px;
      }
      .map-popup button {
        margin-top:9px;
        padding:9px 13px;
        border:0;
        border-radius:7px;
        background:#243f35;
        color:white;
        cursor:pointer;
      }
      .share-property-link {
        margin-top:12px;
        cursor:pointer;
      }
      @media(max-width:600px) {
        #publicObjectsMap {
          height:430px !important;
        }
        .catalog-view-switch {
          gap:8px;
        }
        .catalog-view-switch .view-switch {
          font-size:13px;
          padding:10px 12px;
        }
      }
    `;

    document.head.appendChild(style);

    controls.addEventListener("click", e => {
      const button = e.target.closest("[data-view]");
      if (!button) return;
      switchView(button.dataset.view);
    });
  }

  // Загрузка библиотеки Leaflet
  function loadLeaflet() {
    if (window.L) return Promise.resolve();
    if (leafletPromise) return leafletPromise;

    leafletPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-leaflet-css]')) {
        const css = document.createElement("link");
        css.rel = "stylesheet";
        css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
        css.dataset.leafletCss = "true";
        document.head.appendChild(css);
      }

      const script = document.createElement("script");
      script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
      script.onload = resolve;
      script.onerror = () => reject(new Error("Не удалось загрузить библиотеку карты."));
      document.head.appendChild(script);
    });

    return leafletPromise;
  }

  function switchView(view) {
    currentView = view;

    document.querySelectorAll(".view-switch").forEach(button => {
      const active = button.dataset.view === view;
      button.classList.toggle("active", active);
      button.classList.toggle("button-dark", active);
      button.classList.toggle("button-outline", !active);
    });

    const mapContainer = document.getElementById("publicObjectsMap");

    if (view === "list") {
      grid.style.display = "";
      mapContainer.style.display = "none";
      render();
      return;
    }

    grid.style.display = "none";
    empty.classList.add("hidden");
    mapContainer.style.display = "block";

    loadLeaflet()
      .then(() => {
        initPublicMap();
        renderMap();
        setTimeout(() => map.invalidateSize(), 100);
      })
      .catch(error => {
        mapContainer.innerHTML = `
          <div class="notice" style="padding:20px">
            ${esc(error.message)} Проверьте подключение к интернету.
          </div>
        `;
      });
  }

  function initPublicMap() {
    if (map) return;

    map = L.map("publicObjectsMap").setView([51.1694, 71.4491], 11);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);

    markers = L.layerGroup().addTo(map);
  }

  function renderMap() {
    if (!map || !markers) return;

    markers.clearLayers();

    const q = document.getElementById("searchInput").value.toLowerCase().trim();
    const status = document.getElementById("statusFilter").value;

    let list = [...properties];

    if (q) {
      list = list.filter(p =>
        `${p.title} ${p.address} ${p.description}`.toLowerCase().includes(q)
      );
    }

    if (status) {
      list = list.filter(p => p.status === status);
    }

    let points = [];

    list.forEach(p => {
      const lat = Number(p.latitude);
      const lng = Number(p.longitude);

      if (p.latitude == null || p.longitude == null ||
          !Number.isFinite(lat) || !Number.isFinite(lng)) {
        return;
      }

      const marker = L.marker([lat, lng]);

      const img = photoUrl(p);
      const image = img && !isVideoUrl(img)
        ? `<img src="${esc(img)}" alt="${esc(p.title)}">`
        : "";

      marker.bindPopup(`
        <div class="map-popup">
          ${image}
          <h3>${esc(p.title)}</h3>
          <p>${p.area ? esc(p.area) + " м²" : "Площадь уточняйте"}</p>
          <p><b>${esc(money(p.price))}</b></p>
          <p>${esc(p.status || "Свободно")}</p>
          <button type="button" data-open="${esc(p.id)}">
            Подробнее
          </button>
        </div>
      `);

      markers.addLayer(marker);
      points.push([lat, lng]);
    });

    if (points.length) {
      map.fitBounds(points, { padding: [35, 35], maxZoom: 15 });
    } else {
      map.setView([51.1694, 71.4491], 11);
    }
  }

  function card(p) {
    const img = photoUrl(p);

    return `<article class="property-card" data-id="${esc(p.id)}">
      <button class="card-open" data-open="${esc(p.id)}" aria-label="Подробнее: ${esc(p.title)}">
        <div class="card-photo">
          ${img ? `<img src="${esc(img)}" alt="${esc(p.title)}" loading="lazy">` : placeholder}
          <span class="status ${p.status === "Занято" ? "occupied" : ""}">${esc(p.status || "Свободно")}</span>
          ${p.photos?.length > 1 ? `<span class="photo-count">▧ ${p.photos.length}</span>` : ""}
        </div>
        <div class="card-body">
          <p class="card-location">${esc(p.address || "Астана")}</p>
          <h3>${esc(p.title)}</h3>
          <div class="card-meta">
            <span>${p.area ? esc(p.area) + " м²" : "Площадь уточняйте"}</span>
            <b>${esc(money(p.price))}</b>
          </div>
        </div>
      </button>
    </article>`;
  }

  // Открытие полноэкранного просмотра фотографий
  function openImageViewer(images, startIndex) {
    if (!images.length) return;

    closeImageViewer();

    viewerImages = images;
    viewerIndex = Math.max(0, Math.min(startIndex, images.length - 1));

    imageViewer = document.createElement("div");
    imageViewer.className = "image-lightbox";
    imageViewer.setAttribute("role", "dialog");
    imageViewer.setAttribute("aria-modal", "true");
    imageViewer.setAttribute("aria-label", "Просмотр фотографий");

    imageViewer.innerHTML = `
      <button class="image-lightbox-close" type="button" aria-label="Закрыть просмотр">×</button>
      <button class="image-lightbox-arrow image-lightbox-prev" type="button" aria-label="Предыдущая фотография">‹</button>
      <div class="image-lightbox-content">
        <img class="image-lightbox-image" src="" alt="">
        <div class="image-lightbox-counter"></div>
      </div>
      <button class="image-lightbox-arrow image-lightbox-next" type="button" aria-label="Следующая фотография">›</button>
    `;

    document.body.appendChild(imageViewer);

    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    imageViewer.querySelector(".image-lightbox-close").addEventListener("click", closeImageViewer);
    imageViewer.querySelector(".image-lightbox-prev").addEventListener("click", showPreviousImage);
    imageViewer.querySelector(".image-lightbox-next").addEventListener("click", showNextImage);

    imageViewer.addEventListener("click", e => {
      if (e.target === imageViewer) closeImageViewer();
    });

    // Перелистывание фотографий пальцем на телефоне
    let touchStartX = 0;
    let touchStartY = 0;

    imageViewer.addEventListener("touchstart", e => {
      if (!e.touches.length) return;
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }, { passive: true });

    imageViewer.addEventListener("touchend", e => {
      if (!e.changedTouches.length) return;

      const deltaX = e.changedTouches[0].clientX - touchStartX;
      const deltaY = e.changedTouches[0].clientY - touchStartY;

      if (Math.abs(deltaX) > 45 && Math.abs(deltaX) > Math.abs(deltaY)) {
        if (deltaX < 0) showNextImage();
        else showPreviousImage();
      }
    }, { passive: true });

    updateImageViewer();
  }

  // Обновление фотографии и счётчика
  function updateImageViewer() {
    if (!imageViewer || !viewerImages.length) return;

    const current = viewerImages[viewerIndex];
    const image = imageViewer.querySelector(".image-lightbox-image");
    const counter = imageViewer.querySelector(".image-lightbox-counter");

    image.src = current.src;
    image.alt = current.alt || "Фотография объекта";
    counter.textContent = `${viewerIndex + 1} / ${viewerImages.length}`;

    const hasSeveral = viewerImages.length > 1;
    imageViewer.querySelector(".image-lightbox-prev").classList.toggle("hidden", !hasSeveral);
    imageViewer.querySelector(".image-lightbox-next").classList.toggle("hidden", !hasSeveral);
  }

  // Следующая фотография
  function showNextImage() {
    if (!viewerImages.length) return;
    viewerIndex = (viewerIndex + 1) % viewerImages.length;
    updateImageViewer();
  }

  // Предыдущая фотография
  function showPreviousImage() {
    if (!viewerImages.length) return;
    viewerIndex = (viewerIndex - 1 + viewerImages.length) % viewerImages.length;
    updateImageViewer();
  }

  // Закрытие полноэкранного просмотра
  function closeImageViewer() {
    if (imageViewer) {
      imageViewer.remove();
      imageViewer = null;
    }

    viewerImages = [];
    viewerIndex = 0;
    document.body.style.overflow = previousBodyOverflow;
  }

  function showModal(p) {
    // Учитываем просмотр объявления
    if (client && p?.id) {
      client.rpc("increment_property_view", {
        p_property_id: p.id
      }).then(({ error }) => {
        if (error) console.error("Ошибка подсчёта просмотров:", error);
      });
    }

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
              tabindex="0"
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

          <button type="button"
            class="button button-outline share-property-link"
            data-share-link="${esc(p.id)}">
            <svg width="17" height="17" viewBox="0 0 24 24"
                 fill="none" stroke="currentColor"
                 stroke-width="2" stroke-linecap="round"
                 stroke-linejoin="round"
                 style="vertical-align:middle;margin-right:6px">
              <circle cx="18" cy="5" r="3"/>
              <circle cx="6" cy="12" r="3"/>
              <circle cx="18" cy="19" r="3"/>
              <path d="m8.7 10.7 6.6-4.4M8.7 13.3l6.6 4.4"/>
            </svg>
            Поделиться ссылкой
          </button>
        </div>
      </div>
    `;

    const url = new URL(window.location.href);
    url.searchParams.set("id", p.id);
    history.replaceState({}, "", url);

    modal.classList.remove("hidden");
  }

  function closeModal() {
    closeImageViewer();
    modal.classList.add("hidden");

    const url = new URL(window.location.href);
    url.searchParams.delete("id");
    history.replaceState({}, "", url);
  }

  function contactUrl(p) {
    const number = (cfg.WHATSAPP_NUMBER || "").replace(/\D/g, "");
    const msg = encodeURIComponent(
      `Здравствуйте! Интересует помещение: ${p?.title || "из каталога коммерческих помещений"}`
    );

    return number
      ? `https://wa.me/${number}?text=${msg}`
      : `https://wa.me/?text=${msg}`;
  }

  function render() {
    let list = [...properties];

    const q = document.getElementById("searchInput").value.toLowerCase().trim();
    const status = document.getElementById("statusFilter").value;
    const sort = document.getElementById("sortFilter").value;

    if (q) {
      list = list.filter(p =>
        `${p.title} ${p.address} ${p.description}`.toLowerCase().includes(q)
      );
    }

    if (status) list = list.filter(p => p.status === status);

    if (sort === "area") {
      list.sort((a, b) => (b.area || 0) - (a.area || 0));
    }

    if (sort === "price") {
      list.sort((a, b) => (a.price || 0) - (b.price || 0));
    }

    if (sort === "new") {
      list.sort((a, b) =>
        new Date(b.created_at || 0) - new Date(a.created_at || 0)
      );
    }

    grid.innerHTML = list.map(card).join("");
    empty.classList.toggle("hidden", list.length !== 0);

    if (!ready) {
      grid.innerHTML = `
        <div class="notice">
          Чтобы подключить каталог, откройте файл <b>config.js</b>
          и вставьте Project URL и Publishable key из Supabase.
        </div>
      `;
    }

    if (currentView === "map" && map) renderMap();
  }

  async function load() {
    if (!ready) return render();

    const { data, error } = await client
      .from("properties")
      .select("*")
      .order("created_at", { ascending: false });

    if (error) {
      grid.innerHTML = `
        <div class="notice">
          Не удалось загрузить объекты: ${esc(error.message)}.
          Проверьте настройки Supabase.
        </div>
      `;
      return;
    }

    properties = data || [];
    render();

    const params = new URLSearchParams(window.location.search);
    const propertyId = params.get("id");

    if (propertyId) {
      const p = properties.find(x => String(x.id) === String(propertyId));

      if (p) {
        showModal(p);
      }
    }
  }

  // ==========================================
  // ОТПРАВКА ЗАЯВКИ НА АРЕНДУ В SUPABASE
  // ==========================================

  function setupRentalRequestForm() {
    const form = document.getElementById("rentalRequestForm");
    const message = document.getElementById("requestFormMessage");
    const submitButton = document.getElementById("requestSubmitButton");

    if (!form || !message || !submitButton) return;

    form.addEventListener("submit", async e => {
      e.preventDefault();

      message.textContent = "";
      message.className = "request-form-message";

      if (!client) {
        message.textContent = "Не удалось подключиться к базе данных. Попробуйте позже.";
        message.classList.add("error");
        return;
      }

      const name = document.getElementById("requestName").value.trim();
      const phone = document.getElementById("requestPhone").value.trim();
      const requestType = document.getElementById("requestType").value;
      const area = document.getElementById("requestArea").value.trim();
      const budget = document.getElementById("requestBudget").value.trim();
      const comment = document.getElementById("requestComment").value.trim();
      const consent = document.getElementById("requestConsent").checked;

      if (name.length < 2) {
        message.textContent = "Укажите имя (не менее 2 символов).";
        message.classList.add("error");
        document.getElementById("requestName").focus();
        return;
      }

      const phoneDigits = phone.replace(/\D/g, "");

      if (phoneDigits.length < 7) {
        message.textContent = "Проверьте правильность номера телефона.";
        message.classList.add("error");
        document.getElementById("requestPhone").focus();
        return;
      }

      if (!requestType) {
        message.textContent = "Выберите тип помещения.";
        message.classList.add("error");
        document.getElementById("requestType").focus();
        return;
      }

      if (!consent) {
        message.textContent = "Необходимо согласие на обработку персональных данных.";
        message.classList.add("error");
        document.getElementById("requestConsent").focus();
        return;
      }

      const payload = {
        name,
        phone,
        request_type: requestType,
        area: area || null,
        budget: budget || null,
        comment: comment || null,
        consent: true
      };

      const originalButtonText = submitButton.textContent;

      submitButton.disabled = true;
      submitButton.textContent = "Отправляем...";
      submitButton.style.opacity = "0.65";
      submitButton.style.cursor = "wait";

      try {
        const { error } = await client
          .from("rental_requests")
          .insert(payload);

        if (error) {
          console.error("Ошибка отправки заявки:", error);
          throw error;
        }

        form.reset();

        message.textContent = "Спасибо! Ваша заявка отправлена. Мы свяжемся с вами.";
        message.classList.add("success");

      } catch (error) {
        console.error("Ошибка отправки заявки:", error);

        message.textContent =
          "Не удалось отправить заявку. Попробуйте ещё раз или свяжитесь с нами через WhatsApp.";

        message.classList.add("error");

      } finally {
        submitButton.disabled = false;
        submitButton.textContent = originalButtonText;
        submitButton.style.opacity = "";
        submitButton.style.cursor = "";
      }
    });
  }

  // Общий обработчик нажатий
  document.addEventListener("click", e => {
    const shareButton = e.target.closest("[data-share-link]");

    if (shareButton) {
      sharePropertyLink(shareButton.dataset.shareLink, shareButton);
      return;
    }

    const photo = e.target.closest(".detail-photos img");

    if (photo) {
      const images = Array.from(
        modalContent.querySelectorAll(".detail-photos img")
      ).map(img => ({
        src: img.currentSrc || img.src,
        alt: img.alt
      }));

      const index = Array.from(
        modalContent.querySelectorAll(".detail-photos img")
      ).indexOf(photo);

      openImageViewer(images, index);
      return;
    }

    const open = e.target.closest("[data-open]");

    if (open) {
      const p = properties.find(x => String(x.id) === String(open.dataset.open));
      if (p) showModal(p);
    }

    if (e.target.matches("[data-close]")) {
      closeModal();
    }
  });

  // Открытие фотографии клавишей Enter или пробел
  document.addEventListener("keydown", e => {
    if (imageViewer) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeImageViewer();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        showNextImage();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        showPreviousImage();
      }
      return;
    }

    if (e.key === "Escape") {
      closeModal();
      return;
    }

    if (
      (e.key === "Enter" || e.key === " ") &&
      document.activeElement?.matches(".detail-photos img")
    ) {
      e.preventDefault();
      document.activeElement.click();
    }
  });

  ["searchInput", "statusFilter", "sortFilter"].forEach(id =>
    document.getElementById(id).addEventListener("input", render)
  );

  document.getElementById("contactButton").href = contactUrl(null);
  document.getElementById("headerContact").href = contactUrl(null);
  document.getElementById("year").textContent = new Date().getFullYear();

  createMapInterface();
  setupRentalRequestForm();
  load();
})();
