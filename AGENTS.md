# Kinori agent instructions

## Production readiness
- Treat the deployed URL as the source of truth for recruiter-facing QA.
- Do not call a project portfolio-ready until the main user flow completes in production without internal errors.
- When an external API fails, show an honest fallback state and log the failing dependency. Do not blame user filters for server errors.
- Keep QA feedback from external reviewers in docs/qa/ with date, reproduction steps, evidence and acceptance criteria.
