# Earthpuls — AI MCQ Processing Platform

Clean 2-folder monorepo (`frontend/` + `backend/`) ready to push directly to GitHub and deploy either together or as separate services.

## Project Structure

```text
├── frontend/          # Standalone React 19 + Vite + Tailwind CSS + Firebase Auth app
│   ├── index.html
│   ├── package.json
│   ├── vite.config.ts
│   ├── .env.example
│   ├── public/
│   └── src/
├── backend/           # Standalone Node.js + Express + PostgreSQL (Drizzle) + Gemini API server
│   ├── server.ts
│   ├── package.json
│   ├── .env.example
│   └── src/
├── server.ts          # Root combined server (serves backend API + frontend on PORT 3000)
└── package.json       # Root monorepo scripts
```

## Push Directly to GitHub

```bash
git init
git add .
git commit -m "Initial commit: Earthpuls frontend & backend"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

## Running Locally

### Option A: Single Command (Root Monorepo)
```bash
cp .env.example .env
npm install
npm run dev
```
Runs both frontend and backend together on `http://localhost:3000`.

### Option B: Separate Frontend & Backend Terminals
**Terminal 1 — Backend (Port 4000):**
```bash
cd backend
cp .env.example .env
npm install
npm run dev
```

**Terminal 2 — Frontend (Port 5173, proxies `/api` to `http://localhost:4000`):**
```bash
cd frontend
cp .env.example .env
npm install
npm run dev
```

## Separate Deployment (GitHub -> Vercel + Render / Railway / Cloud Run)

1. **Deploy `backend/`** (Render, Railway, or Google Cloud Run):
   - **Root Directory**: `backend`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start` (runs `node server.ts` on Node 22+)
   - **Environment Variables**: Copy keys from `backend/.env.example` and set `FRONTEND_URL` to your deployed frontend URL (e.g. `https://your-app.vercel.app`).

2. **Deploy `frontend/`** (Vercel, Netlify, or Firebase Hosting):
   - **Root Directory**: `frontend`
   - **Build Command**: `npm run build`
   - **Output Directory**: `dist`
   - **Environment Variables**: Set `VITE_API_BASE_URL` to your deployed backend URL (e.g. `https://your-api.onrender.com`).
