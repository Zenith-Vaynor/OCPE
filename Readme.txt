`backend/` holds your Node.js HTTP server, routes, and submission controller.

`engine/` holds your C++ sandbox runner that spawns user binaries with resource limits.

`temp/` acts as a scratchpad for incoming .cpp files, compiled binaries, and .txt I/O streams during a single judge run before cleanup.

# Intitalize the Git and ignore transient build files:
git init
cat << 'EOF' > .gitignore
node_modules/
temp/*
!temp/.gitkeep
*.out
.env
EOF
touch temp/.gitkeep
Ignoring temp/* keeps compiled binaries and user submissions out of Git, while !temp/.gitkeep ensures the empty temp/ directory stays tracked.
Verification: Run git status—it prints On branch main (or master) with .gitignore and temp/.gitkeep as untracked files.

# Initialize the Node.js project and install Express:
cd ~/projects/ocpe/backend
npm init -y
npm install express
package.json acts as your Node.js project manifest (tracking scripts and dependencies).

express is the minimal web framework we will use to expose HTTP routes like POST /submit.

# How Linux sandboxing works:
Instead of calling system() (which spawns a shell and makes killing runaway programs unreliable), real online judges use four POSIX system calls directly:

    fork() — Clones your runner process into a parent (the judge) and a child (where the submission will run).

    dup2() — Inside the child, redirects standard input (stdin), output (stdout), and error (stderr) to files in temp/ so the submission reads your test case and writes its answer to disk.

    setrlimit() — Inside the child, tells the Linux kernel to enforce hard limits on CPU time, virtual memory, and output file size before user code ever runs.

    execl() + wait4() — The child replaces itself with the compiled submission binary (execl), while the parent monitors elapsed wall-clock time (wait4 with WNOHANG). If the submission hangs (e.g., while(true) or sleep(10)), the parent sends SIGKILL immediately.


Your Node.js backend will sit in front of engine/runner and handle the full judging lifecycle across two focused files inside backend/:

    backend/judge.js — Creates an isolated per-submission folder in temp/{jobId}/, compiles solution.cpp with g++, invokes engine/runner, compares outputs (AC vs WA), and deletes the temp folder in a finally block.

    backend/server.js — Runs the Express HTTP server, validates incoming JSON requests, and exposes GET /health and POST /submit.

Two Node.js details worth noting before writing the code:

    execFile instead of exec: exec spawns a /bin/sh shell, which opens the door to shell injection if untrusted strings touch the command. execFile invokes g++ and engine/runner directly with an argument array.

    crypto.randomUUID() per request: Giving each submission its own temp/{jobId}/ directory prevents concurrent requests from overwriting each other's source files or outputs.

POST /submit compiles and runs user code directly inside the HTTP request handler. If 20 users submit at once, Node spawns 20 g++ compilations and 20 binaries simultaneously—starving your CPU and causing false TLE verdicts.

Decoupling with Redis and BullMQ splits OCPE into two independent processes:

    API Server (backend/server.js): Validates the request, pushes a job onto the submissions queue in Redis, and immediately returns 202 Accepted with a jobId in a few milliseconds.

    Background Worker (backend/worker.js): Pulls jobs from Redis at a strict concurrency limit (for example, 2 at a time), runs your existing evaluateSubmission() from backend/judge.js, and writes the final verdict back to Redis.

    Status Endpoint (GET /submissions/:jobId): Lets clients check whether a job is waiting, active, completed, or failed and retrieve the verdict once finished.

