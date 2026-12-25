(function () {
  "use strict";

  const VALID_LENSES = ["all", "power-platform", "m365-support", "sharepoint-admin"];

  const state = {
    profile: null,
    activeLens: "all",
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function getActiveSummary() {
    const p = state.profile;
    if (state.activeLens !== "all" && p.summary_by_lens[state.activeLens]) {
      return p.summary_by_lens[state.activeLens];
    }
    return p.summary_base;
  }

  function getActiveHeadline() {
    const map = {
      "power-platform": "Power Platform Developer · Power Apps, Power Automate & Dataverse",
      "m365-support": "Application Support Engineer (L2/L3) · Microsoft 365, Azure & ServiceNow",
      "sharepoint-admin": "SharePoint Online & Microsoft 365 Specialist · ShareGate & PowerShell",
    };
    return map[state.activeLens] || state.profile.identity.headline;
  }

  function renderHeaderAndHero() {
    const id = state.profile.identity;
    document.getElementById("hero-name").textContent = id.full_name;
    document.getElementById("hero-location").textContent = id.location;
    document.getElementById("hero-headline").textContent = getActiveHeadline();
    document.getElementById("hero-summary").textContent = getActiveSummary();

    document.getElementById("hero-email-btn").href = `mailto:${id.email}?subject=${encodeURIComponent(
      `Opportunity Inquiry — ${id.full_name}`
    )}`;
    document.getElementById("hero-linkedin-btn").href = id.linkedin;
    document.getElementById("hero-github-btn").href = id.github;

    const phoneLink = document.getElementById("hero-phone-link");
    phoneLink.href = `tel:${id.phone.replace(/[^+\d]/g, "")}`;
    phoneLink.textContent = id.phone;
    document.getElementById("footer-year").textContent = String(new Date().getFullYear());
  }

  function renderMetrics() {
    const grid = document.getElementById("metrics-grid");
    grid.innerHTML = "";
    (state.profile.metrics || []).forEach((m) => {
      const item = el("div", "metric-item");
      item.appendChild(el("div", "metric-value", m.value));
      item.appendChild(el("div", "metric-label", m.label));
      grid.appendChild(item);
    });
  }

  function renderExperience() {
    const list = document.getElementById("experience-list");
    list.innerHTML = "";

    state.profile.experience.forEach((exp) => {
      const card = el("article", "exp-card");
      const top = el("div", "exp-top");

      const left = el("div");
      left.appendChild(el("h3", "exp-role", exp.role));
      left.appendChild(el("div", "exp-company", exp.company));

      const right = el("div", "exp-meta");
      right.appendChild(el("div", "", exp.period));
      right.appendChild(el("div", "", exp.location));

      top.appendChild(left);
      top.appendChild(right);
      card.appendChild(top);

      const ul = el("ul", "exp-bullets");
      let bullets = exp.bullets.slice();

      if (state.activeLens !== "all") {
        bullets.sort((a, b) => {
          const aHit = (a.tags || []).includes(state.activeLens) ? 1 : 0;
          const bHit = (b.tags || []).includes(state.activeLens) ? 1 : 0;
          return bHit - aHit;
        });
      }

      bullets.forEach((b) => {
        const li = el("li", "", b.text);
        if (state.activeLens !== "all") {
          if ((b.tags || []).includes(state.activeLens)) {
            li.classList.add("is-highlighted");
          } else {
            li.classList.add("is-dimmed");
          }
        }
        ul.appendChild(li);
      });

      card.appendChild(ul);
      list.appendChild(card);
    });
  }

  function renderProjects() {
    const grid = document.getElementById("projects-grid");
    grid.innerHTML = "";

    let projects = state.profile.projects.slice();
    if (state.activeLens !== "all") {
      projects.sort((a, b) => {
        const aHit = (a.tags || []).includes(state.activeLens) ? 1 : 0;
        const bHit = (b.tags || []).includes(state.activeLens) ? 1 : 0;
        return bHit - aHit;
      });
    }

    projects.forEach((proj) => {
      const isPriority =
        state.activeLens !== "all" && (proj.tags || []).includes(state.activeLens);
      const card = el("article", `project-card${isPriority ? " is-priority" : ""}`);

      const body = el("div");
      body.appendChild(el("div", "project-role", proj.role_highlight));
      body.appendChild(el("h3", "project-title", proj.title));
      body.appendChild(el("div", "project-subtitle", proj.subtitle));
      body.appendChild(el("p", "project-desc", proj.description));

      const footer = el("div", "project-footer");
      const tags = el("div", "tag-list");
      (proj.stack || []).forEach((t) => tags.appendChild(el("span", "tag", t)));
      footer.appendChild(tags);

      if (proj.url) {
        const link = el("a", "project-link", `${proj.url_label || "View"} →`);
        link.href = proj.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        footer.appendChild(link);
      }

      card.appendChild(body);
      card.appendChild(footer);
      grid.appendChild(card);
    });
  }

  function renderSkills() {
    const grid = document.getElementById("skills-grid");
    grid.innerHTML = "";

    let groups = state.profile.skill_groups.slice();
    if (state.activeLens !== "all") {
      groups.sort((a, b) => {
        const aHit = a.lens === state.activeLens ? 1 : 0;
        const bHit = b.lens === state.activeLens ? 1 : 0;
        return bHit - aHit;
      });
    }

    groups.forEach((group) => {
      const card = el("div", "skill-card");
      card.appendChild(el("h3", "", group.category));
      const items = el("div", "skill-items");
      (group.skills || []).forEach((s) => {
        const chip = el("span", "skill-chip", s);
        if (state.activeLens !== "all" && group.lens === state.activeLens) {
          chip.classList.add("is-matched");
        }
        items.appendChild(chip);
      });
      card.appendChild(items);
      grid.appendChild(card);
    });
  }

  function renderCredentials() {
    const certList = document.getElementById("certifications-list");
    certList.innerHTML = "";
    (state.profile.certifications || []).forEach((c) => {
      const li = el("li", "cred-item");
      li.appendChild(el("div", "cred-name", c.name));
      li.appendChild(el("div", "cred-meta", `${c.issuer} · ${c.note}`));
      certList.appendChild(li);
    });

    const eduList = document.getElementById("education-list");
    eduList.innerHTML = "";
    (state.profile.education || []).forEach((e) => {
      const card = el("div", "cred-item");
      card.appendChild(el("div", "cred-name", e.degree));
      card.appendChild(el("div", "cred-meta", `${e.institution} · ${e.year} · ${e.detail}`));
      eduList.appendChild(card);
    });
  }

  function setLens(lens) {
    state.activeLens = VALID_LENSES.includes(lens) ? lens : "all";
    document.querySelectorAll(".lens-tab").forEach((btn) => {
      const active = btn.dataset.lens === state.activeLens;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    renderHeaderAndHero();
    renderExperience();
    renderProjects();
    renderSkills();
  }

  function bindEvents() {
    document.querySelectorAll(".lens-tab").forEach((btn) => {
      btn.addEventListener("click", () => setLens(btn.dataset.lens));
    });
    document.getElementById("print-resume-btn").addEventListener("click", () => {
      window.print();
    });
  }

  async function init() {
    bindEvents();
    try {
      const res = await fetch("data/master_profile.json", { cache: "no-store" });
      state.profile = await res.json();

      // Stealth specialty pre-selection (no company banner, no match scores, no automation clues)
      const params = new URLSearchParams(window.location.search);
      const requested = params.get("focus") || params.get("role") || "";
      if (VALID_LENSES.includes(requested)) {
        state.activeLens = requested;
      }

      document.querySelectorAll(".lens-tab").forEach((btn) => {
        const active = btn.dataset.lens === state.activeLens;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", String(active));
      });

      renderHeaderAndHero();
      renderMetrics();
      renderExperience();
      renderProjects();
      renderSkills();
      renderCredentials();
    } catch (err) {
      console.error("Portfolio failed to load:", err);
      document.getElementById("hero-summary").textContent =
        "Results-driven Power Platform Developer and Application Support Engineer with 4+ years of experience across Microsoft Power Platform, Microsoft 365 Administration, SharePoint Online, Exchange Online, and Azure Cloud Support.";
    }
  }

  init();
})();
