# 🎬 CineScope

A cinematic movie discovery web app for browsing, searching and exploring movies, viewing detailed information and saving titles to a personal watchlist.

Built with **HTML, CSS and Vanilla JavaScript**, powered by the **TMDB API** and deployed with **Cloudflare Workers**.

🌐 **[Live Demo](https://cinescope.allahverdihesenov42.workers.dev/)**

---

## 🎥 Preview

![CineScope home page](screenshots/home-dark.png)

---

## ✨ Features

* Browse trending, popular, top-rated and upcoming movies
* Search movies by title
* Filter movies by genre, year and rating
* View movie details, cast, trailers and similar titles
* Save and remove movies from **My List**
* Persistent watchlist using `localStorage`
* Dark and light themes
* Responsive desktop and mobile layouts
* Loading, empty and error states
* Keyboard-friendly dialogs and interface controls

---

## 🛠️ Tech Stack

| Technology         | Purpose                                |
| ------------------ | -------------------------------------- |
| HTML5              | Semantic page structure                |
| CSS3               | Styling and responsive layouts         |
| Vanilla JavaScript | Application logic and interactivity    |
| TMDB API           | Movie data, cast, trailers and artwork |
| LocalStorage       | Watchlist and theme persistence        |
| Cloudflare Workers | Static deployment and TMDB API proxy   |

CineScope uses **no frontend framework or bundler**.

---

## ☁️ Architecture

The frontend does not expose the TMDB credential directly to the browser.

```text
Browser
   │
   ▼
CineScope
   │
   │  /api/tmdb/*
   ▼
Cloudflare Worker
   │
   │  TMDB_READ_TOKEN
   ▼
TMDB API
```

The TMDB API Read Access Token is stored as a **Cloudflare Secret** and is only used inside the Worker runtime.

This allows the live demo to work immediately without requiring visitors to configure their own API key.

---

## 🤖 AI-Assisted Development

CineScope was created using an AI-assisted development workflow.

* **Google Stitch** — initial UI design and visual direction
* **ChatGPT** — planning, problem-solving and iteration
* **Claude Code** — implementation, debugging and refinement

I directed the product decisions, selected and refined features, tested the application, identified issues and guided each iteration.

At the same time, I'm studying **HTML, CSS and JavaScript from the fundamentals** so I can increasingly understand, review and build the code behind projects like CineScope independently.

---

## 🖼️ Screenshots

### Movie Details

![CineScope movie details](screenshots/movie-details.png)

### Search Results

![CineScope search results](screenshots/search-results.png)

### Mobile

![CineScope mobile home](screenshots/mobile-home.png)

---

## 📁 Project Structure

<details>
<summary>View project structure</summary>

```text
cinescope/
├── css/
│   └── styles.css
│
├── design/
│   └── DESIGN.md
│
├── js/
│   ├── config.js
│   ├── api.js
│   ├── store.js
│   ├── ui.js
│   ├── views.js
│   ├── router.js
│   └── app.js
│
├── worker/
│   └── index.js
│
├── screenshots/
│   ├── home-dark.png
│   ├── movie-details.png
│   ├── search-results.png
│   └── mobile-home.png
│
├── .assetsignore
├── .gitignore
├── index.html
├── LICENSE
├── README.md
└── wrangler.jsonc
```

### Main responsibilities

* `api.js` — movie API requests, caching and response handling
* `store.js` — watchlist, theme and shared state
* `ui.js` — reusable UI elements and DOM helpers
* `views.js` — page rendering
* `router.js` — client-side navigation
* `app.js` — application startup and global wiring
* `worker/index.js` — server-side TMDB API proxy
* `wrangler.jsonc` — Cloudflare Worker and static asset configuration

</details>

---

## 🚀 Local Development

### 1. Clone the repository

```bash
git clone https://github.com/allahverdi-dev/cinescope.git
cd cinescope
```

### 2. Add a local TMDB token

Create a `.dev.vars` file in the project root:

```text
TMDB_READ_TOKEN=YOUR_TMDB_API_READ_ACCESS_TOKEN
```

Do not commit this file or expose your token publicly.

### 3. Start the local Worker

```bash
npx wrangler dev
```

Wrangler will start the application locally with both the static frontend and the `/api/tmdb/*` Worker routes available.

---

## 🔐 API Proxy

Movie-data requests are sent through:

```text
/api/tmdb/*
```

The Cloudflare Worker forwards approved requests to the TMDB API and authenticates them using the server-side `TMDB_READ_TOKEN`.

The proxy:

* Accepts only `GET` requests
* Restricts requests to the TMDB endpoints used by CineScope
* Keeps the TMDB token out of client-side JavaScript
* Returns user-friendly service errors when upstream requests fail
* Applies short-lived caching to successful responses

---

## ♿ Accessibility

CineScope includes practical accessibility-focused improvements such as:

* Semantic HTML landmarks
* Keyboard navigation
* Visible focus states
* Accessible modal dialogs
* ARIA states for interactive controls
* Reduced-motion support
* Alternative text for meaningful images

This project does not claim formal WCAG certification.

---

## 📱 Responsive Design

The interface adapts across desktop and mobile layouts with:

* Flexible movie grids
* Responsive hero sections
* Mobile navigation
* Mobile filter controls
* Adaptive movie detail layouts
* Touch-friendly interactions

---

## 🎞️ Movie Data

Movie information and artwork are provided by **The Movie Database (TMDB)**.

> This product uses the TMDB API but is not endorsed or certified by TMDB.

---

## 📄 License

This project is licensed under the **MIT License**.

See [LICENSE](LICENSE) for details.

Movie data and artwork remain subject to TMDB's terms of use.
