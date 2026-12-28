---
name: production-bug-hunt
description: Diagnose production web app failures with reproduction, logs, environment checks and minimal fixes. Use when a deployed app shows internal errors, empty states, failed API calls or works locally but not in production.
---

# Production Bug Hunt

- Reproduce the exact user flow first and record steps, inputs, timestamps, browser state and visible errors.
- Separate frontend, backend, database, third-party API, environment variable, CORS, auth, timeout and deployment causes before changing code.
- Compare local and production configuration without printing secrets. Check public env names, API base URLs, build output, server logs and network responses.
- Trace the failing request from UI action to endpoint to dependency. Name the first point where evidence breaks.
- Prefer the smallest fix that restores the main flow. Add a graceful fallback for external API failure.
- Add a regression test for the failing flow and run the relevant test, lint and build commands.
- Report root cause, evidence, files changed, commands run, remaining risk and the production verification steps.
