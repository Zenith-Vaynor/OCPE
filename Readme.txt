`backend/` holds your Node.js HTTP server, routes, and submission controller.

`engine/` holds your C++ sandbox runner that spawns user binaries with resource limits.

`temp/` acts as a scratchpad for incoming .cpp files, compiled binaries, and .txt I/O streams during a single judge run before cleanup.
