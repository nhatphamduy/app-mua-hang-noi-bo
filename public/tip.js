// Chú thích hiện ngay khi rê chuột hoặc chuyển bằng bàn phím tới nút chỉ có hình. Dùng chung cho cả app, nút mới tự có.
const GAP = 8;

/** Chỗ đặt chú thích: dưới nút, hết chỗ thì lên trên, không ra ngoài màn hình. at, tip, view: { left, top, width, height }. */
export function placeTip(at, tip, view) {
  const clamp = (v, max) => Math.max(GAP, Math.min(v, max - GAP));
  const below = at.top + at.height + GAP;
  return {
    left: clamp(at.left + at.width / 2 - tip.width / 2, view.width - tip.width),
    top: below + tip.height + GAP <= view.height ? below : clamp(at.top - GAP - tip.height, view.height - tip.height),
  };
}

/** Nút hoặc link không có chữ thì cần chú thích. Nút có chữ giữ chú thích sẵn có của trình duyệt. */
function wordless(target) {
  const el = target?.closest?.('button, a[href], summary');
  return el && !el.textContent.trim() && (el.title || el.dataset.tip || el.getAttribute('aria-label')) ? el : null;
}

export function mountTips() {
  const box = document.createElement('div');
  box.id = 'tip';
  box.setAttribute('popover', 'manual');
  // Trình đọc màn hình đã đọc aria-label của nút, không đọc thêm lần nữa.
  box.setAttribute('aria-hidden', 'true');
  document.body.append(box);
  let shown = null;
  const hide = () => {
    if (!shown) return;
    shown = null;
    if (box.matches(':popover-open')) box.hidePopover();
  };
  const show = (el) => {
    // Chuyển title sang chỗ khác, để chú thích chậm của trình duyệt không hiện chồng lên. App đổi title thì lần sau lấy chữ mới.
    if (el.title) {
      el.dataset.tip = el.title;
      if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', el.title);
      el.removeAttribute('title');
    }
    if (el === shown) return;
    hide();
    shown = el;
    box.textContent = el.dataset.tip || el.getAttribute('aria-label');
    // Mở lại mỗi lần, để luôn nằm trên hộp thoại vừa mở.
    box.showPopover();
    const { left, top } = placeTip(el.getBoundingClientRect(), box.getBoundingClientRect(), { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight });
    box.style.left = `${left}px`;
    box.style.top = `${top}px`;
  };
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') return;
    const el = wordless(e.target);
    if (el) show(el); else hide();
  });
  document.addEventListener('focusin', (e) => {
    const el = wordless(e.target);
    if (el?.matches(':focus-visible')) show(el); else hide();
  });
  for (const type of ['focusout', 'pointerdown', 'pointercancel']) document.addEventListener(type, hide);
  document.documentElement.addEventListener('pointerleave', hide);
  document.addEventListener('keydown', (e) => { if (['Escape', 'Enter', ' '].includes(e.key)) hide(); });
  addEventListener('scroll', hide, true);
  addEventListener('resize', hide);
  addEventListener('hashchange', hide);
}
