import os
import json
import yaml
from typing import Any, Dict, Optional
from enum import Enum


class MalformedConfigAction(Enum):
    CRASH_ON_SINGLE = "crash_on_single"
    CRASH_ON_MANY = "crash_on_many"
    IGNORE = "ignore"


class ConfigLoader:
    """A simple, robust configuration loader supporting YAML and JSON."""
    
    def __init__(
        self,
        config_path: str,
        default_config: Optional[Dict[str, Any]] = None,
        malformed_action: MalformedConfigAction = MalformedConfigAction.CRASH_ON_SINGLE
    ):
        self.config_path = config_path
        self.default_config = default_config or {}
        self.malformed_action = malformed_action
        self.config = {}
        
        self._load_config()

    def _load_config(self):
        if not os.path.exists(self.config_path):
            self._create_default_config()
            self.config = self.default_config
            return

        try:
            with open(self.config_path, 'r') as f:
                if self.config_path.endswith('.yaml') or self.config_path.endswith('.yml'):
                    self.config = yaml.safe_load(f) or {}
                elif self.config_path.endswith('.json'):
                    self.config = json.load(f)
                else:
                    raise ValueError("Unsupported config format. Use .yaml, .yml, or .json")
        except (yaml.YAMLError, json.JSONDecodeError) as e:
            self._handle_malformed_config(e)

    def _create_default_config(self):
        os.makedirs(os.path.dirname(os.path.abspath(self.config_path)), exist_ok=True)
        
        with open(self.config_path, 'w') as f:
            if self.config_path.endswith('.yaml') or self.config_path.endswith('.yml'):
                yaml.dump(self.default_config, f, default_flow_style=False)
            elif self.config_path.endswith('.json'):
                json.dump(self.default_config, f, indent=4)

    def _handle_malformed_config(self, error: Exception):
        if self.malformed_action == MalformedConfigAction.CRASH_ON_SINGLE:
            raise ValueError(f"Config file is malformed: {error}")
        elif self.malformed_action == MalformedConfigAction.CRASH_ON_MANY:
            raise ValueError(f"Config file is malformed (Critical): {error}")
        elif self.malformed_action == MalformedConfigAction.IGNORE:
            print(f"Warning: Config file malformed. Using defaults. Error: {error}")
            self.config = self.default_config

    def get(self, key: str, default: Any = None) -> Any:
        return self.config.get(key, default)

    def set(self, key: str, value: Any):
        self.config[key] = value
        self._save_config()

    def _save_config(self):
        with open(self.config_path, 'w') as f:
            if self.config_path.endswith('.yaml') or self.config_path.endswith('.yml'):
                yaml.dump(self.config, f, default_flow_style=False)
            elif self.config_path.endswith('.json'):
                json.dump(self.config, f, indent=4)
