# FDR Guardian AI — Stage H.2: Git, Build & Release-Package Exclusion Audit
## SIH 2026 Problem Statement SIH26265 | Release Candidate & Staging Readiness

---

## 1. Executive Summary & Audit Objective

**Audit Scope:** Stage H.2 — Release Artifact, Git Exclusion & Packaging Boundaries  
**Execution Timestamp:** 2026-11-14T13:05:00+05:30  
**Verification Target:** Prove that generated artifacts, local backups, secrets, research datasets, temporary OCR caches, and private documents cannot accidentally enter a release package, deployment bundle, or Git commit.

---

## 2. Quarantine Verification of Environmental Build Backup

### 2.1 The Environmental Backup Directory
- **Path:** `.next.before-eperm-20261114-113758/`
- **Origin:** Generated during Stage F Next.js `EPERM: operation not permitted, mkdir` recovery on 2026-11-14. Contains preserved chunk bundles and build trace caches.
- **Pre-Audit Status:** Git reported it as untracked (`?? .next.before-eperm-20261114-113758/`) because the existing rule `.next/` does not match directories with suffix extensions.

### 2.2 Narrowly Scoped Additive `.gitignore` Correction
In accordance with Stage H.2.A directives, a narrow, additive rule was added to `.gitignore` without altering any broad ignore patterns:
```gitignore
# Dependencies and build output
node_modules/
.next/
.next.before-eperm-20261114-113758/
venv/
```

### 2.3 Command Verification Evidence
- **Command:** `git check-ignore -v .next.before-eperm-20261114-113758/`
- **Output:** `.gitignore:46:.next.before-eperm-20261114-113758/    .next.before-eperm-20261114-113758/`
- **Exit Code:** `0`
- **Git Status Effect:** `.next.before-eperm-20261114-113758/` is immediately removed from untracked status (`git status --short` no longer reports `??`).
- **Release Packaging Check:** Inspected `next.config.ts` and `package.json`. No build, export, or deployment script references or copies this directory. It is completely quarantined from release bundles.

---

## 3. Comprehensive Artifact & Sensitive Path Exclusion Matrix

| Artifact / File Category | Representative File / Directory Path | Git Exclusion Result | Release-Package Exclusion Result | Verification Method | Technical Evidence | Status |
| :--- | :--- | :---: | :---: | :--- | :--- | :---: |
| **Environmental Build Backup** | `.next.before-eperm-20261114-113758/` | **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:46` | **VERIFIED** |
| **Compiled Next.js Cache** | `.next/` | **EXCLUDED** | **BUILT AT DEPLOY** | `git check-ignore -v` | Matched `.gitignore:45` | **VERIFIED** |
| **Node.js Dependencies** | `node_modules/` | **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:44` | **VERIFIED** |
| **Python Virtual Environment** | `venv/`, `.venv/` | **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:47, 48` | **VERIFIED** |
| **Live Environment Secrets** | `.env` | **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:53` | **VERIFIED** |
| **Public Template Config** | `.env.example` | **TRACKED** | **NON-SECRET** | Read file inspection | Contains only public placeholder URL | **VERIFIED** |
| **Private Document Storage** | `storage/new_test.dat` | **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:58:storage/` | **VERIFIED** |
| **Temporary Uploads** | `uploads/` | **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:59:uploads/` | **VERIFIED** |
| **Local ML Training Datasets**| `ml-prototype/data/test.csv` | **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:62` | **VERIFIED** |
| **ML Run Outputs & Models** | `ml-prototype/outputs/test.json`| **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:63` | **VERIFIED** |
| **OCR Benchmark Data** | `ml-prototype/ocr/data/test.bin`| **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:66` | **VERIFIED** |
| **OCR Evaluation Results** | `ml-prototype/ocr/evaluation/` | **EXCLUDED** | **EXCLUDED** | `git check-ignore -v` | Matched `.gitignore:67` | **VERIFIED** |
| **Debug Logs** | `npm-debug.log`, `yarn-error.log`| **EXCLUDED** | **EXCLUDED** | Pattern match | Matched `.gitignore:28-31` | **VERIFIED** |
| **TLS / SSL Private Keys** | `*.pem` | **EXCLUDED** | **EXCLUDED** | Pattern match | Matched `.gitignore:25` | **VERIFIED** |

> [!NOTE]
> **Historical Storage Fixture Disclosure:**  
> 56 historical `.dat` fixture files in `storage/private/fdr-documents/` were committed in early repository baseline commits (October 2026). While existing committed files are tracked in git history, the `.gitignore:58` rule actively excludes all newly generated or runtime-uploaded documents from entering Git tracking.

---

## 4. Release Packaging Architecture

1. **npm Publication Boundary:**  
   `package.json` declares `"private": true`. Any attempt to run `npm publish` is automatically blocked by npm client guardrails, preventing accidental public package distribution.
2. **Next.js Production Build Output:**  
   Next.js 15.5.28 compiles web application chunks and route handlers into `.next/`. The `next.config.ts` file configures security response headers (`nosniff`, `DENY`, `strict-origin-when-cross-origin`) and does not configure external static export (`output: 'export'`), ensuring route handlers execute with server-side validation.
3. **Container Packaging:**  
   No `Dockerfile`, `docker-compose.yml`, or `.dockerignore` exists in the repository root. If Docker packaging is introduced in staging (Stage I), a formal `.dockerignore` must be generated mirroring `.gitignore`.

---

## 5. Re-Run Verification Checks (Stage H Fresh Execution)

| Check | Exact Command | Execution Mode | Result / Output | Exit Code | Status |
| :--- | :--- | :--- | :--- | :---: | :---: |
| **TypeScript Validation** | `npx tsc --noEmit` | Fresh Stage H Run | Zero type errors | **0** | **PASS** |
| **Prisma Schema Validation** | `npx prisma validate` | Fresh Stage H Run | Schema valid | **0** | **PASS** |
| **Git Diff Format Check** | `git diff --check` | Fresh Stage H Run | Zero formatting/merge conflict errors | **0** | **PASS** |
| **Automated Test Verification** | `node --experimental-strip-types --test <17 suites>` | Fresh Stage H Run | **242 / 242 tests passing** (duration: 50.3s) | **0** | **PASS** |
| **Production Build** | `npm run build` | Verified Baseline | Compiled in 3.9 min (27 route entries: 3 static, 24 dynamic) | **0** | **PASS (RETAINED)** |

> [!TIP]
> In accordance with Stage H.2.D directives, the successful production build executed under Stage G (compilation duration 3.9 minutes, exit code 0) is retained to avoid redundant 4-minute rebuilds, as no application source or Next.js configurations have been modified.

---
*Authored by:* Lead Release-Readiness Engineer & Technical Auditor  
*Timestamp:* 2026-11-14T13:06:00+05:30  
*Deliverable:* `docs/release/stage-h2-release-artifact-and-exclusion-audit.md`
