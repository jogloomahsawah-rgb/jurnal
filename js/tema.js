/* Tema jurnal: Hitam Putih, Ceria, Warna, Angin, Lapang. Pilihannya satu data di toko: settings/tema {aktif}, diubah dari admin.
   default = Hitam Putih: css/style.css + css/tema-hitamputih.css. ceria = css/style.css apa adanya. Tidak terbaca atau kosong = default. Tema lain menumpuk css/tema.css dan css/tema-<nama>.css. */
(function () {
  var D = document, H = D.documentElement, V = "2", ALL = ["default", "ceria", "warna", "angin", "lapang"];
  var FONT = {
    warna: "Onest:wght@400;500;600;700&family=Big+Shoulders+Display:wght@800;900",
    angin: "Ysabeau:ital,wght@0,300;0,400;0,500;0,600;0,700;1,300",
    lapang: "Inter+Tight:wght@400;500;600;700"
  };
  var valid = function (t) { return ALL.indexOf(t) >= 0 ? t : "default"; };
  var get = function (s, k) { try { return window[s].getItem(k); } catch (e) { return null; } };
  var set = function (s, k, v) { try { v === null ? window[s].removeItem(k) : window[s].setItem(k, v); } catch (e) {} };

  /* ?tema=warna dari tombol "Lihat dulu" di admin: berlaku di tab itu saja. ?tema=tutup menutupnya. */
  var url = new URL(location.href), ask = url.searchParams.get("tema");
  if (ask) {
    set("sessionStorage", "temaContoh", ask === "tutup" ? null : valid(ask));
    url.searchParams.delete("tema");
    history.replaceState(history.state, "", url.pathname + url.search + url.hash);
  }
  var sample = get("sessionStorage", "temaContoh"), saved = get("localStorage", "tema"), now = valid(sample || saved);

  function use(t, done) {
    H.dataset.tema = t;
    if (t === "ceria") return done && done();
    if (t === "default") return D.write('<link rel="stylesheet" href="/css/tema-hitamputih.css?v=' + V + '">');   // hanya terjadi saat halaman dimuat: tidak pernah jadi tujuan pergantian (lihat bawah)
    var left = 2, hrefs = ["https://fonts.googleapis.com/css2?display=swap&family=" + FONT[t], "/css/tema.css?v=" + V, "/css/tema-" + t + ".css?v=" + V];
    hrefs.forEach(function (h, i) {
      var l = D.createElement("link"); l.rel = "stylesheet"; l.href = h;
      if (i && done) l.onload = l.onerror = function () { if (!--left) done(); };
      if (D.readyState === "loading" && !done) D.write(l.outerHTML); else D.head.appendChild(l);   // ditulis langsung supaya tidak sempat terlihat tampilan lama
    });
  }
  use(now);

  addEventListener("scroll", function () { H.classList.toggle("ringkas", scrollY > 40); }, { passive: true });

  if (sample) {
    if (now !== "default") addEventListener("DOMContentLoaded", function () {
      var b = D.createElement("div"); b.className = "tema-contoh";
      b.innerHTML = "<span>Contoh tema " + now[0].toUpperCase() + now.slice(1) + ", belum dipakai</span><button type=\"button\">Tutup</button>";
      b.lastChild.onclick = function () { var u = new URL(location.href); u.searchParams.set("tema", "tutup"); location.href = u; };
      D.body.appendChild(b);
    });
    return;
  }

  /* Kunjungan pertama menunggu jawaban paling lama 0,8 detik. Sesudah itu tema tersimpan, dan perubahan dari admin terlihat di halaman berikutnya. */
  var first = !saved, show = function () { H.classList.remove("tema-tunggu"); };
  if (first) { H.classList.add("tema-tunggu"); D.write("<style>html.tema-tunggu body{visibility:hidden}</style>"); setTimeout(function () { first = false; show(); }, 800); }
  fetch("https://firestore.googleapis.com/v1/projects/fvcktherules-store/databases/(default)/documents/settings/tema?key=AIzaSyCVL_C4opQiKC6fNG_Rw4l-519rQZICH58")
    .then(function (r) { if (r.status === 404) return {}; if (!r.ok) throw 0; return r.json(); })
    .then(function (d) {
      var t = valid(d.fields && d.fields.aktif && d.fields.aktif.stringValue);
      set("localStorage", "tema", t);
      if (first && t !== now) { var hp = D.querySelector('link[href*="tema-hitamputih"]'); if (hp) hp.remove(); use(t, show); } else show();
    }).catch(show);
})();
