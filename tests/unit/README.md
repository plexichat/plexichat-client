# Unit Tests

Comprehensive unit tests for Plexichat client Python components.

## Test Coverage

### Core Application (`test_app.py`)
- Page routes and redirects
- Session management endpoints
- Authentication and authorization
- Login required decorator
- API URL construction
- WebSocket URL generation
- Cookie handling

### Configuration (`test_config.py`)
- Secret key generation and security
- Environment variable handling
- Security configuration (CSP, HSTS, etc.)
- Cookie configuration
- Configuration integrity

### Security Utilities (`test_security.py`)
- CSP nonce generation
- CSP header construction
- Permissions-Policy header
- Security headers application
- Security middleware
- Default security configuration

### Session Security (`test_session_security.py`)
- Session security configuration
- Session token security
- Cookie security (HttpOnly, Secure, SameSite)
- Session fixation protection
- Authentication bypass protection
- Server address security
- CSP nonce per request
- Session persistence
- Input validation
- Force logout functionality

### Validator Wrapper (`test_validator.py`)
- Validator module import
- Path management
- Re-export functionality
- Integration with common-utils submodule

## Running Tests

### Run all unit tests
```bash
pytest tests/unit/
```

### Run with coverage
```bash
pytest tests/unit/ --cov=. --cov-report=html --cov-report=term
```

### Run specific test file
```bash
pytest tests/unit/test_app.py
```

### Run specific test class
```bash
pytest tests/unit/test_app.py::TestSessionManagement
```

### Run specific test
```bash
pytest tests/unit/test_app.py::TestSessionManagement::test_session_login_success
```

### Run tests with specific marker
```bash
pytest tests/unit/ -m security
```

### Run tests in parallel (requires pytest-xdist)
```bash
pytest tests/unit/ -n auto
```

## Test Structure

Each test file follows this structure:
- **Fixtures**: Reusable test setup (app, client, authenticated_client)
- **Test Classes**: Grouped by functionality
- **Test Methods**: Individual test cases with descriptive names

## Best Practices

1. **Isolation**: Tests are isolated and don't depend on each other
2. **Descriptive Names**: Test names clearly describe what they test
3. **Fixtures**: Shared setup code is in fixtures (conftest.py)
4. **Mocking**: External dependencies are mocked when appropriate
5. **Security Focus**: Special attention to security-critical functionality

## Coverage Reports

After running with `--cov`, open `htmlcov/index.html` in a browser to see detailed coverage reports.

## Dependencies

Install test dependencies:
```bash
pip install -r requirements-test.txt
```

## Continuous Integration

These tests are designed to run in CI/CD pipelines. They:
- Don't require external services
- Run quickly
- Provide clear failure messages
- Generate standard output formats (JUnit XML, coverage reports)
