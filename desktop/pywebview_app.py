import os
import webview


class WindowApi:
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

    def close(self):
        if self._window:
            self._window.destroy()

    def is_maximized(self):
        return self._maximized


if __name__ == '__main__':
    api = WindowApi()
    url = os.environ.get('HEAVEN_APP_URL', 'http://localhost:3000')
    win = webview.create_window(
        'Heaven Music',
        url=url,
        width=1280,
        height=820,
        min_size=(920, 620),
        frameless=True,
        easy_drag=False,
        background_color='#09090c',
        js_api=api,
    )
    api.attach(win)
    webview.start()
