
(() => {
  const cfg = window.AVALON_CONFIG || {};

  const ready =
    cfg.SUPABASE_URL &&
    cfg.SUPABASE_URL.startsWith("https://") &&
    cfg.SUPABASE_PUBLISHABLE_KEY &&
    !cfg.SUPABASE_URL.includes("ВСТАВЬТЕ");

  const $ = id => document.getElementById(id);

  const client = ready
    ? window.supabase.createClient(
        cfg.SUPABASE_URL,
        cfg.SUPABASE_PUBLISHABLE_KEY
      )
    : null;

  let currentPhotos = [];
  let currentVideo = "";

  let adminMap = null;
  let mapMarker = null;

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

  function isVideoUrl(url) {
    return /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url || "");
  }

  function message(id, txt, error = false) {
    const el = $(id);
    if (!el) return;

    el.textContent = txt;
    el.className = "message " + (error ? "error" : "success");
  }

  function renderVideo() {
    const preview = $("videoPreview");
    if (!preview) return;

    preview.innerHTML = "";

    if (!currentVideo) {
      preview.textContent = "Видео пока не добавлено.";
      return;
    }

    const video = document.createElement("video");
    video.src = currentVideo;
    video.controls = true;
    video.playsInline = true;
    video.preload = "metadata";
    video.style.width = "100%";
    video.style.maxWidth = "420px";
    video.style.display = "block";
    video.style.marginTop = "10px";

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.textContent = "Убрать видео";
    removeButton.className = "photo-delete";
    removeButton.style.marginTop = "8px";

    removeButton.addEventListener("click", () => {
      currentVideo = "";
      if ($("videoUrl")) $("videoUrl").value = "";
      if ($("videoFile")) $("videoFile").value = "";
      renderVideo();
    });

    preview.appendChild(video);
    preview.appendChild(removeButton);
  }

  function updateMapInputs(lat, lng) {
    $("latitude").value = Number(lat).toFixed(7);
    $("longitude").value = Number(lng).toFixed(7);
  }

  function setMapPoint(lat, lng) {
    if (!adminMap || !Number.isFinite(Number(lat)) || !Number.isFinite(Number(lng))) {
      return;
    }

    const point = [Number(lat), Number(lng)];
    updateMapInputs(point[0], point[1]);

    if (mapMarker) {
      mapMarker.setLatLng(point);
    } else {
      mapMarker = L.marker(point, { draggable: true }).addTo(adminMap);

      mapMarker.on("dragend", () => {
        const position = mapMarker.getLatLng();
        updateMapInputs(position.lat, position.lng);
      });
    }

    adminMap.setView(point, Math.max(adminMap.getZoom(), 15));
  }

  function clearMapPoint() {
    $("latitude").value = "";
    $("longitude").value = "";

    if (adminMap && mapMarker) {
      adminMap.removeLayer(mapMarker);
      mapMarker = null;
    }
  }

  function initAdminMap() {
    const mapElement = $("adminMap");
    if (!mapElement) return;

    if (!window.L) {
      message("formMessage", "Не удалось загрузить карту. Проверьте подключение к интернету и подключение Leaflet в admin.html.", true);
      return;
    }

    if (!adminMap) {
      adminMap = L.map(mapElement).setView([51.1694, 71.4491], 11);

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
      }).addTo(adminMap);

      adminMap.on("click", event => {
        setMapPoint(event.latlng.lat, event.latlng.lng);
      });
    }

    requestAnimationFrame(() => {
      if (adminMap) adminMap.invalidateSize();
    });
  }

  function showLogin() {
    $("loginPanel").classList.remove("hidden");
    $("dashboard").classList.add("hidden");
  }

  function showDashboard() {
    $("loginPanel").classList.add("hidden");
    $("dashboard").classList.remove("hidden");
    initAdminMap();
    loadList();
  }

  async function isAdmin(user) {
    const { data, error } = await client
      .from("admin_users")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();

    return !error && !!data;
  }

  async function checkSession() {
    if (!ready) {
      message(
        "loginMessage",
        "Сначала заполните Project URL и Publishable key в config.js.",
        true
      );
      return;
    }

    const { data, error } = await client.auth.getSession();

    if (error) {
      showLogin();
      return;
    }

    if (data.session && await isAdmin(data.session.user)) {
      showDashboard();
    } else {
      showLogin();
    }
  }

  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault();

    if (!client) return;

    const { data, error } = await client.auth.signInWithPassword({
      email: $("email").value.trim(),
      password: $("password").value
    });

    if (error) {
      message("loginMessage", error.message, true);
      return;
    }

    if (!(await isAdmin(data.user))) {
      await client.auth.signOut();

      message(
        "loginMessage",
        "У этой учётной записи нет прав администратора. Проверьте запись в admin_users.",
        true
      );

      return;
    }

    showDashboard();
  });

  $("logoutButton").addEventListener("click", async () => {
    if (!client) return;

    await client.auth.signOut();
    showLogin();
  });

  $("forgotPasswordButton").addEventListener("click", async () => {
    if (!client) return;

    const email = $("email").value.trim();

    if (!email) {
      message(
        "loginMessage",
        "Сначала введите свою электронную почту.",
        true
      );

      $("email").focus();
      return;
    }

    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo:
        window.location.origin +
        window.location.pathname.replace(/admin\.html$/, "") +
        "reset-password.html"
    });

    if (error) {
      message("loginMessage", error.message, true);
    } else {
      message(
        "loginMessage",
        "Письмо для восстановления пароля отправлено. Проверьте почту."
      );
    }
  });

  // Отображение фотографий
  function renderPhotos() {
    const preview = $("photoPreview");

    if (!preview) return;

    preview.innerHTML = "";

    if (!currentPhotos.length) {
      const empty = document.createElement("p");
      empty.className = "photo-empty";
      empty.textContent = "Фотографии пока не добавлены.";
      preview.appendChild(empty);
      return;
    }

    currentPhotos.forEach((url, index) => {
      const item = document.createElement("div");

      item.className = "photo-preview-item";

      if (index === 0) {
        item.classList.add("is-main");
      }

      const img = document.createElement("img");
      img.src = url;
      img.alt = "Фотография " + (index + 1);
      img.loading = "lazy";

      const label = document.createElement("label");
      label.className = "photo-main-label";

      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "mainPhoto";
      radio.value = String(index);
      radio.checked = index === 0;

      radio.addEventListener("change", () => {
        const selected = currentPhotos[index];

        currentPhotos = [
          selected,
          ...currentPhotos.filter((photo, i) => i !== index)
        ];

        renderPhotos();
      });

      label.appendChild(radio);
      label.appendChild(document.createTextNode(" Главное фото"));

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "photo-delete";
      deleteButton.textContent = "Удалить фото";

      deleteButton.addEventListener("click", () => {
        currentPhotos.splice(index, 1);
        renderPhotos();
      });

      item.appendChild(img);
      item.appendChild(label);
      item.appendChild(deleteButton);

      preview.appendChild(item);
    });
  }

  // Очистка формы
  function resetForm() {
    $("propertyForm").reset();
    $("propertyId").value = "";

    currentPhotos = [];
    currentVideo = "";
    clearMapPoint();

    renderPhotos();
    renderVideo();

    $("formTitle").textContent = "Добавить помещение";
    $("formMessage").textContent = "";
  }

  $("resetForm").addEventListener("click", resetForm);

  // Загрузка списка объявлений и статистики просмотров
  async function loadList() {
    const { data, error } = await client
      .from("properties")
      .select("*")
      .order("created_at", { ascending: false });

    const list = $("adminList");

    if (error) {
      list.textContent = error.message;
      return;
    }

    // Загружаем статистику просмотров
    const { data: viewCounts, error: viewsError } = await client
      .from("property_view_counts")
      .select("property_id, views");

    if (viewsError) {
      console.error("Ошибка загрузки просмотров:", viewsError);
    }

    const countsByProperty = new Map(
      (viewCounts || []).map(row => [
        row.property_id,
        Number(row.views || 0)
      ])
    );

    list.innerHTML = "";

    if (!data || !data.length) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "Пока нет помещений.";
      list.appendChild(empty);
      return;
    }

    data.forEach(p => {
      const item = document.createElement("div");
      item.className = "admin-item";

      const info = document.createElement("div");

      const title = document.createElement("b");
      title.textContent = p.title || "";

      const details = document.createElement("small");
      details.textContent =
        (p.area || "—") + " м² · " +
        (p.status || "") + " · Просмотров: " +
        (countsByProperty.get(p.id) || 0);

      info.appendChild(title);
      info.appendChild(details);

      const actions = document.createElement("div");
      actions.className = "admin-actions";

      const editButton = document.createElement("button");
      editButton.type = "button";
      editButton.textContent = "Изменить";

      editButton.addEventListener("click", () => {
        edit(p);
      });

      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.textContent = "Удалить";
      deleteButton.className = "delete";

      deleteButton.addEventListener("click", () => {
        remove(p.id);
      });

      actions.appendChild(editButton);
      actions.appendChild(deleteButton);

      item.appendChild(info);
      item.appendChild(actions);

      list.appendChild(item);
    });
  }

  // Редактирование помещения
  function edit(p) {
    if (!p) return;

    $("propertyId").value = p.id;
    $("title").value = p.title || "";
    $("area").value = p.area || "";
    $("price").value = p.price || "";
    $("address").value = p.address || "";
    clearMapPoint();

    if (p.latitude != null && p.longitude != null) {
      setMapPoint(p.latitude, p.longitude);
    }

    $("status").value = p.status || "Свободно";
    $("description").value = p.description || "";

    const media = Array.isArray(p.photos) ? [...p.photos] : [];

    currentPhotos = media.filter(url => !isVideoUrl(url));
    currentVideo = media.find(url => isVideoUrl(url)) || "";

    $("videoUrl").value = currentVideo;

    $("formTitle").textContent = "Изменить помещение";

    renderPhotos();
    renderVideo();

    window.scrollTo({
      top: 0,
      behavior: "smooth"
    });
  }

  // Загрузка фотографий в Supabase Storage
  async function uploadPhotos(files) {
    const urls = [];

    for (const file of files) {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");

      const path =
        Date.now() +
        "-" +
        Math.random().toString(36).slice(2) +
        "-" +
        safe;

      const { error } = await client.storage
        .from("property-photos")
        .upload(path, file, { upsert: false });

      if (error) throw error;

      const { data } = client.storage
        .from("property-photos")
        .getPublicUrl(path);

      urls.push(data.publicUrl);
    }

    return urls;
  }

  // Загрузка видео в Supabase Storage
  async function uploadVideo(file) {
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");

    const path =
      Date.now() +
      "-" +
      Math.random().toString(36).slice(2) +
      "-" +
      safe;

    const { error } = await client.storage
      .from("property-photos")
      .upload(path, file, {
        upsert: false,
        contentType: file.type || "video/mp4"
      });

    if (error) throw error;

    const { data } = client.storage
      .from("property-photos")
      .getPublicUrl(path);

    return data.publicUrl;
  }

  // Выбор и загрузка новых фотографий
  $("photos").addEventListener("change", async () => {
    try {
      const files = Array.from($("photos").files);

      if (!files.length) return;

      message("formMessage", "Загружаем фотографии…");

      const uploaded = await uploadPhotos(files);

      currentPhotos.push(...uploaded);

      renderPhotos();

      $("photos").value = "";

      message(
        "formMessage",
        "Фотографии загружены. Выберите главное фото и сохраните помещение."
      );

    } catch (err) {
      message(
        "formMessage",
        err.message || "Не удалось загрузить фотографии.",
        true
      );
    }
  });

  // Загрузка нового видео
  $("videoFile").addEventListener("change", async () => {
    try {
      const file = $("videoFile").files[0];

      if (!file) return;

      if (file.type !== "video/mp4" && !file.name.toLowerCase().endsWith(".mp4")) {
        throw new Error("Пожалуйста, выберите видео в формате MP4.");
      }

      message("formMessage", "Загружаем видео. Пожалуйста, подождите…");

      const url = await uploadVideo(file);

      currentVideo = url;
      $("videoUrl").value = url;

      renderVideo();

      $("videoFile").value = "";

      message(
        "formMessage",
        "Видео загружено. Теперь его можно использовать в других объявлениях по этой ссылке."
      );

    } catch (err) {
      $("videoFile").value = "";

      message(
        "formMessage",
        err.message || "Не удалось загрузить видео.",
        true
      );
    }
  });

  // Использование ссылки на ранее загруженное видео
  $("videoUrl").addEventListener("input", () => {
    currentVideo = $("videoUrl").value.trim();
    renderVideo();
  });

  // Сохранение помещения
  $("propertyForm").addEventListener("submit", async e => {
    e.preventDefault();

    if (!client) return;

    try {
      currentVideo = $("videoUrl").value.trim();

      if (currentVideo && !isVideoUrl(currentVideo)) {
        throw new Error("Проверьте ссылку на видео. Она должна вести на MP4, WEBM, MOV или M4V.");
      }

      message("formMessage", "Сохраняем…");

      const payload = {
        title: $("title").value.trim(),

        area: $("area").value
          ? Number($("area").value)
          : null,

        price: $("price").value
          ? Number($("price").value)
          : null,

        address: $("address").value.trim(),
        latitude: $("latitude").value
          ? Number($("latitude").value)
          : null,
        longitude: $("longitude").value
          ? Number($("longitude").value)
          : null,
        status: $("status").value,
        description: $("description").value.trim(),

        photos: [
          ...currentPhotos,
          ...(currentVideo ? [currentVideo] : [])
        ],

        updated_at: new Date().toISOString()
      };

      const id = $("propertyId").value;

      const result = id
        ? await client
            .from("properties")
            .update(payload)
            .eq("id", id)
        : await client
            .from("properties")
            .insert(payload);

      if (result.error) {
        throw result.error;
      }

      resetForm();

      message("formMessage", "Помещение сохранено.");

      await loadList();

    } catch (err) {
      message(
        "formMessage",
        err.message || "Не удалось сохранить.",
        true
      );
    }
  });

  // Удаление помещения
  async function remove(id) {
    if (!confirm("Удалить это помещение?")) return;

    const { error } = await client
      .from("properties")
      .delete()
      .eq("id", id);

    if (error) {
      alert(error.message);
      return;
    }

    await loadList();
  }

  renderPhotos();
  renderVideo();
  checkSession();

})();
