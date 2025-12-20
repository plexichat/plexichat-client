# AGENTS.md

## Setup
```bash
python -m venv venv                # Create virtual environment
. venv/bin/activate                # Activate (Linux/Mac) or venv\Scripts\activate (Windows)
pip install -r requirements.txt    # Install Python dependencies
npm install                        # Install Node.js dependencies
npx playwright install             # Install Playwright browsers
```

## Commands
- **Dev Server**: `python run.py` (http://127.0.0.1:5000)
- **Tests**: `npm test` (Playwright E2E tests)
- **Lint**: `ruff check *.py utils/ --ignore E501,F401` (Python), `npx eslint static/js/*.js` (JS)

## Tech Stack
Flask serves HTML/JS frontend; JavaScript makes direct API calls to PlexiChat server. WebSocket for real-time messaging. IndexedDB for caching. WebRTC for voice/video.

## Structure
- `app.py` - Flask routes (frontend only)
- `static/js/` - Modular JS (api.js, websocket.js, state.js, app.js, etc.)
- `templates/` - Jinja2 HTML templates
- `tests/e2e/` - Playwright tests

## Code Style
- Python: Follow existing Flask patterns, use utils/ modules, no inline comments unless complex
- JS: Modular structure, use existing API client, follow naming conventions in neighboring files
