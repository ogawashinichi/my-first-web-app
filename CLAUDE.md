# CLAUDE.md

This file provides guidance for AI assistants (such as Claude) working with this repository.

## Project Overview

This is a minimal static website hosted via **GitHub Pages**. It consists of a single HTML file that renders a welcome page. There is no build system, no package manager, no JavaScript framework, and no backend.

## Repository Structure

```
my-first-web-app/
└── index.html      # The sole webpage served by GitHub Pages
```

## Technology Stack

- **HTML5** — the only file in the project
- **GitHub Pages** — deployment platform (serves `index.html` from the repository root)
- No CSS framework, JavaScript, or build tooling

## Development Workflow

### Making Changes

1. Edit `index.html` directly — there is no compilation or build step.
2. Commit and push changes to the appropriate branch.
3. GitHub Pages automatically deploys the `main` branch (or whichever branch is configured in the repository's Pages settings).

### Viewing Changes Locally

Open `index.html` in any web browser:

```bash
# On Linux
xdg-open index.html

# On macOS
open index.html
```

No local server is required for this project. If testing HTTP-specific behaviour (e.g. relative paths, MIME types), use any simple static server:

```bash
# Python 3
python3 -m http.server 8080
```

Then visit `http://localhost:8080`.

### Deployment

Pushing to the `main` branch triggers automatic deployment via GitHub Pages. There is no CI/CD pipeline, no test suite, and no linting configuration currently in the repository.

## Conventions for AI Assistants

### What to do

- **Keep it simple.** This project is intentionally minimal. Avoid introducing frameworks, build tools, or dependencies unless explicitly requested.
- **Edit `index.html` directly** for any content or structural changes.
- **Preserve valid HTML5** structure: `<!DOCTYPE html>`, `<html lang="en">`, `<head>` with charset and viewport meta tags, and `<body>`.
- **Use semantic HTML** elements where appropriate (`<header>`, `<main>`, `<footer>`, `<nav>`, `<section>`, etc.).
- **Commit messages** should be concise and descriptive (e.g. `Update page title and add navigation`).

### What to avoid

- Do not add `package.json`, `node_modules`, or any npm/yarn tooling unless explicitly asked.
- Do not add CSS preprocessors, JavaScript bundlers, or other build tooling unless explicitly asked.
- Do not create additional files (`.gitignore`, `README.md`, additional HTML pages) unless the user requests them.
- Do not modify `.git` internals.

### Branch conventions

- The default production branch is `main`.
- Feature work and AI-assisted changes should use descriptive branches prefixed with `claude/` (e.g. `claude/add-about-page`).

## Key Files

| File | Purpose |
|------|---------|
| `index.html` | The entire website — the only source file in the project |

## Notes

- The repository was created by uploading `index.html` directly via the GitHub web UI (commit `c529ffe`).
- There are no tests, linters, or formatters configured. Changes can be verified by opening the file in a browser.
