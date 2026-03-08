# Quick Start Guide - Python Unit Tests

Get up and running with unit tests in 5 minutes.

## Prerequisites

- Python 3.9+ installed
- Virtual environment activated (recommended)

## Installation

1. **Install test dependencies:**
   ```bash
   pip install -r requirements-test.txt
   ```

## Running Tests

### Basic Usage

**Run all unit tests:**
```bash
pytest tests/unit/
```

**Expected output:**
```
============================= test session starts ==============================
...
tests/unit/test_app.py ..........................................  [ 28%]
tests/unit/test_config.py .......................................  [ 52%]
tests/unit/test_security.py .....................................  [ 76%]
tests/unit/test_session_security.py .............................  [ 88%]
tests/unit/test_validator.py ....................................  [ 94%]
tests/unit/test_integration.py ..................................  [100%]
============================== X passed in X.XXs ===============================
```

### Common Commands

**Run with verbose output:**
```bash
pytest tests/unit/ -v
```

**Run specific test file:**
```bash
pytest tests/unit/test_security.py
```

**Run tests matching a pattern:**
```bash
pytest tests/unit/ -k "session"
```

**Run with coverage report:**
```bash
pytest tests/unit/ --cov=. --cov-report=term-missing
```

**Generate HTML coverage report:**
```bash
pytest tests/unit/ --cov=. --cov-report=html
# Open htmlcov/index.html in browser
```

**Stop on first failure:**
```bash
pytest tests/unit/ -x
```

**Run last failed tests:**
```bash
pytest tests/unit/ --lf
```

## Test Organization

```
tests/unit/
├── conftest.py              # Shared fixtures
├── test_app.py              # Flask app routes
├── test_config.py           # Configuration
├── test_security.py         # Security utilities
├── test_session_security.py # Session security
├── test_validator.py        # Validator wrapper
└── test_integration.py      # Integration tests
```

## What Gets Tested

### ✓ Application Routes
- Login, register, app pages
- Session management endpoints
- Authentication and authorization
- URL construction

### ✓ Configuration
- Environment variables
- Secret key generation
- Security settings
- Cookie configuration

### ✓ Security
- CSP nonce generation
- Security headers (CSP, HSTS, etc.)
- Cookie security flags
- Session protection
- Input validation

### ✓ Integration
- Login/logout flows
- Multi-component interactions
- Complete user journeys
- Error handling

## Troubleshooting

### Tests fail with import errors
**Solution:** Ensure you're in the project root directory and virtual environment is activated.

### Validator tests are skipped
**Reason:** The common-utils submodule may not be initialized.
**Solution:** Run `git submodule update --init --recursive`

### Coverage report missing files
**Solution:** Ensure you're running pytest from the project root directory.

### Tests are slow
**Solution:** Run tests in parallel with pytest-xdist (optional extra install):
```bash
pip install pytest-xdist
pytest tests/unit/ -n auto
```

## Next Steps

1. **Review coverage:**
   ```bash
   pytest tests/unit/ --cov=. --cov-report=html
   open htmlcov/index.html
   ```

2. **Run tests on file changes (requires pytest-watch, optional):**
   ```bash
   pip install pytest-watch
   ptw tests/unit/
   ```

3. **Add tests to CI/CD:**
   - Tests are designed for CI/CD integration
   - Generate JUnit XML: `pytest tests/unit/ --junitxml=junit.xml`
   - Generate coverage XML: `pytest tests/unit/ --cov=. --cov-report=xml`

## Tips

- **Write new tests:** Add new test methods to existing test classes or create new test classes
- **Use fixtures:** Leverage the fixtures in conftest.py (app, client, authenticated_client)
- **Mock external calls:** Use pytest-mock or unittest.mock for external dependencies
- **Test security:** Add security marker to tests: `@pytest.mark.security`
- **Debug tests:** Use `pytest tests/unit/ -vv --tb=short` for detailed output

## Getting Help

- **pytest documentation:** https://docs.pytest.org/
- **Flask testing:** https://flask.palletsprojects.com/en/latest/testing/
- **Project tests README:** See tests/unit/README.md for detailed information
