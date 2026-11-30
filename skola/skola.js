// Učení na přijímačky: checks exercises on the page (the right answers come with the page; nothing
// is sent anywhere), shows and copies the note for Vimmi, and switches light/dark.
(() => {
  // ---- theme ----
  const root = document.documentElement;
  document.querySelector("[data-theme-toggle]")?.addEventListener("click", () => {
    const next = root.dataset.theme === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("vimmi-theme", next); } catch (e) {}
  });

  // ---- exercises ----
  const practice = document.querySelector("[data-practice]");
  if (practice) {
    const exercises = [...practice.querySelectorAll(".ex")];
    const scoreEl = practice.querySelector("[data-score]");
    const result = new Map(); // exercise -> true/false
    const dots = [...practice.querySelectorAll("[data-dot]")];
    const prevBtn = practice.querySelector("[data-prev]");
    const nextBtn = practice.querySelector("[data-next]");
    const endEl = practice.querySelector("[data-end]");
    let current = 0;
    // One task at a time; the dots show which are done and how.
    const show = (i) => {
      current = Math.max(0, Math.min(exercises.length - 1, i));
      exercises.forEach((ex, k) => (ex.hidden = k !== current));
      dots.forEach((d, k) => {
        d.classList.toggle("is-current", k === current);
        d.setAttribute("aria-current", k === current ? "step" : "false");
      });
      if (prevBtn) prevBtn.disabled = current === 0;
      if (nextBtn) nextBtn.textContent = current === exercises.length - 1 ? "Na začátek" : "Další →";
    };
    dots.forEach((d, k) => d.addEventListener("click", () => show(k)));
    prevBtn?.addEventListener("click", () => show(current - 1));
    nextBtn?.addEventListener("click", () => show(current === exercises.length - 1 ? 0 : current + 1));
    const updateScore = () => {
      const done = result.size;
      const right = [...result.values()].filter(Boolean).length;
      scoreEl.textContent = done < exercises.length ? `${done} z ${exercises.length} hotovo · ${right} správně` : `Hotovo: ${right} z ${exercises.length} správně`;
      scoreEl.classList.toggle("is-done", done === exercises.length);
      if (endEl) {
        const wrong = exercises.map((ex, k) => (result.get(ex) === false ? k + 1 : null)).filter(Boolean);
        endEl.hidden = done < exercises.length;
        endEl.innerHTML =
          wrong.length === 0
            ? "<b>Všechno správně.</b> Ulož si zápis do Vimmi a pokračuj dalším tématem."
            : `<b>${right} z ${exercises.length} správně.</b> Podívej se znovu na úlohy ${wrong.join(", ")} a jejich vysvětlení, pak zkus kolo znovu.`;
      }
    };
    const reveal = (ex, ok) => {
      result.set(ex, ok);
      const dot = dots[exercises.indexOf(ex)];
      dot?.classList.add(ok ? "is-ok" : "is-bad");
      const box = ex.querySelector(".ex__explain");
      box.dataset.verdict = ok ? "Správně." : "Tohle není ono.";
      box.classList.toggle("is-ok", ok);
      box.classList.toggle("is-bad", !ok);
      box.hidden = false;
      updateScore();
    };
    // Compares open answers loosely: case, spaces, decimal comma/point, a trailing period and "x =" don't matter.
    const norm = (s) =>
      s
        .toLowerCase()
        .normalize("NFC")
        .replace(/\s+/g, "")
        .replace(/^[a-z]=/, "")
        .replace(/\.$/, "")
        .replace(/(\d)\.(\d)/g, "$1,$2")
        .replace(/−/g, "-");

    for (const ex of exercises) {
      const kind = ex.dataset.kind;
      if (kind === "vyber") {
        ex.querySelectorAll(".opt").forEach((btn) =>
          btn.addEventListener("click", () => {
            const all = ex.querySelectorAll(".opt");
            all.forEach((b) => {
              b.disabled = true;
              if (b.dataset.ok === "1") b.classList.add("is-ok");
            });
            const ok = btn.dataset.ok === "1";
            if (!ok) btn.classList.add("is-bad");
            reveal(ex, ok);
          }),
        );
      } else if (kind === "ano-ne") {
        const rows = [...ex.querySelectorAll(".yn")];
        rows.forEach((row) =>
          row.querySelectorAll("button").forEach((btn) =>
            btn.addEventListener("click", () => {
              row.querySelectorAll("button").forEach((b) => b.classList.toggle("is-picked", b === btn));
              row.dataset.picked = btn.dataset.v;
              if (rows.every((r) => r.dataset.picked)) {
                let all = true;
                rows.forEach((r) => {
                  const ok = r.dataset.picked === r.dataset.ok;
                  all &&= ok;
                  r.classList.add(ok ? "is-ok" : "is-bad");
                  r.querySelectorAll("button").forEach((b) => {
                    b.disabled = true;
                    if (b.dataset.v === r.dataset.ok) b.classList.add("is-right");
                  });
                });
                reveal(ex, all);
              }
            }),
          ),
        );
      } else {
        const form = ex.querySelector("form");
        const input = form.querySelector("input");
        const answers = JSON.parse(ex.dataset.answers).map(norm);
        form.addEventListener("submit", (e) => {
          e.preventDefault();
          if (!input.value.trim() || input.disabled) return;
          const ok = answers.includes(norm(input.value));
          input.disabled = true;
          form.querySelector("button").disabled = true;
          input.classList.add(ok ? "is-ok" : "is-bad");
          if (!ok) ex.querySelector(".open__right").hidden = false;
          reveal(ex, ok);
        });
      }
    }
    practice.querySelector("[data-reset]")?.addEventListener("click", () => {
      result.clear();
      for (const ex of exercises) {
        ex.querySelectorAll("button, input").forEach((el) => {
          el.disabled = false;
          el.classList.remove("is-ok", "is-bad", "is-picked", "is-right");
        });
        ex.querySelectorAll(".yn").forEach((r) => {
          r.classList.remove("is-ok", "is-bad");
          delete r.dataset.picked;
        });
        ex.querySelectorAll("input").forEach((i) => (i.value = ""));
        ex.querySelectorAll(".ex__explain, .open__right").forEach((el) => (el.hidden = true));
      }
      dots.forEach((d) => d.classList.remove("is-ok", "is-bad"));
      updateScore();
      show(0);
    });
    show(0);
  }

  // ---- the note for Vimmi ----
  const showBtn = document.querySelector("[data-show-zapis]");
  const pre = document.querySelector("[data-zapis]");
  const copyBtn = document.querySelector("[data-copy]");
  const copied = document.querySelector("[data-copied]");
  if (showBtn && pre) {
    showBtn.addEventListener("click", () => {
      const open = pre.hidden;
      pre.hidden = !open;
      copyBtn.hidden = !open;
      showBtn.setAttribute("aria-expanded", String(open));
      showBtn.textContent = open ? "Skrýt zápis" : "Ukázat zápis do Vimmi";
    });
    copyBtn.addEventListener("click", async () => {
      const text = pre.textContent;
      let ok = false;
      try {
        await navigator.clipboard.writeText(text);
        ok = true;
      } catch (e) {
        // Older browsers: select the text and copy it the old way.
        const range = document.createRange();
        range.selectNodeContents(pre);
        const sel = getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
        try { ok = document.execCommand("copy"); } catch (e2) {}
        sel.removeAllRanges();
      }
      copied.textContent = ok ? "Zkopírováno. Vlož ho do Vimmi jako novou poznámku." : "Kopírování nešlo – označ text a zkopíruj ho ručně.";
      clearTimeout(copyBtn._t);
      copyBtn._t = setTimeout(() => (copied.textContent = ""), 4000);
    });
  }
})();
