# Dhruvs_AI — Full-stack AI Chatbot

Phase 1 Premium UI is preserved. This release adds the backend, real AI responses, MongoDB chat history, login/signup, and deployment configuration.

## Technology
- Frontend: HTML, CSS, vanilla JavaScript
- Backend: Node.js + Express
- AI: OpenAI Responses API
- Database: MongoDB Atlas + Mongoose
- Authentication: JWT + bcrypt
- Hosting: Render (one Node web service serves the frontend and API)

## 1. Install prerequisites
Install Node.js 20 or newer and (optionally) VS Code. Confirm in PowerShell:

```powershell
node -v
npm -v
```

## 2. Create your API key
1. Open https://platform.openai.com/api-keys
2. Sign in and create a secret API key.
3. Add API billing/credits if required for your account.
4. Keep the key private. Never paste it into `public/script.js`, HTML, GitHub, or a screenshot.

## 3. Create MongoDB database
1. Create a free MongoDB Atlas account at https://www.mongodb.com/cloud/atlas.
2. Create a cluster and a database user (username + password).
3. In Network Access, allow your development IP address. For a quick hosted test, configure an appropriate access rule; avoid leaving broad access enabled longer than necessary.
4. Choose Connect > Drivers, copy the Node.js connection string.
5. Replace the username, password, and database name in the connection string. URL-encode special characters in the password.

## 4. Configure the project
In the `Dhruvs_AI` folder, create a copy of `.env.example` named `.env`. Fill it in:

```env
PORT=3000
NODE_ENV=development
OPENAI_API_KEY=your_real_key
OPENAI_MODEL=gpt-6.2-astra
MONGODB_URI=your_mongodb_atlas_connection_string
JWT_SECRET=your_long_random_secret_at_least_32_characters
```

Use a long, random JWT secret. Do not share `.env` or upload it to GitHub.

## 5. Install and run
Open PowerShell in the project folder (the folder containing `package.json`):

```powershell
npm install
npm start
```

Open http://localhost:3000. Register an account, then send a message. Your AI response and conversation history are saved in MongoDB.

For development auto-restart (Node.js 20+):

```powershell
npm run dev
```

## 6. Deploy on Render
This project includes `render.yaml`.
1. Push the `Dhruvs_AI` folder contents to a new GitHub repository. Check that `.env` is NOT in the repository; `.gitignore` excludes it.
2. In Render, create a new Blueprint or Web Service and connect that repository.
3. Set these secret environment variables in Render: `OPENAI_API_KEY`, `MONGODB_URI`, and `JWT_SECRET`. Set `OPENAI_MODEL` to `gpt-6.2-astra` if you want to override the default.
4. Deploy. Render runs `npm install` and `npm start` using the included configuration.
5. Open the Render URL and test registration, login, AI replies, and chat history.

## API endpoints
- `GET /api/health` — server health
- `POST /api/auth/register` — create account
- `POST /api/auth/login` — login
- `GET /api/auth/me` — current user (JWT required)
- `POST /api/chat` — generate an AI reply and save messages (JWT required)
- `GET /api/chats` — list this user's chats (JWT required)
- `GET /api/chats/:id` — load a conversation (JWT required)
- `DELETE /api/chats/:id` — delete one conversation (JWT required)
- `DELETE /api/chats` — delete all conversations (JWT required)

## Security notes
- AI and database credentials are read only from server environment variables.
- Passwords are hashed with bcrypt; raw passwords are never stored.
- Chat routes require a signed JWT and only access chats owned by the logged-in user.
- Auth and AI routes have basic rate limits.
- Use HTTPS in production and keep dependencies updated.

## Troubleshooting
- `MONGODB_URI is missing`: create `.env` from `.env.example` and add your Atlas connection string.
- MongoDB server selection timeout: check Atlas Network Access and database username/password.
- `AI is not configured yet`: add `OPENAI_API_KEY` to `.env`, then restart the server.
- AI usage/billing error: check API billing, project limits, and the selected model's availability for your API project.
- Port already in use: change `PORT=3001` in `.env` and open http://localhost:3001.

## Folder structure

```text
Dhruvs_AI/
├── public/                 # Premium UI (Phase 1) + browser JavaScript
│   ├── index.html
│   ├── style.css
│   └── script.js
├── middleware/auth.js
├── models/User.js
├── models/Chat.js
├── routes/auth.js
├── routes/chats.js
├── routes/ai.js
├── server.js
├── package.json
├── render.yaml
├── .env.example
└── .gitignore
```
