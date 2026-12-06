"""Evaluate a batch of formulas in the PlexiSum *server* engine.

The mirror image of the server repository's ``cross_engine_probe.mjs``: the two
engines live in separate repositories, so this side's node test cannot import
the Python engine and runs this probe instead. It reads
``{"formulas": [...]}`` on stdin and writes ``{"results": [{"kind", "value"},
...]}`` on stdout in the same order, encoded exactly the way the node probe
encodes its own answers so one comparison serves both directions.

The table is this repository's own copy of the shared case file, so the fixture
grid both engines read is the one this engine ships.

The engine is loaded straight out of the checkout's ``src/core/suite/sum``
directory instead of being imported as ``src.core.suite.sum.formulas``.
Importing it the way the server does runs ``src/core/__init__.py`` first, and
that pulls in the database, auth and settings modules -- and through them
PyYAML and the rest of the server's runtime dependencies. The engine itself is,
by its own description, "deliberately dependency-free and deterministic so it
can be unit-tested in isolation" (see ``formulas.py``), so importing it under a
private package name keeps its relative imports working, skips the
application's package initialisers, and leaves the probe needing nothing but a
Python interpreter -- which is all the CI job that runs it is provisioned with.

Usage: python cross_engine_probe.py <table path> <server repo path>
"""

import importlib.machinery
import importlib.util
import json
import math
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

# The table's grid is the cell fixture. A cell with a formula is evaluated by
# the server engine, exactly as the node probe hands the client engine its
# cells; only the engines' semantics end up under test.
Grid = Dict[Tuple[int, int], Dict[str, Any]]


def _parse_ref(ref: str) -> Tuple[int, int]:
    """Turn ``A5`` into a 0-based ``(row, column)`` pair."""
    letters = "".join(char for char in ref if char.isalpha()).upper()
    digits = "".join(char for char in ref if char.isdigit())
    column = 0
    for char in letters:
        column = column * 26 + (ord(char) - 64)
    return int(digits) - 1, column - 1


def _typed(value: Any) -> Dict[str, Any]:
    """Encode a result the way both probes do, so one comparison serves both."""
    if isinstance(value, bool):
        return {"kind": "boolean", "value": value}
    if isinstance(value, (int, float)):
        number = float(value)
        if not math.isfinite(number):
            # JSON cannot carry a NaN or an infinity, and "not a finite number"
            # is its own kind on the node side too: name the spelling so a
            # disagreement is reported rather than read as agreement.
            if math.isnan(number):
                spelling = "NaN"
            elif number > 0:
                spelling = "Infinity"
            else:
                spelling = "-Infinity"
            return {"kind": "nonfinite", "value": spelling}
        return {"kind": "number", "value": number}
    if value is None:
        return {"kind": "blank"}
    if isinstance(value, (list, tuple)):
        # A function that answers a matrix (FREQUENCY, the dynamic-array
        # family) encodes element by element. Without this the list fell
        # through to ``text`` and two matching matrices never read as equal,
        # because a JSON array is compared by identity on the node side.
        return {"kind": "array", "value": [_typed(item) for item in value]}
    if isinstance(value, str) and value.startswith("#"):
        return {"kind": "error", "value": value}
    return {"kind": "text", "value": value}


def _cells(table: Dict[str, Any]) -> Grid:
    cells: Grid = {}
    for ref, entry in table["grid"].items():
        row, column = _parse_ref(ref)
        if isinstance(entry, dict):
            cell = {"value_type": "formula", "value": None, "formula": entry["formula"]}
        elif isinstance(entry, bool):
            cell = {"value_type": "boolean", "value": entry, "formula": None}
        elif isinstance(entry, (int, float)):
            cell = {"value_type": "number", "value": entry, "formula": None}
        else:
            cell = {"value_type": "text", "value": entry, "formula": None}
        cells[(row, column)] = cell
    return cells


# The names the engine's modules are imported under here. They are deliberately
# not ``src.core.suite.sum``: see the module docstring for why the application's
# package initialisers are skipped. The engine is nested one level down so its
# ``from ..boundaries import ...`` resolves to a sibling of ``sum`` inside the
# synthetic root, rather than escaping a top-level package.
_ENGINE_ROOT = "plexisum_formula_engine"
_ENGINE_PACKAGE = f"{_ENGINE_ROOT}.sum"


def _synthetic_package(name: str, directory: Path) -> None:
    """Register a package with a search path but no executable ``__init__``.

    A synthetic parent lets a relative import (or an absolute ``src.core``
    import) resolve inside the checkout without running the real package
    initialisers, which pull in the database/auth stack and PyYAML.
    """
    spec = importlib.machinery.ModuleSpec(name, None, is_package=True)
    spec.submodule_search_locations = [str(directory)]
    sys.modules[name] = importlib.util.module_from_spec(spec)


def _load_evaluator(server: Path) -> Any:
    """Import ``FormulaEvaluator`` from ``server`` without the app's inits.

    @param server - The server checkout root.
    @returns The evaluator class the engine module exports.
    """
    suite = server / "src" / "core" / "suite"
    directory = suite / "sum"
    entry = directory / "formulas.py"
    if not entry.is_file():
        raise SystemExit(f"{server} has no PlexiSum engine at {entry}")

    # A synthetic root whose search path is the suite directory gives ``sum`` a
    # parent package, so ``from ..boundaries import ...`` in the engine resolves
    # to the suite's dependency-free ``boundaries`` module. ``boundaries`` in
    # turn imports ``src.core.security.hardening`` absolutely; synthetic parents
    # for that chain keep the real ``src``/``core`` initialisers (and their
    # third-party imports) from running. ``hardening`` and ``boundaries`` are
    # both standard-library-only, so ``python -S`` still works.
    _synthetic_package(_ENGINE_ROOT, suite)
    _synthetic_package(_ENGINE_PACKAGE, directory)
    _synthetic_package("src", server / "src")
    _synthetic_package("src.core", server / "src" / "core")
    _synthetic_package("src.core.security", server / "src" / "core" / "security")

    spec = importlib.util.spec_from_file_location(f"{_ENGINE_PACKAGE}.formulas", entry)
    if spec is None or spec.loader is None:
        raise SystemExit(f"cannot load the PlexiSum engine at {entry}")
    module = importlib.util.module_from_spec(spec)
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module.FormulaEvaluator


def main(argv: List[str]) -> int:
    table_path = Path(argv[1])
    server = Path(argv[2]).resolve()
    evaluator = _load_evaluator(server)

    table = json.loads(table_path.read_text())
    cells = _cells(table)

    def resolver(sheet: Optional[str], row: int, column: int) -> Optional[Dict[str, Any]]:
        return cells.get((int(row), int(column)))

    request = json.loads(sys.stdin.read())
    results: List[Dict[str, Any]] = []
    for formula in request["formulas"]:
        try:
            value = evaluator(resolver).evaluate_cell(
                table["sheet"], 60, 60, formula
            )
            results.append(_typed(value))
        except Exception as error:  # noqa: BLE001 - a crash is not a cell value
            # A raised exception is a crash, not an Excel error value: report
            # it as its own kind so the comparison never reads it as agreement.
            results.append(
                {"kind": "throw", "value": f"{type(error).__name__}: {error}"}
            )
    json.dump({"results": results}, sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
