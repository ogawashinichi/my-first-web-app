# CLAUDE.md

This file provides guidance for AI assistants working on this repository.

## Project Overview

This is a minimal static website hosted on GitHub Pages. It consists of a single HTML file and has no build tools, package manager, frameworks, or dependencies.

**Live site:** Served via GitHub Pages from the `main` branch.

## Repository Structure

```
my-first-web-app/
└── index.html       # The only source file — the entire website
```

## Technology Stack

- **HTML5** — plain HTML, no JavaScript framework
- **No CSS framework** — no Bootstrap, Tailwind, or similar
- **No build tools** — no webpack, Vite, Parcel, etc.
- **No package manager** — no npm/yarn/pnpm; no `package.json`
- **No tests** — no testing framework or test files
- **No CI/CD** — no GitHub Actions or other pipelines

## Development Workflow

Since there are no build tools or dependencies, development is straightforward:

1. Edit `index.html` directly.
2. Open `index.html` in a browser to preview changes locally.
3. Commit and push to `main` to deploy via GitHub Pages.

There is no `npm install`, no build step, and no local server required (though a simple HTTP server like `python3 -m http.server` can be used for local preview).

## Git Conventions

- **Deployment branch:** `main` — GitHub Pages serves from here.
- **Feature branches:** Use descriptive branch names (e.g., `claude/add-claude-documentation-9KGVN`).
- **Commit messages:** Short, descriptive imperative sentences (e.g., `Add navigation links`, `Fix typo in heading`).
- **Push command:** Always use `git push -u origin <branch-name>`.

## HTML Conventions

Follow these conventions when editing `index.html` or adding new HTML files:

- Use the HTML5 `<!DOCTYPE html>` declaration.
- Always include `lang="en"` on the `<html>` element.
- Include `<meta charset="UTF-8">` and `<meta name="viewport" content="width=device-width, initial-scale=1.0">` in `<head>`.
- Use semantic HTML elements (`<header>`, `<main>`, `<nav>`, `<footer>`, `<article>`, `<section>`) instead of generic `<div>` wrappers where appropriate.
- Indent with 4 spaces.
- Keep markup clean and minimal — avoid unnecessary elements or attributes.

## Key Files

| File | Purpose |
|---|---|
| `index.html` | The entire website — entry point served by GitHub Pages |
| `CLAUDE.md` | This file — guidance for AI assistants |

## Deployment

GitHub Pages automatically serves the `main` branch. To deploy:

```bash
git checkout main
git merge <feature-branch>
git push -u origin main
```

No build step or additional configuration is needed.

## Adding Features

If this project grows to need CSS, JavaScript, or additional pages:

- Add a `style.css` in the root and link it from `index.html` with `<link rel="stylesheet" href="style.css">`.
- Add a `script.js` in the root and include it with `<script src="script.js" defer></script>`.
- Add additional `.html` files in the root for additional pages; link between them with relative paths.
- Introduce a `package.json` and build tooling only if the complexity genuinely warrants it.
