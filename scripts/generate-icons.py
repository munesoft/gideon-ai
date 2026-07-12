from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "resources" / "icons" / "gideon-master.png"
ICON_DIR = ROOT / "resources" / "icons"
BUILD_DIR = ROOT / "build"
PNG_SIZES = (16, 24, 32, 48, 64, 128, 256, 512)
ICO_SIZES = ((16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256))


def main() -> None:
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    BUILD_DIR.mkdir(parents=True, exist_ok=True)

    with Image.open(SOURCE) as source:
        image = source.convert("RGBA")
        if image.width != image.height:
            edge = min(image.width, image.height)
            left = (image.width - edge) // 2
            top = (image.height - edge) // 2
            image = image.crop((left, top, left + edge, top + edge))

        for size in PNG_SIZES:
            resized = image.resize((size, size), Image.Resampling.LANCZOS)
            resized.save(ICON_DIR / f"icon-{size}.png", optimize=True)

        image.resize((512, 512), Image.Resampling.LANCZOS).save(BUILD_DIR / "icon.png", optimize=True)
        image.save(BUILD_DIR / "icon.ico", format="ICO", sizes=ICO_SIZES, bitmap_format="bmp")


if __name__ == "__main__":
    main()
