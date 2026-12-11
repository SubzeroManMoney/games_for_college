"""Скачивает Three.js r160 в vendor для офлайн-LAN: python tools/get_three.py"""
import pathlib, urllib.request
DEST = pathlib.Path(__file__).resolve().parent.parent / "game" / "static" / "game" / "vendor" / "three.module.js"
URL = "https://unpkg.com/three@0.160.0/build/three.module.js"
def main():
    DEST.parent.mkdir(parents=True, exist_ok=True)
    print("Скачиваю", URL)
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0"})
    DEST.write_bytes(urllib.request.urlopen(req, timeout=60).read())
    print("Готово:", DEST)
if __name__ == "__main__":
    main()