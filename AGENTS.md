1→# PlexiChat Web Client - Agent Guide
2→
3→## Setup
4→```bash
5→python -m venv venv                    # Create virtual environment (venv/ per .gitignore)
6→venv\Scripts\activate                  # Windows activation (source venv/bin/activate on Unix)
7→pip install -r requirements.txt        # Install Python dependencies
8→npm install                            # Install Node.js dependencies (Playwright)
9→npx playwright install                 # Install browser binaries
10→```
11→
12→## Commands
13→- **Dev Server**: `python run.py` (runs on http://127.0.0.1:5000)
14→- **Tests**: `npm test` (Playwright E2E tests)
15→- **Lint**: `ruff check *.py utils/` (Python) and `npx eslint static/js/*.js` (JavaScript)
16→
17→## Tech Stack
18→- **Backend**: Flask 3.0+ (serves frontend only, no business logic)
19→- **Frontend**: Vanilla JavaScript (modular), HTML5, CSS3
20→- **Testing**: Playwright (E2E), configured for desktop and mobile browsers
21→- **Architecture**: Client makes direct API calls to separate PlexiChat server; Flask manages sessions only
22→
23→## Code Style
24→- No build step; vanilla JS with modular organization (api.js, websocket.js, state.js, ui.js, etc.)
25→- Python: Flask app with decorators, minimal comments, security middleware
26→- JavaScript: Modular files by feature, async/await, IndexedDB for caching
27→- Templates use Jinja2 with CSP nonces for inline scripts
28→