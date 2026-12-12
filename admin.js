```javascript
(() => {
  const cfg = window.AVALON_CONFIG || {};
  const ready = cfg.SUPABASE_URL?.startsWith("https://") && cfg.SUPABASE_PUBLISHABLE_KEY && !cfg.SUPABASE_URL.includes("ВСТАВЬТЕ");
  const $ = id => document.getElementById(id);
  const client = ready ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_PUBLISHABLE_KEY) : null;

  let currentPhotos = [];

  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[c]));

  const message = (id, txt, error = false) => {
    $(id).textContent = txt;
    $(id).className = "message " + (error ? "error" : "success");
  };

  function showLogin() {
    $("loginPanel").classList.remove("hidden");
    $("dashboard").classList.add("hidden");
  }

  function showDashboard() {
    $("loginPanel").classList.add("hidden");
    $("dashboard").classList.remove("hidden");
    loadList();
  }

  async function isAdmin(user) {
    const { data, error } = await client.from("admin_users")
      .select("user_id").eq("user_id", user.id).maybeSingle();
    return !error && !!data;
  }

  async function checkSession() {
    if (!ready) {
      message("loginMessage", "Сначала заполните Project URL и Publishable key в config.js.", true);
      return;
    }
    const { data } = await client.auth.getSession();
    if (data.session && await isAdmin(data.session.user)) showDashboard();
    else showLogin();
  }

  $("loginForm").addEventListener("submit", async e => {
    e.preventDefault();
    const { data, error } = await client.auth.signInWithPassword({
      email: $("email").value,
      password: $("password").value
    });
    if (error) {
      message("loginMessage", error.message, true);
      return;
    }
    if (!(await isAdmin(data.user))) {
      await client.auth.signOut();
      message("loginMessage", "У этой учётной записи нет прав администратора. Проверьте запись в admin_users.", true);
      return;
    }
    showDashboard();
  });

  $("logoutButton").addEventListener("click", async () => {
    await client.auth.signOut();
    showLogin();
  });

  $("forgotPasswordButton").addEventListener("click", async () => {
    const email = $("email").value.trim();
    if (!email) {
      message("loginMessage", "Сначала введите свою электронную почту.", true);
      $("email").focus();
      return;
    }
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname.replace(/admin\.html$/, "") + "reset-password.html"
    });
    if (error) message("loginMessage", error.message, true);
    else message("loginMessage", "Письмо для восстановления пароля отправлено. Проверьте почту.");
  });

  function renderPhotos() {
    const preview = $("photoPreview");

    if (!currentPhotos.length) {
      preview.innerHTML = '<p class="photo-empty">Фотографии пока не добавлены.</p>';
      return;
    }

    preview.innerHTML = currentPhotos.map((url, index) => `
      <div class="photo-preview-item ${index === 0 ? "is-main" : ""}">
        <img src="${esc(url)}" alt="Фотография ${index + 1}">
        <label class="photo-main-label">
          <input type="radio" name="mainPhoto" value="${index}" ${index === 0 ? "checked" : ""}>
          Главное фото
        </label>
        <button type="button" class="photo-delete" data-photo-delete="${index}">
          Удалить фото
        </button>
      </div>
    `).join("");

    preview.querySelectorAll('input[name="mainPhoto"]').forEach(radio => {
      radio.addEventListener("change", () => {
        const index = Number(radio.value);
        const selected = currentPhotos[index];
        currentPhotos = [selected, ...currentPhotos.filter((_, i) => i !== index)];
        renderPhotos();
      });
    });

    preview.querySelectorAll("[data-photo-delete]").forEach(button => {
      button.addEventListener("click", () => {
        const index = Number(button.dataset.photoDelete);
        currentPhotos.splice(index, 1);
        renderPhotos();
      });
    });
  }

  function resetForm() {
    $("propertyForm").reset();
    $("propertyId").value = "";
    currentPhotos = [];
    renderPhotos();
    $("formTitle").textContent = "Добавить помещение";
    $("formMessage").textContent = "";
  }

  $("resetForm").addEventListener("click", resetForm);

  async function loadList() {
    const { data, error } = await client.from("properties")
      .select("*").order("created_at", { ascending: false });

    if (error) {
      $("adminList").textContent = error.message;
      return;
    }

    $("adminList").innerHTML = (data || []).length
      ? data.map(p => `
        <div class="admin-item">
          <div>
            <b>${esc(p.title)}</b>
            <small>${esc(p.area || "—")} м² · ${esc(p.status || "")}</small>
          </div>
          <div class="admin-actions">
            <button data-edit="${esc(p.id)}">Изменить</button>
            <button data-delete="${esc(p.id)}" class="delete">Удалить</button>
          </div>
        </div>
      `).join("")
      : '<p class="muted">Пока нет помещений.</p>';

    $("adminList").querySelectorAll("[data-edit]").forEach(button => {
      button.addEventListener("click", () => edit(data.find(p => p.id === button.dataset.edit)));
    });

    $("adminList").querySelectorAll("[data-delete]").forEach(button => {
      button.addEventListener("click", () => remove(button.dataset.delete));
    });
  }

  function edit(p) {
    if (!p) return;

    $("propertyId").value = p.id;
    $("title").value = p.title || "";
    $("area").value = p.area || "";
    $("price").value = p.price || "";
    $("address").value = p.address || "";
    $("status").value = p.status || "Свободно";
    $("description").value = p.description || "";

    currentPhotos = [...(p.photos || [])];
    $("formTitle").textContent = "Изменить помещение";
    renderPhotos();

    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function uploadPhotos(files) {
    const urls = [];

    for (const file of files) {
      const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      const path = `${crypto.randomUUID()}-${safe}`;

      const { error } = await client.storage.from("property-photos")
        .upload(path, file, { upsert: false });

      if (error) throw error;

      const { data } = client.storage.from("property-photos").getPublicUrl(path);
      urls.push(data.publicUrl);
    }

    return urls;
  }

  $("photos").addEventListener("change", async () => {
    try {
      const files = [...$("photos").files];
      if (!files.length) return;

      message("formMessage", "Загружаем фотографии…");
      const uploaded = await uploadPhotos(files);
      currentPhotos.push(...uploaded);
      renderPhotos();
      $("photos").value = "";
      message("formMessage", "Фотографии загружены. Выберите главное фото и сохраните помещение.");
    } catch (err) {
      message("formMessage", err.message || "Не удалось загрузить фотографии.", true);
    }
  });

  $("propertyForm").addEventListener("submit", async e => {
    e.preventDefault();

    try {
      message("formMessage", "Сохраняем…");

      const payload = {
        title: $("title").value.trim(),
        area: $("area").value ? Number($("area").value) : null,
        price: $("price").value ? Number($("price").value) : null,
        address: $("address").value.trim(),
        status: $("status").value,
        description: $("description").value.trim(),
        photos: currentPhotos,
        updated_at: new Date().toISOString()
      };

      const id = $("propertyId").value;
      const result = id
        ? await client.from("properties").update(payload).eq("id", id)
        : await client.from("properties").insert(payload);

      if (result.error) throw result.error;

      resetForm();
      message("formMessage", "Помещение сохранено.");
      await loadList();

    } catch (err) {
      message("formMessage", err.message || "Не удалось сохранить.", true);
    }
  });

  async function remove(id) {
    if (!confirm("Удалить это помещение?")) return;

    const { error } = await client.from("properties").delete().eq("id", id);
    if (error) {
      alert(error.message);
      return;
    }
    loadList();
  }

  renderPhotos();
  checkSession();
})();
```
