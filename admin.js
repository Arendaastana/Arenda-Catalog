(() => {
  const cfg = window.AVALON_CONFIG || {};
  const ready = cfg.SUPABASE_URL?.startsWith("https://") && cfg.SUPABASE_PUBLISHABLE_KEY && !cfg.SUPABASE_URL.includes("ВСТАВЬТЕ");
  const $ = id => document.getElementById(id);
  const client = ready ? window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_PUBLISHABLE_KEY) : null;
  let currentPhotos = [];
  const esc = s => String(s ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const message = (id,txt,error=false) => { $(id).textContent=txt; $(id).className="message "+(error?"error":"success"); };
  function showLogin() { $("loginPanel").classList.remove("hidden"); $("dashboard").classList.add("hidden"); }
  function showDashboard() { $("loginPanel").classList.add("hidden"); $("dashboard").classList.remove("hidden"); loadList(); }
  async function isAdmin(user) {
    const {data,error}=await client.from("admin_users").select("user_id").eq("user_id",user.id).maybeSingle();
    return !error && !!data;
  }
  async function checkSession() {
    if (!ready) { message("loginMessage","Сначала заполните Project URL и Publishable key в config.js.",true); return; }
    const {data}=await client.auth.getSession();
    if (data.session && await isAdmin(data.session.user)) showDashboard(); else showLogin();
  }
  $("loginForm").addEventListener("submit",async e=>{
    e.preventDefault();
    const {data,error}=await client.auth.signInWithPassword({email:$("email").value,password:$("password").value});
    if(error){message("loginMessage",error.message,true);return;}
    if(!(await isAdmin(data.user))){await client.auth.signOut();message("loginMessage","У этой учётной записи нет прав администратора. Проверьте запись в admin_users.",true);return;}
    showDashboard();
  });
  $("logoutButton").addEventListener("click",async()=>{await client.auth.signOut();showLogin();});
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

    if (error) {
      message("loginMessage", error.message, true);
    } else {
      message("loginMessage", "Письмо для восстановления пароля отправлено. Проверьте почту.");
    }
  });
  $("resetForm").addEventListener("click",resetForm);
  function resetForm() {
    $("propertyForm").reset(); $("propertyId").value=""; currentPhotos=[]; $("formTitle").textContent="Добавить помещение"; $("formMessage").textContent="";
  }
  async function loadList() {
    const {data,error}=await client.from("properties").select("*").order("created_at",{ascending:false});
    if(error){$("adminList").textContent=error.message;return;}
    $("adminList").innerHTML=(data||[]).length ? data.map(p=>`<div class="admin-item"><div><b>${esc(p.title)}</b><small>${esc(p.area||"—")} м² · ${esc(p.status||"")}</small></div><div class="admin-actions"><button data-edit="${p.id}">Изменить</button><button data-delete="${p.id}" class="delete">Удалить</button></div></div>`).join("") : '<p class="muted">Пока нет помещений.</p>';
    $("adminList").querySelectorAll("[data-edit]").forEach(b=>b.addEventListener("click",()=>edit(data.find(p=>p.id===b.dataset.edit))));
    $("adminList").querySelectorAll("[data-delete]").forEach(b=>b.addEventListener("click",()=>remove(b.dataset.delete)));
  }
  function edit(p) {
    $("propertyId").value=p.id; $("title").value=p.title||""; $("area").value=p.area||""; $("price").value=p.price||"";
    $("address").value=p.address||""; $("status").value=p.status||"Свободно"; $("description").value=p.description||"";
    currentPhotos=p.photos||[]; $("formTitle").textContent="Изменить помещение"; window.scrollTo({top:0,behavior:"smooth"});
  }
  async function uploadPhotos(files) {
    const urls=[];
    for(const file of files) {
      const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,"_");
      const path=`${crypto.randomUUID()}-${safe}`;
      const {error}=await client.storage.from("property-photos").upload(path,file,{upsert:false});
      if(error) throw error;
      const {data}=client.storage.from("property-photos").getPublicUrl(path);
      urls.push(data.publicUrl);
    }
    return urls;
  }
  $("propertyForm").addEventListener("submit",async e=>{
    e.preventDefault();
    try {
      message("formMessage","Сохраняем…");
      const files=[...$("photos").files];
      const uploaded=files.length ? await uploadPhotos(files) : [];
      const photos=[...currentPhotos,...uploaded];
      const payload={title:$("title").value.trim(),area:$("area").value?Number($("area").value):null,price:$("price").value?Number($("price").value):null,address:$("address").value.trim(),status:$("status").value,description:$("description").value.trim(),photos,updated_at:new Date().toISOString()};
      const id=$("propertyId").value;
      const result=id ? await client.from("properties").update(payload).eq("id",id) : await client.from("properties").insert(payload);
      if(result.error) throw result.error;
      resetForm(); message("formMessage","Помещение сохранено."); await loadList();
    } catch(err) { message("formMessage",err.message||"Не удалось сохранить.",true); }
  });
  async function remove(id) {
    if(!confirm("Удалить это помещение?")) return;
    const {error}=await client.from("properties").delete().eq("id",id);
    if(error){alert(error.message);return;} loadList();
  }
  checkSession();
})();
