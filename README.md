# Steam Wrapped

Steam Wrapped turns a public Steam profile into a personalised summary of
gaming habits, favourite genres, playtime, and achievements.

## Project structure

- [`frontend/`](./frontend/) - Next.js application and user interface.
- [`backend/`](./backend/) - Express API that fetches data from Steam.
- Frontend and backend unit test suites cover the main UI and service behavior.
- [`docs/diagrams/`](./docs/diagrams/) - PlantUML architecture and interaction diagrams.

## Running locally

The backend requires a Steam Web API key. Create `backend/.env` with:

```env
STEAM_API_KEY=your_key_here
```

Start the backend:

```bash
cd backend
npm install
npm run dev
```

In a second terminal, start the frontend:

```bash
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) and search for a public
Steam profile. The frontend expects the backend at
`http://localhost:3001`; set `BACKEND_URL` in `frontend/.env` to override it.

## Architecture diagrams

PlantUML source diagrams for the application are available in [`docs/diagrams/`](./docs/diagrams/):

- [Component architecture diagram](./docs/diagrams/component-architecture.puml) - current frontend features, backend services, external APIs, and CI.
- [Class diagram](./docs/diagrams/class-diagram.puml) - current frontend components, API routes, services, and data models.
- [Profile search sequence diagram](./docs/diagrams/profile-search-sequence.puml) - searching, taking the quiz, and loading the dashboard.
- [Summary card sequence diagram](./docs/diagrams/summary-card-sequence.puml) - opening the summary modal, exporting its PNG, and sharing.
- [Profile search state diagram](./docs/diagrams/profile-search-state.puml) - search, quiz, dashboard, achievements, and comparison states.

The `.puml` files can be rendered with [PlantUML](https://plantuml.com/) or a PlantUML editor extension.

## Testing

Unit tests cover frontend behavior, including profile and quiz interactions, and backend
behavior, including API routes, Steam data handling, achievements, and profile comparisons.
The current GitHub Actions workflow builds the frontend and starts the backend to verify
its health endpoint; it does not invoke the unit-test suites.

## Preview
### The opening screen with search functionality
![Search Screen](Screenshots/image-4.png)
### Initial quiz screen
![Quiz Screen](Screenshots/image.png)
### Your identity type
![Gamer Identity](Screenshots/image-1.png)
### The main steam wrapped page
![Steam Wrapped Main Page](Screenshots/image-2.png)
### A downloadable card for sharing
![Steam Card](Screenshots/velocirapture-steam-wrapped.png)
### Compare with a friend
![Compare](Screenshots/image-3.png)