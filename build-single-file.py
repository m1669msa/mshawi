#!/usr/bin/env python3
"""Bundle the app into one self-contained HTML file.

The app ships as separate files so it stays readable and so tests.html can load the
modules on their own. Some hosts (and the share link) want a single page, so this
inlines styles.css and every js/ file in load order. Output: dist/al-moaleg.html
"""
import os
import re

ROOT = os.path.dirname(os.path.abspath(__file__))


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def main():
    html = read('index.html')
    css = read('styles.css')

    scripts = re.findall(r'<script src="(js/[^"]+)"></script>', html)
    if not scripts:
        raise SystemExit('no js/ script tags found in index.html')

    # Inline CSS.
    html = html.replace('<link rel="stylesheet" href="styles.css">',
                        '<style>\n' + css + '\n</style>')

    # Inline each module in the order index.html loads them.
    for src in scripts:
        code = read(*src.split('/'))
        if '</script' in code.lower():
            raise SystemExit(src + ' contains a literal </script> and cannot be inlined as-is')
        html = html.replace('<script src="%s"></script>' % src,
                            '<script>\n/* ---- %s ---- */\n%s</script>' % (src, code))

    out_dir = os.path.join(ROOT, 'dist')
    os.makedirs(out_dir, exist_ok=True)
    out = os.path.join(out_dir, 'al-moaleg.html')
    with open(out, 'w', encoding='utf-8') as f:
        f.write(html)

    print('wrote %s (%.1f KB, %d modules inlined)' % (
        os.path.relpath(out, ROOT), os.path.getsize(out) / 1024, len(scripts)))


if __name__ == '__main__':
    main()
