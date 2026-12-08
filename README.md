# OCPE — Online Competitive Programming Environment

A full-stack, containerized C++ online judge and browser IDE built with a custom POSIX execution sandbox, asynchronous BullMQ worker pool, PostgreSQL persistence, and live WebSocket verdict streaming.

![OCPE Workbench](docs/workbench.png)

## Architecture

OCPE decouples HTTP submission intake from untrusted code execution so heavy compilations or slow test cases never block the API server.

```mermaid
flowchart LR
    Browser[React + Monaco IDE] -->|HTTP /api & WS /ws| Nginx[Nginx Reverse Proxy :8080]
    Nginx -->|REST + WS Upgrade| API[Node.js API + WS Server :3000]
    API -->|Persist Problems & Submissions| PG[(PostgreSQL 16)]
    API -->|Enqueue Job| Valkey[(Valkey 8 / BullMQ)]
    Valkey -->|Dequeue Job| Worker[Judge Worker Pool]
    Worker -->|Compile & Execute| Sandbox[C++17 POSIX Runner]
    Worker -->|Progress & Completion Events| Valkey
    Valkey -->|QueueEvents Stream| API
    Worker -->|Save Final Verdicts| PG
```

### Submission Lifecycle
1. **Intake:** `POST /submit` validates the payload, writes a `QUEUED` record to PostgreSQL, enqueues a BullMQ job keyed by `submissionId`, and immediately returns `202 Accepted` with a WebSocket URL.
2. **Race-Free Handshake:** The client opens `/ws?submissionId=<uuid>`. The API registers the socket *before* fetching the current PostgreSQL snapshot, preventing missed events on fast submissions.
3. **Sandboxed Evaluation:** A worker compiles the submission with `g++ -O2` in an isolated temporary directory and executes each test case inside `engine/runner` with strict time and memory caps.
4. **Live Streaming:** After every test case finishes, the worker publishes `job.updateProgress()`. BullMQ `QueueEvents` relays `RUNNING`, per-case verdicts (`#1 AC 5 ms`), and the final persisted result over WebSockets, then closes the socket cleanly.
5. **Cleanup:** The worker removes all temporary source, binary, and I/O artifacts immediately after evaluation.

---

## Key Features

* **Custom C++17 POSIX Sandbox (`engine/runner.cpp`):** Isolates user code via `fork`/`exec`, enforces CPU/wall-clock time limits and memory limits (`setrlimit`), captures exit signals and peak RSS via `wait4`/`rusage`, and emits structured verdicts (`AC`, `WA`, `TLE`, `RE`, `CE`).
* **Hidden Test Case Protection:** `GET /problems/:slug` serves only `isSample: true` test cases to the browser while workers evaluate all ordered hidden cases server-side.
* **Horizontally Scalable Worker Pool:** Stateless BullMQ workers with container-level `pids_limit: 256` can be scaled independently (`--scale worker=N`) without touching the API or database.
* **IDE Workbench:** Minimalist dark-mode React + Monaco (`@monaco-editor/react`) workspace with custom syntax theming, `Ctrl + Enter` submission hotkey, one-click sample copy, live per-case verdict chips, compiler diagnostic viewer, and persisted submission history replay.
* **Single-Command Deployment:** Multi-stage Docker builds compile the C++ sandbox for Linux inside the backend image and serve the static Vite bundle behind an Nginx reverse proxy with zero CORS configuration.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Execution Sandbox** | C++17, POSIX (`fork`, `exec`, `setrlimit`, `wait4`), `g++ -O2` |
| **API & Realtime** | Node.js 22, Express, `ws` (WebSockets), BullMQ `QueueEvents` |
| **Worker & Queue** | BullMQ Workers, Valkey 8 |
| **Database & ORM** | PostgreSQL 16, Prisma ORM |
| **Frontend** | React, Vite, `@monaco-editor/react` |
| **Infrastructure** | Docker Compose, Multi-Stage Dockerfiles, Nginx 1.27 |

---

## Quick Start (Docker Compose)

**Prerequisites:** Docker and Docker Compose v2.

```bash
git clone [https://github.com/](https://github.com/)Zenith-Vaynor/ocpe.git
cd ocpe
docker compose up --build -d
```

On first boot, the `api` container automatically applies Prisma migrations (`prisma migrate deploy`) and seeds the starter problems (`a-plus-b`, `max-subarray`).

* **Web IDE:** `http://localhost:8080`
* **Direct API:** `http://localhost:3000`

### Operational Commands

```bash
# Check container status
docker compose ps

# Follow API and worker logs
docker compose logs -f api worker

# Scale judge workers horizontally
docker compose up -d --scale worker=2

# Stop stack (preserves PostgreSQL data volume)
docker compose down

# Stop stack and wipe database volume cleanly
docker compose down -v
```

---

## API Reference

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Service health check |
| `GET` | `/api/problems` | List all problems with time and memory limits |
| `GET` | `/api/problems/:slug` | Fetch problem statement and sample test cases only |
| `POST` | `/api/submit` | Enqueue a C++ submission (`{ problemSlug, code }`) -> returns `202` + `wsUrl` |
| `GET` | `/api/submissions` | List the 20 most recent submissions |
| `GET` | `/api/submissions/:id` | Fetch full source code, compile logs, and per-case results |
| `WS` | `/ws?submissionId=<uuid>` | Stream live `snapshot`, `status`, `progress`, `completed`, and `failed` events |

### Verdict Codes

| Code | Meaning |
| :--- | :--- |
| `AC` | Accepted — output matches expected result within limits |
| `WA` | Wrong Answer — output differs on one or more test cases |
| `TLE` | Time Limit Exceeded — process terminated past the time cap |
| `RE` | Runtime Error — non-zero exit code, crash, or memory limit violation |
| `CE` | Compilation Error — `g++` rejected the source file (diagnostics returned) |

---

## Project Structure

```text
ocpe/
├── engine/
│   └── runner.cpp          # C++17 POSIX sandbox & resource monitor
├── backend/
│   ├── server.js           # Express REST API + HTTP/WebSocket server
│   ├── realtime.js         # BullMQ QueueEvents -> WebSocket bridge
│   ├── worker.js           # Concurrent BullMQ judge worker
│   ├── judge.js            # Compilation, test-case loop & diff engine
│   ├── queue.js            # Valkey & BullMQ queue configuration
│   ├── db.js               # Prisma client instance
│   └── prisma/
│       ├── schema.prisma   # Problem, TestCase, Submission models
│       └── seed.js         # Idempotent starter problem seeder
├── frontend/
│   ├── src/
│   │   ├── App.jsx         # Split-pane Monaco workbench
│   │   ├── api.js          # REST & WebSocket client helpers
│   │   └── components/
│   │       └── VerdictPanel.jsx
│   ├── nginx.conf          # SPA static host + /api and /ws reverse proxy
│   └── Dockerfile          # Multi-stage Vite build -> Nginx runtime
├── Dockerfile              # Node 22 + g++ sandbox image (shared by api & worker)
└── docker-compose.yml      # 5-service orchestration (frontend, api, worker, valkey, postgres)
```

---

## Security Model & Future Roadmap

* **Current Isolation:** Untrusted code runs inside an isolated worker container (`pids_limit: 256`) under POSIX `setrlimit` time/memory bounds with ephemeral per-submission directories.
* **Planned Hardening:** Linux namespaces + `seccomp-bpf` syscall filtering for multi-tenant production hosting, multi-language support (Python 3 / Rust), and per-problem starter templates.