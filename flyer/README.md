# Flyer e imagen de vista previa

- `flyer.html` → `flyer-aula-de-cato.png` (1080×1350, para WhatsApp/Instagram) y `flyer-aula-de-cato-a4.pdf` (para imprimir).
- `og.html` → `../img/og-image.png` (1200×630, la imagen que muestra WhatsApp al pegar el link).
- `qr.svg`: QR a https://seek-coder.github.io/el-aula-de-cato/ (`qrencode -t SVG -l M -m 0`).

## Regenerar

Desde la raíz del proyecto, con `python3 -m http.server 8765` corriendo:

```bash
CHROME=chromium   # o el binario de Chrome/Chromium que tengas
# Headless suma ~87 px de interfaz a la altura: se renderiza más alto y se recorta
$CHROME --headless=new --hide-scrollbars --window-size=1080,1437 --screenshot=flyer/flyer-aula-de-cato.png http://localhost:8765/flyer/flyer.html
$CHROME --headless=new --hide-scrollbars --window-size=1200,717 --screenshot=img/og-image.png http://localhost:8765/flyer/og.html
python3 -c "from PIL import Image; [Image.open(f).crop((0,0,w,h)).save(f) for f,w,h in [('flyer/flyer-aula-de-cato.png',1080,1350),('img/og-image.png',1200,630)]]"
$CHROME --headless=new --no-pdf-header-footer --print-to-pdf=flyer/flyer-aula-de-cato-a4.pdf http://localhost:8765/flyer/flyer.html
```
