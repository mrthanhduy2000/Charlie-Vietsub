"""Export toolbar PNGs using the optional Node sharp package."""
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
if __name__ == "__main__":
    subprocess.run(["node", "-e", """
const sharp = require('sharp');
(async () => {
    for (const px of [16, 32, 48, 128]) {
        const file = px === 128 ? 'icon' : 'icon-' + px;
        await sharp('icons/rot-loi.svg').resize(px).png().toFile('icons/' + file + '.png');
    }
})();
"""], cwd=ROOT, check=True)
