# PlexiChat Web Client - Agent Guide

## Setup
```bash
python -m venv venv                    # Create virtual environment (venv/ per .gitignore)
venv\Scripts\activate                  # Windows activation (source venv/bin/activate on Unix)
pip install -r requirements.txt        # Install Python dependencies
npm install                            # Install Node.js dependencies (Playwright)
npx playwright install                 # Install browser binaries
```

## Commands
- **Dev Server**: `python run.py` (runs on http://127.0.0.1:5000)
- **Tests**: `npm test` (Playwright E2E tests)
- **Lint**: `ruff check *.py utils/` (Python) and `npx eslint static/js/*.js` (JavaScript)

## Tech Stack
- **Backend**: Flask 3.0+ (serves frontend only, no business logic)
- **Frontend**: Vanilla JavaScript (modular), HTML5, CSS3
- **Testing**: Playwright (E2E), configured for desktop and mobile browsers
- **Architecture**: Client makes direct API calls to separate PlexiChat server; Flask manages sessions only

## Code Style
- No build step; vanilla JS with modular organization (api.js, websocket.js, state.js, ui.js, etc.)
- Python: Flask app with decorators, minimal comments, security middleware
- JavaScript: Modular files by feature, async/await, IndexedDB for caching
- Templates use Jinja2 with CSP nonces for inline scripts
