# Generates docs/media/mochi-workspace-preview.svg: a still of the real app (same tokens, icons and wording).
# Usage: python scripts/gen-readme-svg.py
import html, pathlib

BG, SURFACE, SURFACE2, SURFACE3, RAISED = '#15171c', '#1f232b', '#1d2027', '#2a2f3a', '#2e3440'
LINE = 'rgba(255,255,255,0.08)'
TEXT, TEXT3, MUTED, FAINT = '#e6e9ef', '#c4cad4', '#9aa3b2', '#7a8393'
ACCENT, INK, USER, EDIT, OK = '#7cc4f2', '#0f2238', '#2a3a4f', '#f0b95a', '#5fc68a'
DANGER, DANGER_TEXT, FILE = '#c95b4f', '#f3a59c', '#7fd6a2'
FONT = "Inter, 'Leelawadee UI', 'Noto Sans Thai', 'Segoe UI', system-ui, sans-serif"
MONO = "'Cascadia Mono', Consolas, 'Leelawadee UI', monospace"

# 16x16 stroke icons, the same paths as src/renderer/libs/icons.ts
ICONS = {
  'menu': '<path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11"/>',
  'plus': '<path d="M8 3v10M3 8h10"/>',
  'expand': '<path d="M5 6l3-3 3 3M5 10l3 3 3-3"/>',
  'fullscreen': '<path d="M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3"/>',
  'minimise': '<path d="M4 8h8"/>',
  'close': '<path d="M4 4l8 8M12 4l-8 8"/>',
  'context': '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6.5h11M6.5 6.5v7"/>',
  'terminal': '<rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M4.8 6.5L7 8.3 4.8 10M8.2 10h3"/>',
  'diff': '<path d="M4.5 3.5v4M2.5 5.5h4M2.5 11.5h4M9.5 4h4M9.5 8h4M9.5 12h4"/>',
  'env': '<circle cx="5" cy="5" r="2"/><circle cx="11" cy="11" r="2"/><path d="M7 5h4a1 1 0 011 1v3M9 11H5a1 1 0 01-1-1V7"/>',
  'file': '<path d="M4 2h5l3 3v9H4zM9 2v3h3"/>',
  'globe': '<circle cx="8" cy="8" r="5.5"/><path d="M2.5 8h11M8 2.5c1.8 1.6 1.8 9.4 0 11M8 2.5c-1.8 1.6-1.8 9.4 0 11"/>',
  'flask': '<path d="M6 2.5h4M6.8 2.5v3.6L3.6 11.8A1.2 1.2 0 004.7 13.5h6.6a1.2 1.2 0 001.1-1.7L9.2 6.1V2.5M5 9.5h6"/>',
  'play': '<path d="M5 3.5l7.5 4.5L5 12.5z"/>',
  'video': '<rect x="2" y="4" width="8.5" height="8" rx="1.4"/><path d="M10.5 6.8L14 4.8v6.4l-3.5-2z"/>',
  'stop': '<rect x="4.5" y="4.5" width="7" height="7" rx="1.2" fill="currentColor" stroke="none"/>',
  'edit': '<path d="M3 13l1.2-3.6L10.5 3.2l2.3 2.3-6.3 6.3z"/>',
  'tools': '<path d="M8 2l1.1 3L12 6.1 9.1 7.2 8 10.2 6.9 7.2 4 6.1 6.9 5zM12.5 10.5l.5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z"/>',
  'send': '<path d="M8 13V3M4 7l4-4 4 4"/>',
  'folder': '<path d="M2 4.5h4l1.2 1.3H14V12H2z"/>',
  'branch': '<circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="5.5" r="1.5"/><path d="M4.5 5v6M11.5 7c0 2-2 2.5-7 3.2"/>',
  'arrow': '<path d="M4 6l4 4 4-4"/>',
}

out = []
def add(s): out.append(s)
def esc(s): return html.escape(s, quote=False)

def icon(name, x, y, size, color, sw=1.5):
    k = size / 16
    add(f'<g transform="translate({x} {y}) scale({k})" fill="none" stroke="{color}" stroke-width="{sw}" '
        f'stroke-linecap="round" stroke-linejoin="round" color="{color}">{ICONS[name]}</g>')

def text(x, y, s, size=13, fill=TEXT, weight=400, mono=False, anchor='start', extra=''):
    fam = MONO if mono else FONT
    add(f'<text x="{x}" y="{y}" font-family="{fam}" font-size="{size}" font-weight="{weight}" fill="{fill}" '
        f'text-anchor="{anchor}" {extra}>{esc(s)}</text>')

