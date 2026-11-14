# FDR Guardian AI — OCR Training Environment Audit
## Phase 3A: Tesseract LSTM Training Environment Readiness

- **Project:** FDR Guardian AI
- **Problem Statement:** SIH26265 — Streamline of Security Deposit / FDR Portal
- **Date:** 2026-11-04
- **Branch:** `feature/fdr-ocr-ml`
- **Audit Scope:** Docker, WSL2, host memory, disk, make, and compiler availability.

---

## 1. Host System Telemetry

| Parameter | Detected Value | Verification Method |
| :--- | :--- | :--- |
| **Operating System** | Windows 10/11 Professional (Build 10.0.26300, 64-bit AMD64) | `platform.platform()` |
| **Processor** | Intel64 Family 6 Model 186 Stepping 3, GenuineIntel | `platform.processor()` |
| **Logical CPU Cores** | **12 Cores** (Hyper-Threaded Hybrid Architecture) | `os.cpu_count()` |
| **Total Physical RAM** | **15.69 GB** | `psutil.virtual_memory().total` |
| **Available RAM** | **3.37 GB** (System Load: 78.5%) | `psutil.virtual_memory().available` |
| **Workspace Disk (C:)** | Total: **293.07 GB** \| Free: **70.77 GB** | `shutil.disk_usage('.')` |
| **Git Version** | `git version 2.53.0.windows.2` | `git --version` |
| **Git Working Tree** | Branch: `feature/fdr-ocr-ml` (Clean on core libs, untracked `ml-prototype/ocr/` and `docs/ml/`) | `git status` |
| **Python Interpreter** | `Python 3.11.9` (64-bit AMD64) | `sys.version` |
| **GNU Make** | **Not Installed** on Windows PATH | `make --version` |

---

## 2. Docker Daemon & Virtualization Audit

### 2.1 Detected Docker CLI Version
- **Command:** `docker --version`
- **Output:** `Docker version 29.8.0, build 88096ef`
- **Status:** Docker CLI client binary is present on the Windows host.

### 2.2 Docker Daemon Availability & Blocker Analysis
- **Command:** `docker ps`
- **Error Output:**
  ```text
  failed to connect to the docker API at npipe:////./pipe/docker_engine; 
  check if the path is correct and if the daemon is running: 
  open //./pipe/docker_engine: The system cannot find the file specified.
  ```
- **Process Check:** `Get-Process -Name "*docker*"` returned zero active processes.
- **Root Cause & Blocker:**
  1. Docker Desktop is installed on the host machine but is **currently shut down (inactive)**.
  2. The Windows named pipe `//./pipe/docker_engine` is uninitialized.
  3. In accordance with Phase 3A safety constraints:
     - The agent must not attempt to launch background system services or force-start Windows virtualization without user intervention.
     - Elevated permissions are required on the host to start the Docker Desktop service and initialize the Hyper-V/WSL2 backend.

### 2.3 WSL2 Subsystem Status
- **Command:** `wsl -l -v`
- **Output:** `Access is denied. Error code: Wsl/E_ACCESSDENIED`
- **Status:** WSL2 is present on the machine, but non-elevated sandboxed execution cannot access the WSL management socket. Modifying Windows virtualization or user group memberships is strictly prohibited in this phase.

---

## 3. Alternative Training Host Requirements

Because Docker Desktop is inactive on this host session, Phase 3B training can proceed via one of two safe paths:

### Option A: User-Initiated Docker Desktop Activation (Recommended for Local Windows)
The user launches Docker Desktop from Windows Start Menu:
1. Open Docker Desktop on Windows.
2. Verify that Docker engine starts (green icon in system tray).
3. Verify from PowerShell: `docker ps`.
4. Build the container:
   ```bash
   docker build -t fdr-tesstrain -f ml-prototype/ocr/training/Dockerfile.tesstrain .
   ```
5. Run training container mounting external research data:
   ```bash
   docker run --rm -v "C:\Users\Kishore\AppData\Local\Temp\fdr_ocr_research_data:/data" fdr-tesstrain
   ```

### Option B: Headless Linux / Cloud Training Host
If local virtualization is restricted:
- Target OS: Ubuntu 22.04 LTS (x86_64).
- Minimum RAM: 8 GB.
- Minimum Disk: 20 GB free SSD.
- Native toolchain: `apt-get install -y tesseract-ocr libtesseract-dev make python3`.
- No proprietary hardware required (runs on CPU).

---

## 4. Resource Feasibility & Destabilization Assessment

| Resource | Required for Pilot LSTM Training | Host Available | Feasibility Assessment |
| :--- | :--- | :--- | :--- |
| **CPU** | 4 to 8 cores recommended | 12 cores | **EXCELLENT** |
| **RAM** | 2.5 GB peak for `lstmtraining` | 3.37 GB free | **MARGINAL BUT SAFE** (If Docker memory is capped at 4GB in `.wslconfig`) |
| **Disk** | ~5 GB (Docker image + checkpoints) | 70.77 GB free | **EXCELLENT** |
| **GPU** | Optional (Tesseract LSTM trains on CPU) | CPU Only | **FULLY SUPPORTED** |

**Conclusion:** The host has sufficient CPU and disk space. Peak memory during line-level LSTM training on 240 crops is approximately $400-800\,\text{MB}$, which will not destabilize the system provided Docker memory is capped.
