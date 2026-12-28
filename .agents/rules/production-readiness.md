---
trigger: model_decision
description: Use when deciding whether a deployed project is ready to share, feature or deploy.
---

# Production readiness

- A deployed project is not portfolio-ready until its main flow completes in production.
- External API failures need honest fallback states and logs.
- Never blame user filters, input or device for a server error without evidence.
- Keep external QA feedback with reproduction steps and acceptance criteria in the repo.
