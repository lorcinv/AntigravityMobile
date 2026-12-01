from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "antigravity-icon.png"
RES = ROOT / "android" / "res"

BG_COLOR = (0x1F, 0x1F, 0x1F, 255)


def trim_and_pad_square(img: Image.Image) -> Image.Image:
    bbox = img.getbbox()
    cropped = img.crop(bbox) if bbox else img.copy()
    side = max(cropped.width, cropped.height)
    canvas = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    offset = ((side - cropped.width) // 2, (side - cropped.height) // 2)
    canvas.paste(cropped, offset, cropped)
    return canvas


def render_adaptive_foreground(logo_sq: Image.Image, size: int = 432) -> Image.Image:
    # Android adaptive icon safe zone is the center 66dp of 108dp (~61%).
    # Keep logo at 42% of full canvas so circle/squircle masks always have comfortable breathing room.
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    logo_size = int(round(size * 0.42))
    resized = logo_sq.resize((logo_size, logo_size), Image.Resampling.LANCZOS)
    offset = ((size - logo_size) // 2, (size - logo_size) // 2)
    canvas.paste(resized, offset, resized)
    return canvas


def render_legacy_mipmap(logo_sq: Image.Image, size: int) -> Image.Image:
    # Full square dark tile with balanced padding and crisp logo.
    canvas = Image.new("RGBA", (size, size), BG_COLOR)
    logo_size = int(round(size * 0.56))
    resized = logo_sq.resize((logo_size, logo_size), Image.Resampling.LANCZOS)
    offset = ((size - logo_size) // 2, (size - logo_size) // 2)
    canvas.paste(resized, offset, resized)
    return canvas


def render_splash_logo(logo_sq: Image.Image, size: int = 256) -> Image.Image:
    return logo_sq.resize((size, size), Image.Resampling.LANCZOS)


def main() -> None:
    if not SRC.exists():
        raise FileNotFoundError(f"Missing icon source: {SRC}")

    src_img = Image.open(SRC).convert("RGBA")
    logo_sq = trim_and_pad_square(src_img)

    drawable_dir = RES / "drawable-nodpi"
    drawable_dir.mkdir(parents=True, exist_ok=True)
    render_adaptive_foreground(logo_sq, 432).save(drawable_dir / "ic_launcher_foreground.png", "PNG")
    render_splash_logo(logo_sq, 256).save(drawable_dir / "splash_logo.png", "PNG")

    densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for folder, px in densities.items():
        out_dir = RES / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        render_legacy_mipmap(logo_sq, px).save(out_dir / "ic_launcher.png", "PNG")

    print("Generated Android launcher and splash icons successfully.")


if __name__ == "__main__":
    main()
