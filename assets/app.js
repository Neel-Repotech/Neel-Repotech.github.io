(function () {
  "use strict";

  const state = {
    profile: null,
    portfolio: null,
    tailoredViews: {},
    activeLens: "all",
    activeJob: null,
  };

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function normalize(str) {
    return String(str || "").toLowerCase().trim();
  }

  function skillIsMatched(skill) {
    if (!state.activeJob) return false;
    const s = normalize(skill);
    const matched = (state.activeJob.matched_keywords || []).map(normalize);
    const aliases = {
      "entra id": ["azure ad", "entra id"],
      "microsoft 365": ["m365", "office 365", "microsoft 365"],
      "power apps": ["powerapps", "power apps"],
      "power automate": ["powerautomate", "power automate"],
    };
    const expanded = aliases[s] || [s];
    return matched.some((kw) =>
      expanded.some((term) => term === kw || term.includes(kw) || kw.includes(term))
    );
  }

  function getActiveSummary() {
    if (state.activeJob && state.activeJob.tailored_summary) {
      return state.activeJob.tailored_summary;
    }
    const p = state.profile;
    if (state.activeLens !== "all" && p.summary_by_lens[state.activeLens]) {
      return p.summary_by_lens[state.activeLens];
    }
    return p.summary_base;
  }

  function renderHeaderAndHero() {
    const id = state.profile.identity;
    document.getElementById("hero-name").textContent = id.full_name;
    document.getElementById("hero-location").textContent = id.location;

    const headlineEl = document.getElementById("hero-headline");
    if (state.activeJob && state.activeJob.tailored_headline) {
      headlineEl.textContent = state.activeJob.tailored_headline;
    } else {
      headlineEl.textContent = id.headline;
    }

    document.getElementById("hero-summary").textContent = getActiveSummary();

    const emailBtn = document.getElementById("hero-email-btn");
    const mailSubject = state.activeJob
      ? `Re: ${state.activeJob.role_title} at ${state.activeJob.company}`
      : `Opportunity Inquiry — ${id.full_name}`;
    emailBtn.href = `mailto:${id.email}?subject=${encodeURIComponent(mailSubject)}`;

    document.getElementById("hero-linkedin-btn").href = id.linkedin;
    document.getElementById("hero-github-btn").href = id.github;
    const phoneLink = document.getElementById("hero-phone-link");
    phoneLink.href = `tel:${id.phone.replace(/[^+\d]/g, "")}`;
    phoneLink.textContent = id.phone;
    document.getElementById("footer-year").textContent = String(new Date().getFullYear());
  }

  function renderTailoredBanner() {
    const banner = document.getElementById("tailored-banner");
    if (!state.activeJob) {
      banner.hidden = true;
      return;
    }
    const job = state.activeJob;
    banner.hidden = false;
    document.getElementById("tailored-title").textContent = `${job.company} — ${job.role_title}`;
    const metaParts = [];
    if (job.location) metaParts.push(job.location);
    if (typeof job.match_score === "number") metaParts.push(`${job.match_score}% skill alignment`);
    document.getElementById("tailored-meta").textContent = metaParts.join(" · ");

    const emailCta = document.getElementById("tailored-email-cta");
    emailCta.href = `mailto:${state.profile.identity.email}?subject=${encodeURIComponent(
      `Re: ${job.role_title} (${job.company})`
    )}`;

    document.title = `${state.profile.identity.full_name} — Portfolio for ${job.company} (${job.role_title})`;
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

  function renderSyncStrip() {
    const strip = document.getElementById("market-sync");
    const pf = state.portfolio;
    if (!pf || !pf.last_updated) {
      strip.hidden = true;
      return;
    }
    strip.hidden = false;
    const d = new Date(pf.last_updated);
    const formatted = Number.isNaN(d.getTime())
      ? pf.last_updated
      : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
    document.getElementById("sync-updated").textContent = `Updated ${formatted}`;
    const count = pf.active_job_count || 0;
    document.getElementById("sync-jobs").textContent =
      count > 0 ? `${count} active tailored role${count === 1 ? "" : "s"} tracked` : "Live feed ready";

    const skillsWrap = document.getElementById("sync-skills");
    skillsWrap.innerHTML = "";
    (pf.trending_skills || []).slice(0, 6).forEach((skill) => {
      skillsWrap.appendChild(el("span", "sync-tag", skill));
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
        if (skillIsMatched(s)) chip.classList.add("is-matched");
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
    state.activeLens = lens;
    document.querySelectorAll(".lens-tab").forEach((btn) => {
      const active = btn.dataset.lens === lens;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    renderHeaderAndHero();
    renderExperience();
    renderProjects();
    renderSkills();
  }

  function renderAll() {
    renderTailoredBanner();
    renderHeaderAndHero();
    renderMetrics();
    renderSyncStrip();
    renderExperience();
    renderProjects();
    renderSkills();
    renderCredentials();
  }

  function bindEvents() {
    document.querySelectorAll(".lens-tab").forEach((btn) => {
      btn.addEventListener("click", () => setLens(btn.dataset.lens));
    });

    document.getElementById("print-resume-btn").addEventListener("click", () => {
      window.print();
    });

    document.getElementById("tailored-reset-btn").addEventListener("click", () => {
      state.activeJob = null;
      const url = new URL(window.location.href);
      url.searchParams.delete("job");
      url.searchParams.delete("role");
      window.history.replaceState({}, "", url.toString());
      document.title = `${state.profile.identity.full_name} — Power Platform Developer, M365 & Application Support Engineer`;
      setLens("all");
      renderTailoredBanner();
    });
  }

  async function init() {
    bindEvents();
    try {
      const [profileRes, portfolioRes, tailoredRes] = await Promise.all([
        fetch("data/master_profile.json", { cache: "no-store" }),
        fetch("data/portfolio.json", { cache: "no-store" }).catch(() => null),
        fetch("data/tailored_views.json", { cache: "no-store" }).catch(() => null),
      ]);

      state.profile = await profileRes.json();
      if (portfolioRes && portfolioRes.ok) {
        state.portfolio = await portfolioRes.json();
      }
      if (tailoredRes && tailoredRes.ok) {
        state.tailoredViews = await tailoredRes.json();
      }

      const params = new URLSearchParams(window.location.search);
      const jobParam = params.get("job");
      const roleParam = params.get("role");

      if (jobParam && state.tailoredViews && state.tailoredViews[jobParam]) {
        state.activeJob = state.tailoredViews[jobParam];
        if (state.activeJob.recommended_lens) {
          state.activeLens = state.activeJob.recommended_lens;
        }
      } else if (
        roleParam &&
        ["all", "power-platform", "m365-support", "sharepoint-admin"].includes(roleParam)
      ) {
        state.activeLens = roleParam;
      }

      document.querySelectorAll(".lens-tab").forEach((btn) => {
        const active = btn.dataset.lens === state.activeLens;
        btn.classList.toggle("is-active", active);
        btn.setAttribute("aria-selected", String(active));
      });

      renderAll();
    } catch (err) {
      console.error("Portfolio failed to load data:", err);
      document.getElementById("hero-summary").textContent =
        "Results-driven Power Platform Developer and Application Support Engineer with 4+ years of experience across Microsoft Power Platform, Microsoft 365 Administration, SharePoint Online, Exchange Online, and Azure Cloud Support.";
    }
  }

  init();
})();
