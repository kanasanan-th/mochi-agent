# Generates the small header banners of the main documents (docs/media/banner-*.svg).
# Same colours, icons and fonts as the app (src/renderer/styles.css, src/renderer/libs/icons.ts), flat, no motion.
# The banner is decoration only: everything it says is also in the document text.
# Usage: python scripts/gen-doc-art.py
import html, pathlib

BG, SURFACE = '#15171c', '#1f232b'
LINE = 'rgba(255,255,255,0.08)'
TEXT, MUTED, ACCENT = '#e6e9ef', '#9aa3b2', '#7cc4f2'
FONT = "Inter, 'Leelawadee UI', 'Noto Sans Thai', 'Segoe UI', system-ui, sans-serif"

# 16x16 stroke icons, the same paths as src/renderer/libs/icons.ts
ICONS = {
  'context': '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6.5h11M6.5 6.5v7"/>',
  'check': '<path d="M3.5 8.5l3 3 6-7"/>',
  'shield': '<path d="M8 2l5 2v4c0 3-2.2 5-5 6-2.8-1-5-3-5-6V4z"/>',
  'chat': '<path d="M3 4.5A1.5 1.5 0 014.5 3h7A1.5 1.5 0 0113 4.5v5A1.5 1.5 0 0111.5 11H8l-3 2.5V11h-.5A1.5 1.5 0 013 9.5z"/>',
  'play': '<path d="M5 3.5l7.5 4.5L5 12.5z"/>',
}

BANNERS = [
  ('architecture', 'context', 'ARCHITECTURE', 'สถาปัตยกรรมและโมดูลของ Mochi', ['Renderer', 'Preload', 'Main', 'CLI']),
  ('workflow', 'check', 'WORKFLOW', 'ขั้นตอนทำงาน 6 ขั้นและเคสที่ต้องทดสอบ', ['ถาม', 'แผน', 'Mock-up', 'เอกสาร', 'Implement', 'สรุป']),
  ('security', 'shield', 'SECURITY', 'กฎความปลอดภัย OWASP Top 10:2025 และ LLM Top 10', ['OWASP', 'LLM', 'Mochi']),
  ('data-flow-chat', 'chat', 'Data flow: แชท', 'จากกดส่งข้อความถึงคำตอบและ Activity', ['IPC', 'Snapshot', 'CLI', 'Activity']),
  ('data-flow-playbook', 'play', 'Data flow: Playbook', 'ถาม → แผน → mock-up → เอกสาร → implement → สรุป', ['mochi-ask', 'mochi-plan', 'mochi-canvas']),
]

def banner(slug, icon, title, sub, tags):
    W, H = 1000, 132
    o = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" aria-labelledby="t">',
         f'<title id="t">{html.escape(title)}: {html.escape(sub)}</title>',
         f'<rect x="1" y="1" width="{W-2}" height="{H-2}" rx="20" fill="{BG}" stroke="{LINE}"/>',
         f'<rect x="28" y="30" width="72" height="72" rx="18" fill="{SURFACE}" stroke="{LINE}"/>',
         f'<g transform="translate(46 48) scale(2.25)" fill="none" stroke="{ACCENT}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">{ICONS[icon]}</g>',
         f'<text x="124" y="60" font-family="{FONT}" font-size="30" font-weight="700" fill="#ffffff">{html.escape(title)}</text>',
         f'<text x="124" y="86" font-family="{FONT}" font-size="15" fill="{MUTED}">{html.escape(sub)}</text>']
    x = 124
    for tag in tags:
        w = 24 + len(tag) * 8
        o.append(f'<rect x="{x}" y="98" width="{w}" height="22" rx="11" fill="{SURFACE}" stroke="{LINE}"/>')
        o.append(f'<text x="{x + w/2}" y="113" font-family="{FONT}" font-size="12" fill="{TEXT}" text-anchor="middle">{html.escape(tag)}</text>')
        x += w + 8
    o.append('</svg>')
    return '\n'.join(o) + '\n'

root = pathlib.Path(__file__).resolve().parent.parent / 'docs' / 'media'
for slug, icon, title, sub, tags in BANNERS:
    (root / f'banner-{slug}.svg').write_text(banner(slug, icon, title, sub, tags), encoding='utf-8')
    print('wrote docs/media/banner-%s.svg' % slug)
