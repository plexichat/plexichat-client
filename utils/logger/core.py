import os
import logging
import zipfile
from datetime import datetime
from logging.handlers import RotatingFileHandler
import glob


class Logger:
    """A simple, configurable logging utility."""
    
    def __init__(
        self,
        log_dir: str,
        log_name_format: str = "app_%Y-%m-%d_%H-%M-%S.log",
        max_bytes: int = 10 * 1024 * 1024,
        backup_count: int = 5,
        level: int = logging.INFO,
        zip_logs: bool = True,
        rotate: bool = True
    ):
        self.log_dir = log_dir
        self.log_name_format = log_name_format
        self.max_bytes = max_bytes
        self.backup_count = backup_count
        self.level = level
        self.zip_logs = zip_logs
        self.rotate = rotate

        self._setup_log_dir()
        if self.zip_logs:
            self._zip_old_logs()

        self.logger = self._setup_logger()
        self._update_latest_link()

    def _setup_log_dir(self):
        if not os.path.exists(self.log_dir):
            os.makedirs(self.log_dir)

    def _get_log_filename(self) -> str:
        filename = datetime.now().strftime(self.log_name_format)
        filepath = os.path.join(self.log_dir, filename)
        
        if os.path.exists(filepath):
            base, ext = os.path.splitext(filepath)
            i = 1
            while os.path.exists(f"{base}_{i}{ext}"):
                i += 1
            filepath = f"{base}_{i}{ext}"
        
        return filepath

    def _zip_old_logs(self):
        for filename in os.listdir(self.log_dir):
            filepath = os.path.join(self.log_dir, filename)
            if filename.endswith(".log") and os.path.isfile(filepath):
                zip_name = filepath + ".zip"
                with zipfile.ZipFile(zip_name, 'w', zipfile.ZIP_DEFLATED) as zipf:
                    zipf.write(filepath, arcname=filename)
                os.remove(filepath)

    def _setup_logger(self) -> logging.Logger:
        logger = logging.getLogger("AppLogger")
        logger.setLevel(self.level)
        logger.handlers = []

        formatter = logging.Formatter('%(asctime)s - %(levelname)s - %(message)s')

        self.current_log_file = self._get_log_filename()
        
        if self.rotate:
            file_handler = RotatingFileHandler(
                self.current_log_file,
                maxBytes=self.max_bytes,
                backupCount=self.backup_count
            )
        else:
            file_handler = logging.FileHandler(self.current_log_file)

        file_handler.setFormatter(formatter)
        logger.addHandler(file_handler)

        console_handler = logging.StreamHandler()
        console_handler.setFormatter(formatter)
        logger.addHandler(console_handler)

        return logger

    def _update_latest_link(self):
        latest_log_path = os.path.join(self.log_dir, "latest.log")
        handler = logging.FileHandler(latest_log_path, mode='w')
        handler.setFormatter(logging.Formatter('%(asctime)s - %(name)s - %(levelname)s - %(message)s'))
        self.logger.addHandler(handler)

    def get_logger(self) -> logging.Logger:
        return self.logger

    def get_logs(self) -> list:
        return glob.glob(os.path.join(self.log_dir, "*.log")) + \
               glob.glob(os.path.join(self.log_dir, "*.zip"))
