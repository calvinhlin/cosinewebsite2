// Cosine (cosinecorp.tech): shared page behavior

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- Mobile menu ----------
const toggle = document.getElementById("navToggle");
const links = document.getElementById("navLinks");
if (toggle && links) {
  toggle.addEventListener("click", () => {
    const open = links.classList.toggle("open");
    toggle.classList.toggle("open", open);
    toggle.setAttribute("aria-expanded", String(open));
  });
  links.addEventListener("click", (e) => {
    if (e.target.tagName === "A") {
      links.classList.remove("open");
      toggle.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
    }
  });
}

// ---------- Scroll-reveal ----------
const revealObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) {
        entry.target.classList.add("visible");
        revealObserver.unobserve(entry.target);
      }
    }
  },
  { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
);
document.querySelectorAll(".reveal").forEach((el) => revealObserver.observe(el));

// ---------- Hero wave: a cosine drawn left to right, molecules appearing as it passes ----------
const heroWave = document.getElementById("heroWave");
const waveLine = document.getElementById("waveLine");
if (heroWave && waveLine) {
  const MID = 128;       // vertical centre of the wave (viewBox units)
  const AMP = 52;        // amplitude
  const LAMBDA = 360;    // wavelength
  const CREST = 90;      // x of a crest; molecules sit at 90, 630 and 1170
  // The viewBox is 1440 wide, but the line runs far past both edges so it
  // still spans the screen when the drawing is scaled down on short windows.
  const X_MIN = -1260;
  const X_MAX = 2700;

  let d = "";
  for (let x = X_MIN; x <= X_MAX; x += 6) {
    const y = MID - AMP * Math.cos((2 * Math.PI * (x - CREST)) / LAMBDA);
    d += (x === X_MIN ? "M" : "L") + x + " " + y.toFixed(1);
  }
  waveLine.setAttribute("d", d);
  const glow = document.getElementById("waveGlow");
  if (glow) glow.setAttribute("d", d);

  // Time each molecule to appear as the reveal edge sweeps past it.
  // The reveal uses cubic-bezier(0.45, 0, 0.25, 1) over 3.2s after a 0.3s delay.
  const REVEAL_DELAY = 0.3;
  const REVEAL_DUR = 3.2;
  const bez = (s, a, b) => 3 * (1 - s) * (1 - s) * s * a + 3 * (1 - s) * s * s * b + s * s * s;
  const timeAt = (progress) => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (bez(mid, 0, 1) < progress) lo = mid;
      else hi = mid;
    }
    return bez((lo + hi) / 2, 0.45, 0.25);
  };
  const molecules = heroWave.querySelectorAll(".molecule");
  const setDelays = () => {
    const stage = heroWave.getBoundingClientRect();
    if (!stage.width) return;
    molecules.forEach((el) => {
      const r = el.getBoundingClientRect();
      const frac = Math.min(Math.max((r.left + r.width / 2 - stage.left) / stage.width, 0), 1);
      el.style.setProperty("--d", (REVEAL_DELAY + REVEAL_DUR * timeAt(frac)).toFixed(2) + "s");
    });
  };
  setDelays();
  window.addEventListener("resize", setDelays);

  // Replay the whole thing each time the wave scrolls back into view
  if (!reduceMotion) {
    const waveObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          heroWave.classList.toggle("animate", entry.isIntersecting);
        }
      },
      { threshold: 0.15 }
    );
    waveObserver.observe(heroWave);
  }
}

// ---------- Count-up numbers ----------
const counters = document.querySelectorAll("[data-count]");
if (counters.length && !reduceMotion) {
  const runCount = (el) => {
    const to = Number(el.dataset.count);
    const start = performance.now();
    const dur = 1400;
    const tick = (now) => {
      const p = Math.min((now - start) / dur, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.round(to * eased).toLocaleString("en-US");
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  const countObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          runCount(entry.target);
          countObserver.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.6 }
  );
  counters.forEach((el) => {
    el.textContent = "0";
    countObserver.observe(el);
  });
}

// ---------- News carousel: auto-advance slowly, with clickable dots ----------
const newsTrack = document.getElementById("newsTrack");
if (newsTrack) {
  const count = newsTrack.children.length;
  const dots = Array.from(document.querySelectorAll(".news-dot"));
  let idx = 0;
  let timer;
  const show = (i) => {
    idx = (i + count) % count;
    newsTrack.style.transform = "translateX(-" + idx * 100 + "%)";
    dots.forEach((dot, k) => dot.classList.toggle("is-active", k === idx));
  };
  const start = () => {
    if (reduceMotion) return;
    clearInterval(timer);
    timer = setInterval(() => show(idx + 1), 8000);
  };
  dots.forEach((dot, k) =>
    dot.addEventListener("click", () => {
      show(k);
      start();
    })
  );
  start();
}

// ---------- Contact form: submit inline via FormSubmit AJAX ----------
const contactForm = document.getElementById("contactForm");
if (contactForm) {
  const status = document.getElementById("formStatus");
  const submitBtn = contactForm.querySelector(".form-submit");
  contactForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (contactForm.querySelector('[name="_honey"]').value) return; // bot
    submitBtn.disabled = true;
    status.className = "form-status";
    status.textContent = "Sending…";
    try {
      const res = await fetch("https://formsubmit.co/ajax/calvin@cosine-energy.com", {
        method: "POST",
        headers: { Accept: "application/json" },
        body: new FormData(contactForm),
      });
      if (!res.ok) throw new Error("Request failed");
      contactForm.classList.add("sent");
      status.className = "form-status ok big";
      status.textContent = "Thanks! Your message is on its way. We'll be in touch soon.";
    } catch (err) {
      submitBtn.disabled = false;
      status.className = "form-status err";
      status.textContent =
        "Something went wrong. Please email us directly at calvin@cosine-energy.com.";
    }
  });
}

// ---------- Re-anchor after all assets load ----------
// late-loading images and fonts shift layout, which strands a direct
// #hash visit at the wrong scroll position
window.addEventListener("load", () => {
  if (location.hash) {
    const target = document.querySelector(location.hash);
    if (target) target.scrollIntoView({ behavior: "auto" });
  }
});

// ---------- Footer year ----------
const year = document.getElementById("year");
if (year) year.textContent = new Date().getFullYear();
