#!/usr/bin/env python3
"""
JobFlow AI Engine for Akash Neel (Neel-Repotech)
- Discovers live openings from free, public, legal job APIs
- Scores & filters openings against verified skills and location preferences
- Tailors resume content (optional Gemini API free tier, with deterministic fallback)
- Generates ATS-clean PDF resumes via ReportLab
- Updates data/portfolio.json and data/tailored_views.json for auto-updating GitHub Pages
- Sends new matches to Google Apps Script webhook for free mobile Gmail approval
"""

from __future__ import annotations

import base64
import hashlib
import html
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote_plus

import requests
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import inch
from reportlab.platypus import HRFlowable, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
OUT_DIR = ROOT / "out"
RESUMES_OUT = OUT_DIR / "resumes"

PROFILE_PATH = DATA_DIR / "master_profile.json"
PORTFOLIO_PATH = DATA_DIR / "portfolio.json"
TAILORED_PATH = DATA_DIR / "tailored_views.json"
SEEN_PATH = DATA_DIR / "seen_jobs.json"

USER_AGENT = "JobFlowAI-Portfolio/1.0 (+https://neel-repotech.github.io)"
EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")
IGNORE_EMAIL_SUBSTRS = (
    "example.com",
    "sentry.io",
    "noreply",
    "no-reply",
    "privacy@",
    "security@",
    "legal@",
    "support@remotive",
    "donotreply",
)

# Weighted ATS keyword catalog tailored to Akash Neel's verified background
SKILL_KEYWORDS: dict[str, int] = {
    "power platform": 16,
    "power apps": 16,
    "powerapps": 16,
    "canvas app": 14,
    "model-driven": 14,
    "power automate": 16,
    "powerautomate": 16,
    "dataverse": 15,
    "power fx": 14,
    "power pages": 12,
    "copilot studio": 12,
    "power bi": 9,
    "sharepoint": 14,
    "sharepoint online": 15,
    "sharegate": 13,
    "microsoft 365": 14,
    "office 365": 13,
    "m365": 14,
    "exchange online": 13,
    "exchange": 10,
    "teams": 7,
    "onedrive": 8,
    "sccm": 12,
    "intune": 11,
    "active directory": 11,
    "entra id": 12,
    "azure ad": 12,
    "azure functions": 12,
    "azure logic apps": 12,
    "logic apps": 11,
    "azure devops": 10,
    "azure boards": 10,
    "azure": 9,
    "powershell": 12,
    "application support": 14,
    "technical support": 11,
    "production support": 12,
    "l2": 8,
    "l3": 9,
    "servicenow": 12,
    "dynamics 365": 11,
    "itil": 10,
    "incident management": 9,
    "root cause analysis": 8,
    "sla": 7,
    "alm": 10,
    "dlp": 9,
    "governance": 7,
    "sql server": 8,
    "sql": 6,
    "rest api": 8,
    "custom connector": 11,
    "ci/cd": 6,
    "agile": 5,
    "scrum": 5,
    "nexthink": 11,
    "workflow automation": 10,
}

DISPLAY_NAMES: dict[str, str] = {
    "azure ad": "Azure AD",
    "entra id": "Entra ID",
    "power bi": "Power BI",
    "power fx": "Power Fx",
    "powerapps": "Power Apps",
    "powerautomate": "Power Automate",
    "sharepoint": "SharePoint",
    "sharepoint online": "SharePoint Online",
    "sharegate": "ShareGate",
    "servicenow": "ServiceNow",
    "powershell": "PowerShell",
    "azure devops": "Azure DevOps",
    "ci/cd": "CI/CD",
    "rest api": "REST API",
    "microsoft 365": "Microsoft 365",
    "office 365": "Office 365",
    "m365": "M365",
    "sccm": "SCCM",
    "itil": "ITIL",
    "sla": "SLA",
    "alm": "ALM",
    "dlp": "DLP",
    "sql": "SQL",
    "sql server": "SQL Server",
    "l2": "L2",
    "l3": "L3",
    "dynamics 365": "Dynamics 365",
    "nexthink": "Nexthink",
}

GENERIC_KEYWORDS = {"teams", "sla", "governance", "agile", "scrum", "ci/cd", "exchange", "l2", "l3"}

