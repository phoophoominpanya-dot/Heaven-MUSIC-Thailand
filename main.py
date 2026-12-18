import os
import webview

# Replace with your deployed web URL (GitHub Pages or self-hosted server),
# or override via the HEAVEN_APP_URL environment variable when launching locally.
APP_URL = os.environ.get(
    "HEAVEN_APP_URL",
    "https://phoophoominpanya-dot.github.io/Heaven-MUSIC-Thailand/",
)


class DesktopApi:
    def __init__(self):
        self._window = None
        self._maximized = False

    def attach(self, window):
        self._window = window

    def minimize(self):
        if self._window:
            self._window.minimize()

    def toggle_maximize(self):
        if not self._window:
            return False
        if self._maximized:
            self._window.restore()
            self._maximized = False
        else:
            self._window.maximize()
            self._maximized = True
        return self._maximized

    def is_maximized(self):
        return self._maximized

    def close(self):
        if self._window:
            self._window.destroy()


if __name__ == "__main__":
    api = DesktopApi()
    window = webview.create_window(
        "Heaven Music",
        APP_URL,
        frameless=True,
        easy_drag=False,
        background_color="#09090c",
        js_api=api,
        width=1280,
        height=800,
        min_size=(920, 620),
    )
    api.attach(window)
    webview.start()