def rect(x, y, w, h, r=0, fill='none', stroke=None, sw=1, extra=''):
    st = f' stroke="{stroke}" stroke-width="{sw}"' if stroke else ''
    add(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"{st} {extra}/>')

W, H = 1000, 656
add(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" role="img" '
    f'aria-labelledby="t d">')
add('<title id="t">Mochi: แชท, Right Inspector และแท็บ Playwright Tests</title>')
add('<desc id="d">หน้าจอ Mochi โหมด Edit ที่ Agent เทสเฉพาะฟีเจอร์ผ่าน MCP mochi-playwright พร้อมไทม์ไลน์การรันและการ์ดขออนุญาตรันเทสทั้งชุด</desc>')
add('<defs>')
add('<linearGradient id="glass" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1f2733"/><stop offset="1" stop-color="#1c3a32"/></linearGradient>')
add('<clipPath id="insp"><rect x="470" y="84" width="458" height="392"/></clipPath>')
add('<clipPath id="chat"><rect x="24" y="84" width="440" height="392"/></clipPath>')
add('</defs>')

# window
rect(4, 4, 992, 648, 26, BG, LINE)

# header
icon('menu', 28, 28, 22, TEXT3)
add(f'<ellipse cx="86" cy="44" rx="21" ry="20" fill="{ACCENT}"/>')
add('<path d="M77 43h5M90 43h5" stroke="#1d3f66" stroke-width="2.2" stroke-linecap="round"/>')
text(118, 42, 'Mochi', 22, TEXT, 700)
rect(204, 24, 64, 30, 10, '#22303d')
text(236, 43, 'Lv.12', 14, ACCENT, 700, anchor='middle')
add(f'<path d="M214 49h44" stroke="#3a4a5c" stroke-width="2.5" stroke-linecap="round"/>')
add(f'<path d="M214 49h27" stroke="{ACCENT}" stroke-width="2.5" stroke-linecap="round"/>')
add(f'<circle cx="124" cy="67" r="4.5" fill="{ACCENT}"/>')
text(135, 72, 'Ready', 15, MUTED)
for name, x in (('plus', 790), ('expand', 840), ('fullscreen', 888), ('minimise', 934)):
    icon(name, x, 30, 22, TEXT3)

# ---- chat column ----
add('<g clip-path="url(#chat)">')
add('<g transform="translate(0 -8)">')
rect(96, 96, 360, 76, 14, USER)
text(112, 122, 'เพิ่มปุ่ม Export เป็น Markdown แล้วเทส', 14, '#ffffff')
text(112, 142, 'เฉพาะฟีเจอร์นี้ก่อน', 14, '#ffffff')
text(112, 162, '@src/renderer/pages/chat.ts', 13, FILE, mono=True)

rect(28, 184, 408, 98, 14, SURFACE, LINE)
text(44, 208, 'Mochi · Claude Code', 13, '#ffffff', 700)
text(44, 230, 'เพิ่มปุ่มแล้วครับ และรันเทสของฟีเจอร์นี้ผ่านแล้ว', 13, TEXT)
text(44, 248, 'ส่วนเทสทั้งชุดต้องให้คุณอนุญาตก่อน (การ์ดด้านล่าง)', 13, TEXT)
rect(44, 256, 376, 18, 6, BG, LINE)
add(f'<circle cx="56" cy="265" r="3.5" fill="{OK}"/>')
text(66, 269, 'Activity · 4 tools · mochi-playwright · 9.1s', 11, TEXT3, mono=True)
add('</g>')
add('<g transform="translate(0 -14)">')

rect(28, 292, 408, 188, 14, '#22262f', 'rgba(124,196,242,0.35)')
text(44, 316, 'Agent ขออนุญาตรันเทสทั้งชุด', 13.5, '#ffffff', 700)
text(44, 338, 'Agent ต้องการรันเทสทั้งชุดแทนการเทสเฉพาะฟีเจอร์', 12.5, TEXT)
text(44, 355, 'อนุญาตไหมครับ?', 12.5, TEXT)
text(44, 374, 'npm run test:e2e (ทั้งโปรเจกต์ ใช้เวลานานกว่าเทสเฉพาะฟีเจอร์)', 10.5, FAINT, mono=True)
add(f'<circle cx="52" cy="398" r="6" fill="none" stroke="{ACCENT}" stroke-width="1.6"/><circle cx="52" cy="398" r="3" fill="{ACCENT}"/>')
text(68, 402, 'ไม่อนุญาต — ให้เทสเฉพาะฟีเจอร์', 13, '#ffffff')
rect(358, 388, 56, 18, 9, 'rgba(124,196,242,0.16)')
text(386, 401, 'แนะนำ', 10.5, ACCENT, 600, anchor='middle')
add(f'<circle cx="52" cy="426" r="6" fill="none" stroke="{FAINT}" stroke-width="1.6"/>')
text(68, 430, 'อนุญาตให้รันทั้งชุด', 13, TEXT3)
rect(44, 442, 64, 28, 8, ACCENT)
text(76, 461, 'ยืนยัน', 12.5, INK, 700, anchor='middle')
add('</g>')
add('</g>')

# ---- right inspector ----
rect(470, 84, 458, 392, 0, SURFACE2)
add(f'<path d="M470 84v392" stroke="{LINE}"/>')
add('<g clip-path="url(#insp)">')
text(488, 114, 'Playwright Tests', 15, '#ffffff', 700)
icon('close', 896, 100, 18, MUTED)
add(f'<path d="M470 128h458" stroke="{LINE}"/>')
rect(488, 138, 148, 32, 10, SURFACE, 'rgba(124,196,242,0.3)')
icon('play', 500, 146, 16, ACCENT)
text(522, 159, 'Runner & Sync', 13, ACCENT, 600)
icon('video', 656, 146, 16, MUTED)
text(678, 159, 'Video Replay', 13, MUTED)
add(f'<path d="M488 182h424" stroke="{LINE}"/>')

rect(488, 192, 424, 252, 12, SURFACE2, LINE)
icon('video', 504, 205, 16, '#ffffff')
text(526, 218, 'กำลังรัน Playwright & บันทึกวิดีโอ...', 13, '#ffffff', 700)
rect(836, 200, 64, 28, 8, 'rgba(240,133,122,0.14)', DANGER)
icon('stop', 846, 207, 14, DANGER_TEXT)
text(866, 219, 'Stop', 12, DANGER_TEXT, 600)
text(504, 244, '✔ the finished task is saved in the database… (28ms)', 11, MUTED, mono=True)
text(504, 264, 'เริ่มโดย Agent (Mochi Playwright MCP)', 11.5, MUTED)

rows = [
  ('+0.0s', 'เตรียม', 'พร้อมรัน: test/e2e/boot.e2e.ts', '120ms', OK),
  ('+0.1s', 'Build', 'build เสร็จ (86ms)', '86ms', OK),
  ('+0.4s', 'เริ่ม', 'โปรเซสเริ่มทำงานแล้ว', '310ms', OK),
  ('+4.1s', 'เทส', 'the real app boots, draws the slime and…', '3.7s', OK),
  ('+8.0s', 'เทส', 'clicking the slime opens the chat and a…', '3.9s', OK),
  ('+8.0s', 'เทส', 'the finished task is saved in the data…', '28ms', OK),
]
y = 290
for t, phase, label, dur, col in rows:
    text(504, y + 4, t, 11, MUTED, mono=True)
    add(f'<circle cx="560" cy="{y}" r="4" fill="{col}"/>')
    text(574, y + 4, phase, 11.5, MUTED)
    text(630, y + 4, label, 11.5, TEXT)
    text(896, y + 4, dur, 11, MUTED, mono=True, anchor='end')
    y += 24

# a synced-tests card that scrolls out of view, like the real panel
rect(488, 456, 424, 60, 12, SURFACE2, LINE)
text(504, 480, 'SYNCED PROJECT TESTS · 8 ไฟล์', 11, MUTED, 600)
add('</g>')

# ---- inspector rail ----
rect(936, 84, 48, 392, 10, SURFACE2)
for i, name in enumerate(['context', 'terminal', 'diff', 'env', 'file', 'globe']):
    icon(name, 950, 102 + i * 44, 20, MUTED)
rect(942, 356, 36, 36, 10, USER)
icon('flask', 950, 364, 20, ACCENT)

# ---- composer ----
rect(24, 486, 944, 96, 16, 'url(#glass)', 'rgba(95,198,138,0.45)', 1.2)
text(44, 516, 'Give Mochi a task…', 15, FAINT)
for cx, cy, r in ((924, 508, 6), (936, 514, 3), (912, 502, 2)):
    add(f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="{OK}" stroke-opacity="0.55" stroke-width="1.2"/>')
rect(40, 530, 38, 38, 12, SURFACE3)
icon('plus', 49, 539, 20, '#ffffff')
rect(88, 532, 100, 34, 17, 'rgba(232,168,56,0.2)')
icon('edit', 102, 541, 16, EDIT)
text(124, 554, 'Edit', 14, EDIT, 600)
rect(198, 532, 116, 34, 17, BG)
text(256, 554, 'Playbook', 14, '#ffffff', 600, anchor='middle')
icon('tools', 336, 541, 16, MUTED)
text(358, 554, 'Tools', 14, MUTED)
rect(918, 530, 40, 38, 11, ACCENT)
icon('send', 928, 539, 20, INK, 1.8)

# ---- status bar ----
icon('folder', 30, 602, 16, ACCENT)
text(52, 616, 'ai-pet', 14, TEXT3, 600)
icon('arrow', 98, 603, 12, MUTED)
text(124, 616, '/', 14, FAINT)
text(138, 616, 'all', 14, MUTED)
icon('arrow', 164, 603, 12, MUTED)
icon('branch', 196, 602, 16, ACCENT)
text(218, 616, 'main', 14, TEXT3, 600)
icon('arrow', 256, 603, 12, MUTED)
text(604, 616, '✳', 15, '#d97757', 700)
text(626, 616, 'Claude Code', 14, TEXT3)
icon('arrow', 716, 603, 12, MUTED)
text(748, 616, 'Default', 14, '#ffffff', 600)
icon('arrow', 802, 603, 12, MUTED)
text(836, 616, 'Medium', 14, MUTED)
for bx, bh, col in ((894, 6, ACCENT), (902, 10, ACCENT), (910, 14, '#3a4250')):
    rect(bx, 616 - bh, 5, bh, 1.5, col)
add(f'<circle cx="944" cy="610" r="7" fill="none" stroke="#3a4250" stroke-width="2"/>')
add(f'<path d="M958 611h10" stroke="{MUTED}" stroke-width="1.6" stroke-linecap="round"/>')

add('</svg>')
pathlib.Path(__file__).resolve().parent.parent.joinpath('docs/media/mochi-workspace-preview.svg').write_text(
    '\n'.join(out) + '\n', encoding='utf-8')
print('wrote docs/media/mochi-workspace-preview.svg', sum(len(s) for s in out), 'bytes')

# ---- hero banner: the same dark surface, the pet mark and what the app does; no motion, no glow ----
out.clear()
HW, HH = 1000, 250
add(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {HW} {HH}" width="{HW}" height="{HH}" role="img" aria-labelledby="t d">')
add('<title id="t">Mochi: ผู้ช่วย AI รูปสไลม์บนเดสก์ท็อป</title>')
add('<desc id="d">Mochi ครอบ CLI ของ AI Agent ให้ใช้ผ่านหน้าต่างเล็กๆ บนหน้าจอ พร้อมโหมด Ask/Edit, snapshot และ undo, MCP และ Skills, Playwright และ Built-in Browser</desc>')
add('<defs><linearGradient id="dome" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b9e8fb"/><stop offset="1" stop-color="#7cc4f2"/></linearGradient></defs>')
rect(2, 2, HW - 4, HH - 4, 26, BG, LINE)
# the pet: a translucent dome with two dash eyes, as in the app's avatar
add('<ellipse cx="170" cy="190" rx="76" ry="9" fill="#000000" opacity="0.35"/>')
add('<path d="M96 186c0-52 33-92 74-92s74 40 74 92z" fill="url(#dome)"/>')
add('<path d="M118 140c8-22 24-34 44-36" stroke="#ffffff" stroke-opacity="0.7" stroke-width="5" stroke-linecap="round" fill="none"/>')
add('<path d="M140 150h14M186 150h14" stroke="#1d3f66" stroke-width="4" stroke-linecap="round"/>')
text(300, 112, 'Mochi', 56, '#ffffff', 700)
text(300, 150, 'ผู้ช่วย AI รูปสไลม์บนหน้าจอเดสก์ท็อป', 22, TEXT)
text(300, 178, 'ครอบ CLI ของ Agent ที่คุณใช้อยู่แล้ว ให้ปลอดภัยขึ้นและย้อนกลับได้', 16, MUTED)
x = 300
for label, col in (('Ask / Edit', EDIT), ('Snapshot & Undo', ACCENT), ('MCP & Skills', '#c9a6f5'), ('Playwright', OK), ('Built-in Browser', ACCENT)):
    w = 22 + len(label) * 8
    rect(x, 196, w, 28, 14, SURFACE, LINE)
    add(f'<circle cx="{x + 14}" cy="210" r="3.5" fill="{col}"/>')
    text(x + 26, 215, label, 13, TEXT3)
    x += w + 10
add('</svg>')
pathlib.Path(__file__).resolve().parent.parent.joinpath('docs/media/mochi-hero.svg').write_text('\n'.join(out) + '\n', encoding='utf-8')
print('wrote docs/media/mochi-hero.svg')