ROLE_TITLE_BOOSTS = [
    ("power platform", 24),
    ("power apps", 24),
    ("powerapps", 24),
    ("power automate", 22),
    ("sharepoint", 20),
    ("m365", 20),
    ("microsoft 365", 20),
    ("office 365", 18),
    ("exchange", 15),
    ("application support", 20),
    ("app support", 18),
    ("azure support", 18),
    ("cloud support", 14),
    ("technical support", 13),
    ("it support", 11),
    ("servicenow", 14),
    ("dynamics 365", 14),
    ("systems administrator", 10),
    ("it analyst", 12),
    ("automation engineer", 12),
    ("support engineer", 13),
]


def load_json(path: Path, default: Any) -> Any:
    if not path.exists():
        return default
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return default


def save_json(path: Path, data: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def strip_html(raw: str) -> str:
    text = html.unescape(raw or "")
    text = re.sub(r"<(br|p|div|li|h[1-6])[^>]*>", "\n", text, flags=re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def make_job_id(company: str, title: str, url: str) -> str:
    digest = hashlib.sha1(f"{company}|{title}|{url}".encode("utf-8")).hexdigest()[:8]
    slug = re.sub(r"[^a-z0-9]+", "-", company.lower()).strip("-")[:14] or "role"
    return f"{slug}-{digest}"


def extract_hr_email(text: str) -> str:
    for match in EMAIL_RE.findall(text or ""):
        low = match.lower()
        if any(bad in low for bad in IGNORE_EMAIL_SUBSTRS):
            continue
        if low.endswith((".png", ".jpg", ".jpeg", ".gif", ".svg", ".webp")):
            continue
        return match
    return ""


def fetch_remotive_jobs(queries: list[str]) -> list[dict[str, Any]]:
    jobs: list[dict[str, Any]] = []
    seen_urls: set[str] = set()
    search_terms = ["power platform", "sharepoint", "microsoft 365", "application support", "azure support", "servicenow"]
    for term in search_terms:
        try:
            r = requests.get(
                "https://remotive.com/api/remote-jobs",
                params={"search": term, "limit": 25},
                headers={"User-Agent": USER_AGENT},
                timeout=20,
            )
            if r.status_code != 200:
                continue
            for item in r.json().get("jobs", []):
                url = item.get("url", "")
                if not url or url in seen_urls:
                    continue
                seen_urls.add(url)
                jobs.append({
                    "source": "Remotive",
                    "title": item.get("title", "").strip(),
                    "company": item.get("company_name", "").strip(),
                    "location": item.get("candidate_required_location", "Remote").strip() or "Remote",
                    "url": url,
                    "description": strip_html(item.get("description", "")),
                    "tags": item.get("tags", []),
                    "published_at": item.get("publication_date", ""),
                })
        except Exception as exc:
            print(f"[warn] Remotive fetch failed for '{term}': {exc}", file=sys.stderr)
    return jobs


def fetch_arbeitnow_jobs() -> list[dict[str, Any]]:
    jobs: list[dict[str, Any]] = []
    for page in (1, 2, 3):
        try:
            r = requests.get(
                "https://www.arbeitnow.com/api/job-board-api",
                params={"page": page},
                headers={"User-Agent": USER_AGENT},
                timeout=20,
            )
            if r.status_code != 200:
                break
            data = r.json().get("data", [])
            if not data:
                break
            for item in data:
                remote = item.get("remote", False)
                loc = item.get("location", "") or ("Remote" if remote else "Europe")
                if remote and "remote" not in loc.lower():
                    loc = f"{loc} (Remote)"
                jobs.append({
                    "source": "Arbeitnow",
                    "title": item.get("title", "").strip(),
                    "company": item.get("company_name", "").strip(),
                    "location": loc.strip(),
                    "url": item.get("url", ""),
                    "description": strip_html(item.get("description", "")),
                    "tags": item.get("tags", []),
                    "published_at": str(item.get("created_at", "")),
                })
        except Exception as exc:
            print(f"[warn] Arbeitnow page {page} failed: {exc}", file=sys.stderr)
            break
    return jobs


def fetch_jobicy_jobs() -> list[dict[str, Any]]:
    jobs: list[dict[str, Any]] = []
    for tag in ("support", "microsoft", "azure", "cloud", "devops"):
        try:
            r = requests.get(
                "https://jobicy.com/api/v2/remote-jobs",
                params={"count": 30, "tag": tag},
                headers={"User-Agent": USER_AGENT},
                timeout=20,
            )
            if r.status_code != 200:
                continue
            for item in r.json().get("jobs", []):
                jobs.append({
                    "source": "Jobicy",
                    "title": html.unescape(item.get("jobTitle", "")).strip(),
                    "company": html.unescape(item.get("companyName", "")).strip(),
                    "location": item.get("jobGeo", "Remote") or "Remote",
                    "url": item.get("url", ""),
                    "description": strip_html(item.get("jobDescription", "")),
                    "tags": [item.get("jobIndustry", [""])[0]] if isinstance(item.get("jobIndustry"), list) and item.get("jobIndustry") else [],
                    "published_at": item.get("pubDate", ""),
                })
        except Exception as exc:
            print(f"[warn] Jobicy fetch failed for '{tag}': {exc}", file=sys.stderr)
    return jobs


def fetch_themuse_jobs() -> list[dict[str, Any]]:
    jobs: list[dict[str, Any]] = []
    for loc in ("Pune, India", "India", "Flexible / Remote"):
        try:
            r = requests.get(
                "https://www.themuse.com/api/public/jobs",
                params={"category": "IT", "location": loc, "page": 1},
                headers={"User-Agent": USER_AGENT},
                timeout=20,
            )
            if r.status_code != 200:
                continue
            for item in r.json().get("results", []):
                locs = ", ".join(l.get("name", "") for l in item.get("locations", [])) or loc
                jobs.append({
                    "source": "TheMuse",
                    "title": item.get("name", "").strip(),
                    "company": (item.get("company") or {}).get("name", "").strip(),
                    "location": locs,
                    "url": (item.get("refs") or {}).get("landing_page", ""),
                    "description": strip_html(item.get("contents", "")),
                    "tags": [c.get("name", "") for c in item.get("categories", [])],
                    "published_at": item.get("publication_date", ""),
                })
        except Exception as exc:
            print(f"[warn] TheMuse fetch failed for '{loc}': {exc}", file=sys.stderr)
    return jobs


def fetch_adzuna_india_jobs(queries: list[str]) -> list[dict[str, Any]]:
    app_id = os.getenv("ADZUNA_APP_ID", "").strip()
    app_key = os.getenv("ADZUNA_APP_KEY", "").strip()
    if not app_id or not app_key:
        return []
    jobs: list[dict[str, Any]] = []
    for q in ("power platform", "sharepoint", "application support", "microsoft 365"):
        try:
            r = requests.get(
                "https://api.adzuna.com/v1/api/jobs/in/search/1",
                params={
                    "app_id": app_id,
                    "app_key": app_key,
                    "what": q,
                    "where": "pune",
                    "results_per_page": 20,
                    "content-type": "application/json",
                },
                timeout=20,
            )
            if r.status_code != 200:
                continue
            for item in r.json().get("results", []):
                jobs.append({
                    "source": "Adzuna India",
                    "title": item.get("title", "").strip(),
                    "company": (item.get("company") or {}).get("display_name", "").strip(),
                    "location": (item.get("location") or {}).get("display_name", "Pune, India"),
                    "url": item.get("redirect_url", ""),
                    "description": strip_html(item.get("description", "")),
                    "tags": [q],
                    "published_at": item.get("created", ""),
                })
        except Exception as exc:
            print(f"[warn] Adzuna fetch failed for '{q}': {exc}", file=sys.stderr)
    return jobs


def location_allowed(location: str, preferred_locations: list[str]) -> bool:
    low = (location or "").lower()
    if not low:
        return True
    if any(p in low for p in ("pune", "india", "worldwide", "anywhere", "global", "apac", "remote - global")):
        return True
    if "remote" in low:
        locked_markers = (
            "usa only", "us only", "u.s. only", "uk only", "canada only",
            "germany", "deutschland", "france", "paris", "berlin", "munich",
            "bern", "zurich", "switzerland", "homeoffice", "eu only",
            "europe only", "australia only", "latam only", "spain only", "netherlands only",
        )
        if any(m in low for m in locked_markers):
            return False
        return True
    return any(pref in low for pref in preferred_locations)


def detect_lens(title: str, matched_keywords: list[str]) -> str:
    blob = f"{title} {' '.join(matched_keywords)}".lower()
    pp_score = sum(1 for kw in ("power platform", "power apps", "powerapps", "power automate", "dataverse", "power fx", "copilot studio", "power pages") if kw in blob)
    sp_score = sum(1 for kw in ("sharepoint", "sharegate", "powershell", "migration") if kw in blob)
    sup_score = sum(1 for kw in ("application support", "technical support", "production support", "servicenow", "itil", "exchange", "m365", "microsoft 365", "sccm", "intune", "l2", "l3") if kw in blob)
    if pp_score >= sp_score and pp_score >= sup_score and pp_score > 0:
        return "power-platform"
    if sp_score >= sup_score and sp_score > 0:
        return "sharepoint-admin"
    return "m365-support"


def score_job(job: dict[str, Any], profile: dict[str, Any]) -> dict[str, Any] | None:
    cfg = profile.get("search_config", {})
    title = job.get("title", "")
    company = job.get("company", "")
    desc = job.get("description", "")
    loc = job.get("location", "")
    tags = " ".join(job.get("tags", []))

    if not title or not company or not job.get("url"):
        return None

    low_title = title.lower()
    low_blob = f"{title} {company} {tags} {desc}".lower()

    for bad in cfg.get("exclude_keywords", []):
        if bad in low_title or (bad in ("unpaid", "intern", "internship") and re.search(rf"\b{re.escape(bad)}\b", low_title)):
            return None

    if not location_allowed(loc, cfg.get("preferred_locations", [])):
        return None

    title_boost = 0
    for phrase, pts in ROLE_TITLE_BOOSTS:
        if phrase in low_title:
            title_boost = max(title_boost, pts)

    matched_keywords: list[str] = []
    core_hits = 0
    kw_score = 0
    for kw, weight in SKILL_KEYWORDS.items():
        if re.search(rf"\b{re.escape(kw)}\b", low_blob):
            label = DISPLAY_NAMES.get(kw, kw.title() if len(kw) > 4 else kw.upper())
            matched_keywords.append(label)
            kw_score += weight
            if kw not in GENERIC_KEYWORDS:
                core_hits += 1

    # Require real domain relevance: either IT/Power Platform/Support title + >=2 core tech hits, or >=3 core tech hits
    if core_hits < 2 or (title_boost == 0 and core_hits < 3):
        return None

    # Deduplicate pretty keyword labels
    clean_matched = sorted(set(matched_keywords), key=lambda x: (-len(x), x))
    raw_score = title_boost + min(76, kw_score)
    match_score = max(0, min(98, round(raw_score)))

    if match_score < int(cfg.get("min_match_score", 30)):
        return None

    # Identify a concise set of missing notable Microsoft/cloud keywords mentioned in JD
    common_extra_skills = [
        "terraform", "kubernetes", "docker", "aws", "gcp", "python", "c#", ".net",
        "javascript", "typescript", "react", "node.js", "jira", "confluence", "splunk",
        "datadog", "grafana", "ssrs", "ssis", "dynamics 365 crm", "copilot", "snowflake",
    ]
    missing_keywords = [
        s.upper() if len(s) <= 4 else s.title()
        for s in common_extra_skills
        if re.search(rf"\b{re.escape(s)}\b", desc.lower()) and s not in low_blob[:0]
    ]
    # Remove ones already in Akash's profile
    profile_blob = json.dumps(profile.get("skill_groups", [])).lower()
    missing_keywords = [m for m in missing_keywords if m.lower() not in profile_blob][:6]

    lens = detect_lens(title, clean_matched)
    hr_email = extract_hr_email(desc)
    return {
        **job,
        "job_id": make_job_id(company, title, job["url"]),
        "match_score": match_score,
        "matched_keywords": clean_matched[:12],
        "missing_keywords": missing_keywords,
        "recommended_lens": lens,
        "hr_email": hr_email,
    }


def tailor_with_gemini(job: dict[str, Any], profile: dict[str, Any]) -> dict[str, str] | None:
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        return None
    prompt = f"""You are a career coach writing strictly factual application materials for Akash Neel.
Never invent companies, dates, degrees, certifications, or fake percentage metrics. Only use facts from the profile JSON.

Profile JSON:
{json.dumps(profile, ensure_ascii=False)}

Target Job:
Company: {job['company']}
Role: {job['title']}
Location: {job['location']}
Matched Keywords: {', '.join(job['matched_keywords'])}
Job Description (excerpt):
{job['description'][:2500]}

Return STRICT JSON with keys:
- "tailored_headline": max 95 chars, crisp headline matching the role
- "tailored_summary": 2-3 sentences ATS-friendly professional summary tailored to this role
- "cover_letter": 160-210 word personalized cover letter referencing {job['company']} and {job['title']}, signing off with Akash Neel, phone, email, and personalized portfolio link {profile['identity']['portfolio_url']}/?job={job['job_id']}
- "email_subject": crisp recruiter email subject line
"""
    try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key={api_key}"
        r = requests.post(
            url,
            json={
                "contents": [{"parts": [{"text": prompt}]}],
                "generationConfig": {"responseMimeType": "application/json", "temperature": 0.35},
            },
            timeout=30,
        )
        if r.status_code != 200:
            return None
        text = r.json()["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text)
        if all(k in parsed for k in ("tailored_headline", "tailored_summary", "cover_letter", "email_subject")):
            return parsed
    except Exception as exc:
        print(f"[warn] Gemini tailoring fallback used: {exc}", file=sys.stderr)
    return None


def tailor_application(job: dict[str, Any], profile: dict[str, Any]) -> dict[str, str]:
    gemini_out = tailor_with_gemini(job, profile)
    if gemini_out:
        return gemini_out

    ident = profile["identity"]
    lens = job["recommended_lens"]
    portfolio_link = f"{ident['portfolio_url']}/?job={job['job_id']}"
    top_skills = ", ".join(job["matched_keywords"][:6]) or "Power Platform, Microsoft 365 & Application Support"

    lens_headlines = {
        "power-platform": f"Power Platform Developer | Power Apps, Power Automate & Dataverse | {job['title']}",
        "sharepoint-admin": f"SharePoint Online & M365 Administrator | ShareGate & PowerShell Automation",
        "m365-support": f"Application Support Engineer (L2/L3) | Microsoft 365, Azure & ServiceNow",
    }
    tailored_headline = lens_headlines.get(lens, ident["headline"])

    base_summary = profile.get("summary_by_lens", {}).get(lens, profile["summary_base"])
    tailored_summary = (
        f"{base_summary} Strongly aligned with {job['company']}'s requirements in {top_skills}."
    )

    email_subject = f"Application: {job['title']} — Akash Neel (4+ Yrs | {top_skills.split(',')[0].strip()})"

    cover_letter = (
        f"Dear {job['company']} Hiring Team,\n\n"
        f"I am excited to apply for the {job['title']} opportunity ({job['location']}). "
        f"With 4+ years of hands-on enterprise experience across Microsoft Power Platform, Microsoft 365, "
        f"SharePoint Online, and Azure Application Support, my background aligns closely with your focus on {top_skills}.\n\n"
        f"Currently at ALTEN Global Technologies Solutions in Pune, I solely own development, ALM deployment, "
        f"and L3 production support for 3 enterprise Power Platform applications serving Finance, Research, "
        f"and Supply Chain teams—integrating Canvas Apps, Power Automate, Dataverse, SQL Server, REST APIs, "
        f"Azure Functions, and Azure Logic Apps. Previously at HCLTech, I led an 18-member enterprise M365 and "
        f"SharePoint support team, delivered ShareGate classic-to-modern migrations, built PowerShell automation "
        f"scripts, and drove SLA-compliant incident resolution in ServiceNow.\n\n"
        f"I have prepared a tailored portfolio view specifically highlighting my relevant work for this role:\n"
        f"{portfolio_link}\n\n"
        f"My tailored resume is attached for your review. I would welcome the opportunity to discuss how I can "
        f"contribute to {job['company']}.\n\n"
        f"Warm regards,\n"
        f"{ident['full_name']}\n"
        f"{ident['phone']} | {ident['email']}\n"
        f"LinkedIn: {ident['linkedin']} | GitHub: {ident['github']}"
    )

    return {
        "tailored_headline": tailored_headline,
        "tailored_summary": tailored_summary,
        "cover_letter": cover_letter,
        "email_subject": email_subject,
    }


def generate_ats_pdf(job: dict[str, Any], profile: dict[str, Any], tailored: dict[str, str], out_path: Path) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    ident = profile["identity"]
    lens = job["recommended_lens"]
    matched_lower = {k.lower() for k in job.get("matched_keywords", [])}
    portfolio_link = f"{ident['portfolio_url']}/?job={job['job_id']}"

    doc = SimpleDocTemplate(
        str(out_path),
        pagesize=A4,
        leftMargin=0.45 * inch,
        rightMargin=0.45 * inch,
        topMargin=0.38 * inch,
        bottomMargin=0.35 * inch,
        title=f"{ident['full_name']} - Resume - {job['company']}",
        author=ident["full_name"],
    )

    styles = getSampleStyleSheet()
    name_style = ParagraphStyle(
        "NameStyle", parent=styles["Heading1"], fontSize=17.5, leading=20,
        textColor=colors.HexColor("#0F172A"), spaceAfter=1.5, alignment=1, fontName="Helvetica-Bold"
    )
    headline_style = ParagraphStyle(
        "HeadlineStyle", parent=styles["Normal"], fontSize=8.7, leading=11,
        textColor=colors.HexColor("#0F766E"), spaceAfter=2, alignment=1, fontName="Helvetica-Bold"
    )
    contact_style = ParagraphStyle(
        "ContactStyle", parent=styles["Normal"], fontSize=7.6, leading=9.8,
        textColor=colors.HexColor("#475569"), spaceAfter=4, alignment=1
    )
    sec_style = ParagraphStyle(
        "SectionStyle", parent=styles["Heading2"], fontSize=9.2, leading=11.5,
        textColor=colors.HexColor("#0F172A"), spaceBefore=5.5, spaceAfter=2.2, fontName="Helvetica-Bold"
    )
    body_style = ParagraphStyle(
        "BodyStyle", parent=styles["Normal"], fontSize=7.9, leading=10.3,
        textColor=colors.HexColor("#1E293B"), spaceAfter=2.2
    )
    role_style = ParagraphStyle(
        "RoleStyle", parent=styles["Normal"], fontSize=8.5, leading=10.8,
        textColor=colors.HexColor("#0F172A"), spaceBefore=3.0, spaceAfter=1.0, fontName="Helvetica-Bold"
    )
    meta_style = ParagraphStyle(
        "MetaStyle", parent=styles["Normal"], fontSize=7.6, leading=9.8,
        textColor=colors.HexColor("#475569"), spaceAfter=1.5, fontName="Helvetica-Oblique"
    )
    bullet_style = ParagraphStyle(
        "BulletStyle", parent=styles["Normal"], fontSize=7.8, leading=10.1,
        leftIndent=9, firstLineIndent=-5.5, textColor=colors.HexColor("#1E293B"), spaceAfter=1.2
    )

    story: list[Any] = []
    story.append(Paragraph(ident["full_name"].upper(), name_style))
    story.append(Paragraph(html.escape(tailored["tailored_headline"]), headline_style))
    story.append(Paragraph(
        f"{html.escape(ident['location'])} | {html.escape(ident['phone'])} | "
        f"<a href='mailto:{ident['email']}' color='#0F766E'>{html.escape(ident['email'])}</a><br/>"
        f"<a href='{ident['linkedin']}' color='#0F766E'>linkedin.com/in/akash-neel</a> | "
        f"<a href='{ident['github']}' color='#0F766E'>github.com/Neel-Repotech</a> | "
        f"<a href='{portfolio_link}' color='#0F766E'>Tailored Portfolio</a>",
        contact_style,
    ))
    story.append(HRFlowable(width="100%", thickness=1, color=colors.HexColor("#0F766E"), spaceAfter=3))

    story.append(Paragraph("PROFESSIONAL SUMMARY", sec_style))
    story.append(Paragraph(html.escape(tailored["tailored_summary"]), body_style))

    # Core Technical Skills ordered with matching group first
    story.append(Paragraph("CORE TECHNICAL SKILLS", sec_style))
    groups = sorted(
        profile.get("skill_groups", []),
        key=lambda g: 0 if g.get("lens") == lens else 1,
    )
    skill_rows = []
    for g in groups:
        skills_sorted = sorted(
            g.get("skills", []),
            key=lambda s: (0 if any(k in s.lower() or s.lower() in k for k in matched_lower) else 1),
        )
        skill_rows.append([
            Paragraph(f"<b>{html.escape(g['category'])}</b>", body_style),
            Paragraph(html.escape(", ".join(skills_sorted)), body_style),
        ])
    t = Table(skill_rows, colWidths=[1.65 * inch, 5.7 * inch])
    t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 3.5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 3.5),
        ("TOPPADDING", (0, 0), (-1, -1), 1.8),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1.8),
        ("GRID", (0, 0), (-1, -1), 0.35, colors.HexColor("#CBD5E1")),
        ("BACKGROUND", (0, 0), (0, -1), colors.HexColor("#F8FAFC")),
    ]))
    story.append(t)

    # Experience with bullet ranking by JD relevance
    story.append(Paragraph("PROFESSIONAL EXPERIENCE", sec_style))
    for exp in profile.get("experience", []):
        story.append(Paragraph(html.escape(exp["company"]), role_style))
        story.append(Paragraph(
            html.escape(f"{exp['role']}  |  {exp['period']}  |  {exp['location']}"),
            meta_style,
        ))
        bullets = sorted(
            exp.get("bullets", []),
            key=lambda b: (
                0 if lens in b.get("tags", []) else 1,
                -sum(1 for kw in matched_lower if kw in b.get("text", "").lower()),
            ),
        )
        for b in bullets[:6]:
            story.append(Paragraph(f"• {html.escape(b['text'])}", bullet_style))

    # Key Projects
    story.append(Paragraph("KEY PROJECTS", sec_style))
    projects = sorted(
        profile.get("projects", []),
        key=lambda p: 0 if lens in p.get("tags", []) else 1,
    )
    for proj in projects[:2]:
        story.append(Paragraph(
            f"<b>{html.escape(proj['title'])}</b> — <font color='#475569'>{html.escape(', '.join(proj.get('stack', [])[:5]))}</font><br/>"
            f"{html.escape(proj['description'])}",
            body_style,
        ))

    # Certifications & Education
    story.append(Paragraph("CERTIFICATIONS", sec_style))
    certs_inline = "  •  ".join(html.escape(c["name"]) for c in profile.get("certifications", []))
    story.append(Paragraph(certs_inline, body_style))

    story.append(Paragraph("EDUCATION", sec_style))
    for e in profile.get("education", []):
        story.append(Paragraph(
            f"<b>{html.escape(e['degree'])}</b> — {html.escape(e['institution'])} | {html.escape(e['year'])} ({html.escape(e['detail'])})",
            body_style,
        ))

    doc.build(story)


def post_to_apps_script(record: dict[str, Any], pdf_path: Path) -> bool:
    webhook_url = os.getenv("APPS_SCRIPT_WEBHOOK_URL", "").strip()
    secret = os.getenv("APPS_SCRIPT_SECRET", "").strip()
    if not webhook_url or not secret:
        return False
    try:
        pdf_b64 = base64.b64encode(pdf_path.read_bytes()).decode("ascii") if pdf_path.exists() else ""
        payload = {
            "secret": secret,
            "job": record,
            "pdf_filename": pdf_path.name,
            "pdf_base64": pdf_b64,
        }
        r = requests.post(webhook_url, json=payload, timeout=45)
        if r.status_code == 200:
            print(f"[ok] Sent {record['job_id']} to Google Apps Script webhook.")
            return True
        print(f"[warn] Apps Script webhook returned {r.status_code}: {r.text[:200]}", file=sys.stderr)
    except Exception as exc:
        print(f"[warn] Apps Script webhook error for {record['job_id']}: {exc}", file=sys.stderr)
    return False


def main() -> int:
    profile = load_json(PROFILE_PATH, {})
    if not profile:
        print("[error] master_profile.json missing or empty", file=sys.stderr)
        return 1

    seen_ids: list[str] = load_json(SEEN_PATH, [])
    seen_set = set(seen_ids)
    tailored_views: dict[str, Any] = load_json(TAILORED_PATH, {})
    portfolio: dict[str, Any] = load_json(PORTFOLIO_PATH, {})

    cfg = profile.get("search_config", {})
    queries = cfg.get("target_queries", [])
    max_jobs = int(os.getenv("MAX_JOBS_PER_RUN", str(cfg.get("max_jobs_per_run", 8))))
    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    print("[info] Fetching live jobs from public APIs...")
    raw_jobs: list[dict[str, Any]] = []
    raw_jobs.extend(fetch_remotive_jobs(queries))
    raw_jobs.extend(fetch_arbeitnow_jobs())
    raw_jobs.extend(fetch_jobicy_jobs())
    raw_jobs.extend(fetch_themuse_jobs())
    raw_jobs.extend(fetch_adzuna_india_jobs(queries))
    print(f"[info] Fetched {len(raw_jobs)} total raw postings.")

    # Score and deduplicate
    candidates: list[dict[str, Any]] = []
    local_seen: set[str] = set()
    for rj in raw_jobs:
        scored = score_job(rj, profile)
        if not scored:
            continue
        jid = scored["job_id"]
        if jid in seen_set or jid in local_seen:
            continue
        local_seen.add(jid)
        candidates.append(scored)

    candidates.sort(key=lambda j: (-j["match_score"], j["company"]))
    selected = candidates[:max_jobs]
    print(f"[info] {len(candidates)} matched candidates; processing top {len(selected)} new jobs.")

    out_records: list[dict[str, Any]] = []
    skill_counter: Counter[str] = Counter()

    for job in selected:
        tailored = tailor_application(job, profile)
        safe_company = re.sub(r"[^A-Za-z0-9]+", "_", job["company"]).strip("_")[:20] or "Company"
        pdf_path = RESUMES_OUT / f"Akash_Neel_{safe_company}_{job['job_id']}.pdf"
        generate_ats_pdf(job, profile, tailored, pdf_path)

        portfolio_url = f"{profile['identity']['portfolio_url']}/?job={job['job_id']}"
        record = {
            "job_id": job["job_id"],
            "date_found": today_str,
            "status": "PENDING_APPROVAL",
            "match_score": job["match_score"],
            "company": job["company"],
            "role_title": job["title"],
            "location": job["location"],
            "source": job["source"],
            "job_url": job["url"],
            "hr_email": job["hr_email"],
            "matched_keywords": job["matched_keywords"],
            "missing_keywords": job["missing_keywords"],
            "recommended_lens": job["recommended_lens"],
            "tailored_portfolio_url": portfolio_url,
            "tailored_headline": tailored["tailored_headline"],
            "tailored_summary": tailored["tailored_summary"],
            "email_subject": tailored["email_subject"],
            "cover_letter": tailored["cover_letter"],
            "pdf_filename": pdf_path.name,
            "pdf_local_path": str(pdf_path),
        }
        out_records.append(record)

        # Save dynamic tailored view on GitHub Pages!
        tailored_views[job["job_id"]] = {
            "job_id": job["job_id"],
            "date_found": today_str,
            "company": job["company"],
            "role_title": job["title"],
            "location": job["location"],
            "match_score": job["match_score"],
            "matched_keywords": job["matched_keywords"],
            "recommended_lens": job["recommended_lens"],
            "tailored_headline": tailored["tailored_headline"],
            "tailored_summary": tailored["tailored_summary"],
        }
        seen_ids.append(job["job_id"])
        for kw in job["matched_keywords"]:
            skill_counter[kw] += 1

        # Push to Apps Script if configured
        post_to_apps_script(record, pdf_path)

    # Refresh trending skills from all tracked tailored views
    for tv in tailored_views.values():
        for kw in tv.get("matched_keywords", []):
            skill_counter[kw] += 1

    portfolio = {
        "last_updated": now_iso,
        "active_job_count": len(tailored_views),
        "trending_skills": [k for k, _ in skill_counter.most_common(8)],
        "recent_matched_roles": [
            {
                "job_id": r["job_id"],
                "company": r["company"],
                "role_title": r["role_title"],
                "match_score": r["match_score"],
                "location": r["location"],
                "date_found": r["date_found"],
            }
            for r in out_records
        ] or portfolio.get("recent_matched_roles", [])[:8],
    }

    # Keep only the latest 120 tailored views so repo stays ultra-light
    if len(tailored_views) > 120:
        keys_sorted = sorted(tailored_views.keys(), key=lambda k: tailored_views[k].get("date_found", ""))
        for k in keys_sorted[:-120]:
            tailored_views.pop(k, None)

    save_json(TAILORED_PATH, tailored_views)
    save_json(PORTFOLIO_PATH, portfolio)
    save_json(SEEN_PATH, seen_ids[-500:])
    save_json(OUT_DIR / "latest_matches.json", out_records)

    print(f"[done] Saved {len(out_records)} matches -> {OUT_DIR / 'latest_matches.json'}")
    print(f"[done] Generated PDFs in -> {RESUMES_OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
